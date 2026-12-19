import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");

const MAX_EFFECTS = 1000;
const MAX_FILE_BYTES = 256000;
const PLAN_TTL_MS = 15 * 60000;

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-files-"));
  const folder = path.join(root, "project");
  fs.mkdirSync(folder);
  const s = new Services(path.join(root, "private", "state.json"));
  const p = s.addProject(folder);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (name, content) => {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), content);
  };
  const read = (name) => fs.readFileSync(path.join(folder, name), "utf8");
  return { root, folder, s, p, write, read };
}

test("a plan writes nothing until it is applied, then journals the change", (t) => {
  const { s, p, folder, read } = fixture(t);
  const plan = s.filesPlan(p.id, [{ path: "docs/a.md", after: "hello" }], { kind: "test" });
  assert.equal(fs.existsSync(path.join(folder, "docs")), false);
  assert.equal(plan.files[0].before, null);
  s.filesApply(plan.id, plan.hash);
  assert.equal(read("docs/a.md"), "hello");
  const journal = s.data.fileTransactions.at(-1);
  assert.equal(journal.status, "applied");
  assert.deepEqual(journal.source, { kind: "test" });
});

test("plan input limits are enforced", (t) => {
  const { s, p } = fixture(t);
  assert.throws(() => s.filesPlan(p.id, [], {}), /1–1000 effects/);
  const tooMany = Array.from({ length: MAX_EFFECTS + 1 }, (_, i) => ({ path: "f" + i + ".txt", after: "" }));
  assert.throws(() => s.filesPlan(p.id, tooMany, {}), /1–1000 effects/);
  assert.throws(() => s.filesPlan(p.id, [{ path: "a.txt", after: "x".repeat(MAX_FILE_BYTES + 1) }], {}), /256KB/);
  assert.throws(() => s.filesPlan(p.id, [{ path: "a.txt", after: 42 }], {}), /256KB/);
  assert.throws(() => s.filesPlan(p.id, [{ path: "a.txt", after: "1" }, { path: "a.txt", after: "2" }], {}), /planned twice/);
});

test("a stale expected hash is refused when planning", (t) => {
  const { s, p, write } = fixture(t);
  write("a.txt", "one");
  assert.throws(() => s.filesPlan(p.id, [{ path: "a.txt", after: "two", expectedHash: "stale" }], {}), /changed while the plan/);
});

test("apply refuses a wrong fingerprint, an unknown plan or an expired plan", (t) => {
  const { s, p } = fixture(t);
  const plan = s.filesPlan(p.id, [{ path: "a.txt", after: "x" }], {});
  assert.throws(() => s.filesApply(plan.id, "wrong"), /Prepare the file plan again/);
  assert.throws(() => s.filesApply("missing", plan.hash), /Prepare the file plan again/);
  plan.createdAt -= PLAN_TTL_MS + 1;
  assert.throws(() => s.filesApply(plan.id, plan.hash), /Prepare the file plan again/);
});

test("a file changed after planning is not written and nothing is journaled", (t) => {
  const { s, p, write, read } = fixture(t);
  write("a.txt", "one");
  const plan = s.filesPlan(p.id, [{ path: "a.txt", after: "two" }], {});
  write("a.txt", "edited");
  const before = s.data.fileTransactions.length;
  assert.throws(() => s.filesApply(plan.id, plan.hash), /changed after the plan/);
  assert.equal(read("a.txt"), "edited");
  assert.equal(s.data.fileTransactions.length, before);
});

test("invalid JSON is refused before any file is written", (t) => {
  const { s, p, folder } = fixture(t);
  const plan = s.filesPlan(p.id, [{ path: "ok.txt", after: "fine" }, { path: "bad.json", after: "{nope" }], {});
  assert.throws(() => s.filesApply(plan.id, plan.hash), SyntaxError);
  assert.equal(fs.existsSync(path.join(folder, "ok.txt")), false);
});

test("conflicts need an explicit resolution and manual content cannot keep markers", (t) => {
  const { s, p, write, read } = fixture(t);
  write("c.txt", "local");
  const conflict = () => s.filesPlan(p.id, [{ path: "c.txt", after: "merged", conflict: true, incoming: "incoming", base: "base" }], {});
  let plan = conflict();
  assert.throws(() => s.filesApply(plan.id, plan.hash), /needs an explicit resolution/);
  assert.throws(() => s.filesApply(plan.id, plan.hash, { "c.txt": { mode: "manual", content: "<<<<<<< ours\nx" } }), /needs an explicit resolution/);
  s.filesApply(plan.id, plan.hash, { "c.txt": { mode: "incoming" } });
  assert.equal(read("c.txt"), "incoming");
  plan = conflict();
  s.filesApply(plan.id, plan.hash, { "c.txt": { mode: "local" } });
  assert.equal(read("c.txt"), "incoming");
  plan = conflict();
  s.filesApply(plan.id, plan.hash, { "c.txt": { mode: "manual", content: "hand merged" } });
  assert.equal(read("c.txt"), "hand merged");
});

test("deleting a file and rolling it back restores the original", (t) => {
  const { s, p, folder, write, read } = fixture(t);
  write("gone.txt", "keep me");
  const plan = s.filesPlan(p.id, [{ path: "gone.txt", after: null }], {});
  s.filesApply(plan.id, plan.hash);
  assert.equal(fs.existsSync(path.join(folder, "gone.txt")), false);
  const journal = s.data.fileTransactions.at(-1);
  const rollback = s.filesRollbackPlan(p.id, journal.id);
  s.filesApply(rollback.id, rollback.hash);
  assert.equal(read("gone.txt"), "keep me");
  assert.equal(journal.status, "rolled-back");
  assert.throws(() => s.filesRollbackPlan(p.id, s.data.fileTransactions.at(-1).id), /No undoable record/);
});

test("symbolic links inside the project are not followed", (t) => {
  const { s, p, root, folder } = fixture(t);
  const outside = path.join(root, "outside");
  fs.mkdirSync(outside);
  try {
    fs.symlinkSync(outside, path.join(folder, "link"), "dir");
  } catch {
    t.skip("symbolic links are not available on this system");
    return;
  }
  assert.throws(() => s.filesPlan(p.id, [{ path: "link/a.txt", after: "x" }], {}));
  assert.equal(fs.existsSync(path.join(outside, "a.txt")), false);
});
