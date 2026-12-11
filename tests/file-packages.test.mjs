import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bundle-")),
    folder = path.join(root, "project");
  fs.mkdirSync(folder);
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(folder);
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-bundle-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, folder, s, p };
}
const bundle = (version = "1.0.0", content = "# {{name}}\n\nOriginal\n") => ({
  format: "arkelab-file-package",
  schema: 1,
  kind: "feature",
  id: "example.docs",
  version,
  name: "Document package",
  parameters: { name: { type: "string", default: "Example" } },
  files: [{ path: "docs/guide.md", content }],
});
test("file package installation is previewed, idempotent and three-way updated without dropping personal edits", async (t) => {
  const { s, p, folder } = fixture(t);
  s.bundleSave(bundle());
  const plan = await s.bundlePlan(p.id, "example.docs", "1.0.0", {
    name: "Personal",
  });
  assert.equal(fs.existsSync(path.join(folder, "docs")), false);
  s.filesApply(plan.id, plan.hash);
  const file = path.join(folder, "docs/guide.md");
  assert.ok(fs.readFileSync(file, "utf8").includes("Personal"));
  const repeat = await s.bundlePlan(p.id, "example.docs", "1.0.0", {
    name: "Personal",
  });
  assert.ok(repeat.files.every((f) => f.before === f.after));
  fs.writeFileSync(
    file,
    fs.readFileSync(file, "utf8").replace("# Personal", "# Local title"),
  );
  s.bundleSave(bundle("1.1.0", "# {{name}}\n\nOriginal\n\nNew section\n"));
  const upgrade = await s.bundlePlan(p.id, "example.docs", "1.1.0", {
    name: "Personal",
  });
  assert.ok(!upgrade.files.some((f) => f.conflict));
  s.filesApply(upgrade.id, upgrade.hash);
  const result = fs.readFileSync(file, "utf8");
  assert.ok(result.includes("Local title") && result.includes("New section"));
  const journal = s.data.fileTransactions.at(-1),
    rollback = s.filesRollbackPlan(p.id, journal.id);
  s.filesApply(rollback.id, rollback.hash);
  assert.ok(!fs.readFileSync(file, "utf8").includes("New section"));
  assert.throws(() => s.bundleSave(bundle("1.0.0", "changed")), /version/);
});
test("package collisions and stale plans require a decision; rollback cannot delete later personal work", async (t) => {
  const { s, p, folder } = fixture(t);
  fs.mkdirSync(path.join(folder, "docs"));
  fs.writeFileSync(path.join(folder, "docs/guide.md"), "My existing guide");
  s.bundleSave(bundle());
  const plan = await s.bundlePlan(p.id, "example.docs", "1.0.0", {});
  assert.equal(plan.files[0].conflict, true);
  assert.throws(() => s.filesApply(plan.id, plan.hash));
  s.filesApply(plan.id, plan.hash, { "docs/guide.md": { mode: "local" } });
  assert.equal(
    fs.readFileSync(path.join(folder, "docs/guide.md"), "utf8"),
    "My existing guide",
  );
  const old = s.data.fileTransactions.at(-1);
  fs.writeFileSync(path.join(folder, "docs/guide.md"), "Later personal work");
  assert.throws(() => s.filesRollbackPlan(p.id, old.id), /afterwards/);
});
test("capture masks known assignments and package plans reject secrets, traversal, scripts and escaping links", async (t) => {
  const { s, p, folder, root } = fixture(t);
  fs.writeFileSync(
    path.join(folder, "sample.js"),
    'const token="MY_PRIVATE_TOKEN"; const title="Example";',
  );
  const capture = s.bundleCapture(p.id, {
    id: "example.capture",
    version: "1.0.0",
    name: "Capture",
    paths: ["sample.js"],
    parameters: { name: { type: "string", default: "Example" } },
  });
  assert.equal(capture.redactions, 1);
  assert.ok(!JSON.stringify(capture).includes("MY_PRIVATE_TOKEN"));
  assert.ok(capture.draft.files[0].content.includes("{{name}}"));
  assert.throws(() => s.bundleSave({ ...bundle(), hooks: ["bad"] }));
  assert.throws(() =>
    s.bundleSave({
      ...bundle(),
      files: [{ path: "../outside.md", content: "bad" }],
    }),
  );
  const outside = path.join(root, "outside");
  fs.mkdirSync(outside);
  fs.symlinkSync(
    outside,
    path.join(folder, "linked"),
    process.platform === "win32" ? "junction" : "dir",
  );
  s.bundleSave({
    ...bundle(),
    files: [{ path: "linked/private.md", content: "bad" }],
  });
  await assert.rejects(s.bundlePlan(p.id, "example.docs", "1.0.0", {}));
  assert.equal(fs.existsSync(path.join(outside, "private.md")), false);
});
test("project definition preserves instructions, plans provider references once and restores exact original files", (t) => {
  const { s, p, folder } = fixture(t);
  fs.writeFileSync(
    path.join(folder, "package.json"),
    JSON.stringify({ scripts: { dev: "node app.js", test: "node --test" } }),
  );
  fs.writeFileSync(
    path.join(folder, "AGENTS.md"),
    "Original Codex instructions\n",
  );
  const values = {
    commands: { start: "dev", test: "test" },
    paths: ["src"],
    documents: [],
    taskSource: "local",
    doneCriteria: "Tests pass and human reviews",
  };
  const plan = s.definitionPlan(p.id, values, "codex");
  assert.equal(fs.existsSync(path.join(folder, "arkelab.project.json")), false);
  s.filesApply(plan.id, plan.hash);
  const agents = fs.readFileSync(path.join(folder, "AGENTS.md"), "utf8");
  assert.ok(agents.startsWith("Original Codex instructions"));
  assert.ok(
    !JSON.stringify(s.definitionRead(p.id).definition).includes(folder),
  );
  const claude = s.definitionPlan(p.id, values, "claude");
  s.filesApply(claude.id, claude.hash);
  assert.ok(
    !fs
      .readFileSync(path.join(folder, "AGENTS.md"), "utf8")
      .includes("arkelab:context:start"),
  );
  assert.ok(
    fs
      .readFileSync(path.join(folder, "CLAUDE.md"), "utf8")
      .includes("read the relevant sections of arkelab-context.md"),
  );
  const rollback = s.filesRollbackPlan(p.id, s.data.fileTransactions.at(-1).id);
  s.filesApply(rollback.id, rollback.hash);
  assert.equal(fs.existsSync(path.join(folder, "CLAUDE.md")), false);
  assert.equal(fs.readFileSync(path.join(folder, "AGENTS.md"), "utf8"), agents);
});
