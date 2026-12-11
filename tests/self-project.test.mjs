import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const { findSourceRoot } = require("../electron/self-project.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-self-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-self-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    services: new Services(path.join(root, "private", "state.json")),
  };
}
test("automatic self project adopts existing identity and preserves tasks across reload and source move", (t) => {
  const { root, services } = fixture(t);
  const source = path.join(root, "source");
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, "AGENTS.md"), "keep");
  const existing = services.addProject(source);
  services.addTask(existing.id, "Existing task");
  assert.equal(services.ensureSelfProject(source).id, existing.id);
  assert.equal(services.data.projects[0].kind, "arkelab-source");
  assert.equal(services.data.projects[0].taskSource, "local");
  const restored = new Services(services.file);
  restored.ensureSelfProject(source);
  const moved = path.join(root, "moved");
  fs.mkdirSync(moved);
  restored.ensureSelfProject(moved);
  assert.equal(restored.data.projects.length, 1);
  assert.equal(restored.data.projects[0].id, existing.id);
  assert.equal(restored.data.projects[0].path, fs.realpathSync(moved));
  assert.equal(restored.data.tasks[0].projectId, existing.id);
  assert.deepEqual(fs.readdirSync(source), ["AGENTS.md"]);
});
test("packaged location finds real sources through ancestors, never installation or cwd", (t) => {
  const { root } = fixture(t);
  const source = path.join(root, "source");
  fs.mkdirSync(path.join(source, "electron"), { recursive: true });
  fs.mkdirSync(path.join(source, "src"));
  fs.writeFileSync(
    path.join(source, "package.json"),
    JSON.stringify({ name: "arkelab" }),
  );
  fs.writeFileSync(path.join(source, "src", "main.jsx"), "");
  fs.writeFileSync(path.join(source, "electron", "main.cjs"), "");
  assert.equal(
    findSourceRoot(path.join(source, "release", "win-unpacked")),
    fs.realpathSync(source),
  );
  const installed = path.join(root, "installed");
  fs.mkdirSync(installed);
  fs.writeFileSync(
    path.join(installed, "package.json"),
    JSON.stringify({ name: "arkelab" }),
  );
  assert.equal(findSourceRoot(installed), null);
});
