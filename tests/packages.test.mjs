import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-package-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-package-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const folder = path.join(root, "project");
  fs.mkdirSync(folder);
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(folder);
  return { root, folder, s, p };
}
test("feature plans are readonly, single-use and never overwrite existing config", (t) => {
  const { folder, s, p } = fixture(t);
  const plan = s.featurePlan(p.id, "editorconfig");
  assert.equal(fs.existsSync(path.join(folder, ".editorconfig")), false);
  s.featureApply(plan.id, plan.hash);
  assert.ok(
    fs
      .readFileSync(path.join(folder, ".editorconfig"), "utf8")
      .includes("utf-8"),
  );
  assert.throws(() => s.featureApply(plan.id, plan.hash));
  assert.throws(() => s.featurePlan(p.id, "editorconfig"));
});
test("controlled HTML transform preserves user content and rejects stale source", (t) => {
  const { folder, s, p } = fixture(t);
  const target = path.join(folder, "index.html");
  fs.writeFileSync(
    target,
    '<!doctype html><html lang="en"><body>Personal content</body></html>',
  );
  const plan = s.featurePlan(p.id, "html-lang-tr");
  assert.ok(plan.after.includes('lang="tr"'));
  assert.ok(plan.after.includes("Personal content"));
  fs.writeFileSync(target, '<html lang="de">New content</html>');
  assert.throws(() => s.featureApply(plan.id, plan.hash));
  const fresh = s.featurePlan(p.id, "html-lang-tr");
  s.featureApply(fresh.id, fresh.hash);
  assert.ok(fs.readFileSync(target, "utf8").includes("New content"));
  const same = s.featurePlan(p.id, "html-lang-tr");
  assert.equal(same.before, same.after);
});
test("project relink preserves identity and task relationships after directory move", (t) => {
  const { root, folder, s, p } = fixture(t);
  s.addTask(p.id, "Keep");
  const moved = path.join(root, "moved");
  fs.renameSync(folder, moved);
  assert.throws(() => s.project(p.id));
  s.relinkProject(p.id, moved);
  assert.equal(s.project(p.id).path, fs.realpathSync(moved));
  assert.equal(s.data.tasks[0].projectId, p.id);
});
