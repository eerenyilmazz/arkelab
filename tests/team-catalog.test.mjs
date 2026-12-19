import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");

const git = (cwd, ...args) => execFileSync("git", ["-c", "user.email=t@example.test", "-c", "user.name=T", ...args], { cwd, encoding: "utf8" });
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-team-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const origin = path.join(root, "origin.git");
  const work = path.join(root, "work");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  git(root, "clone", "-q", origin, work);
  const s = new Services(path.join(root, "private", "state.json"));
  return { root, origin, work, s };
}

test("connecting stores the repository top level and refuses unsafe branch names", async (t) => {
  const { work, s } = fixture(t);
  fs.mkdirSync(path.join(work, "sub"));
  await s.teamConnect(path.join(work, "sub"));
  // native realpath expands Windows 8.3 short names (RUNNER~1) the way Git reports the top level.
  assert.equal(s.data.team.path, fs.realpathSync.native(work));
  assert.equal(s.data.team.branch, "main");
  await assert.rejects(s.teamConnect(work, "a..b"), /Invalid remote branch/);
  await assert.rejects(s.teamConnect(work, "-x"), /Invalid remote branch/);
});

test("writing the catalog needs a fresh plan and never commits", async (t) => {
  const { work, s } = fixture(t);
  assert.throws(() => s.teamPlan(), /No team repository linked/);
  await s.teamConnect(work);
  s.packageSave({ id: "k1", name: "Knowledge", version: "1.0.0", content: "hello" });
  const plan = s.teamPlan();
  assert.equal(plan.previous, null);
  assert.throws(() => s.teamWrite("wrong"), /plan changed/);
  s.teamWrite(plan.hash);
  const written = JSON.parse(fs.readFileSync(path.join(work, "arkelab-catalog.json"), "utf8"));
  assert.equal(written.packages[0].id, "k1");
  assert.equal(git(work, "status", "--porcelain").trim(), "?? arkelab-catalog.json");
  const again = s.teamPlan();
  fs.writeFileSync(path.join(work, "arkelab-catalog.json"), "{}");
  assert.throws(() => s.teamWrite(again.hash), /changed; compare again/);
});

test("downloading previews the remote catalog without accepting it", async (t) => {
  const { root, origin, work, s } = fixture(t);
  const publisher = path.join(root, "publisher");
  git(root, "clone", "-q", origin, publisher);
  fs.writeFileSync(path.join(publisher, "arkelab-catalog.json"), JSON.stringify({ schema: 1, packages: [{ id: "r1", name: "Remote", version: "1.0.0", content: "remote" }] }));
  git(publisher, "add", ".");
  git(publisher, "commit", "-qm", "catalog");
  git(publisher, "push", "-q", "origin", "HEAD:main");
  await s.teamConnect(work);
  await s.teamDownload();
  assert.equal(s.data.incoming.length, 1);
  assert.equal(s.data.incoming[0].item.id, "r1");
  assert.equal(s.data.packages.length, 0);
  assert.match(s.data.team.remoteCommit, /^[0-9a-f]{40}$/);
  assert.ok(s.data.team.lastFetched);
});
