import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-update-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-update-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const s = new Services(path.join(root, "private", "state.json"));
  const p = s.createTemplate(root, "example");
  const read = (file) => fs.readFileSync(path.join(p.path, file), "utf8");
  const write = (file, content) =>
    fs.writeFileSync(path.join(p.path, file), content);
  return { s, p, read, write };
}
test("template update merges independent edits, advances provenance and rolls back to exact personal contents", async (t) => {
  const { s, p, read, write } = fixture(t);
  const originalHtml = read("index.html");
  write("README.md", read("README.md").replace("# example", "# My own title"));
  const personal = read("README.md"),
    manifest = read("arkelab.project.json");
  const plan = await s.templateUpdatePlan(p.id);
  assert.ok(plan.files.every((f) => !f.conflict));
  assert.equal(read("README.md"), personal); // Preview never writes.
  s.templateUpdateApply(plan.id, plan.hash);
  assert.ok(read("README.md").includes("# My own title"));
  assert.ok(read("README.md").includes("## Accessibility"));
  assert.ok(read("index.html").includes('aria-label="Main content"'));
  assert.equal(JSON.parse(read("arkelab.project.json")).version, "1.1.0");
  assert.throws(() => s.templateUpdateApply(plan.id, plan.hash));
  const loaded = new Services(s.file),
    update = loaded.data.templateUpdates[0];
  assert.equal(loaded.catalogExport().templateUpdates, undefined);
  const undo = loaded.templateRollbackPlan(p.id, update.id);
  loaded.templateRollbackApply(undo.id, undo.hash);
  assert.equal(read("README.md"), personal);
  assert.equal(read("index.html"), originalHtml);
  assert.equal(read("arkelab.project.json"), manifest);
});
test("overlapping template edits require a choice and stale plans cannot partially write", async (t) => {
  const { s, p, read, write } = fixture(t);
  write(
    "index.html",
    read("index.html").replace("<main>", '<main class="personal">'),
  );
  const personal = read("index.html"),
    plan = await s.templateUpdatePlan(p.id);
  assert.equal(plan.files.find((f) => f.path === "index.html").conflict, true);
  assert.throws(() => s.templateUpdateApply(plan.id, plan.hash));
  write("README.md", read("README.md") + "\nLater change");
  assert.throws(() =>
    s.templateUpdateApply(plan.id, plan.hash, {
      "index.html": { mode: "local" },
    }),
  );
  assert.equal(read("index.html"), personal);
  assert.equal(JSON.parse(read("arkelab.project.json")).version, "1.0.0");
  const fresh = await s.templateUpdatePlan(p.id);
  const resolutions = Object.fromEntries(
    fresh.files
      .filter((f) => f.conflict)
      .map((f) => [f.path, { mode: "local" }]),
  );
  s.templateUpdateApply(fresh.id, fresh.hash, resolutions);
  assert.equal(read("index.html"), personal);
  write("index.html", personal + "<!-- after update -->");
  assert.throws(() =>
    s.templateRollbackPlan(p.id, s.data.templateUpdates[0].id),
  );
});
test("interrupted multi-file updates recover only matching before/after hashes", async (t) => {
  const { s, p, read } = fixture(t),
    original = read("index.html");
  const plan = await s.templateUpdatePlan(p.id),
    write = s.fileWrite;
  let writes = 0;
  s.fileWrite = function (...args) {
    if (++writes === 2) throw Error("simulated interruption");
    return write.apply(this, args);
  };
  assert.throws(() => s.templateUpdateApply(plan.id, plan.hash));
  assert.equal(s.data.templateUpdates[0].status, "interrupted");
  const loaded = new Services(s.file),
    undo = loaded.templateRollbackPlan(p.id, loaded.data.templateUpdates[0].id);
  loaded.templateRollbackApply(undo.id, undo.hash);
  assert.equal(read("index.html"), original);
  assert.equal(JSON.parse(read("arkelab.project.json")).version, "1.0.0");
});
