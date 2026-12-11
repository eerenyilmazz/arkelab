import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
test("Git stage/unstage/manual commit preserve changes; development worktree writes stay separate", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-git-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-git-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const folder = path.join(root, "project");
  fs.mkdirSync(folder);
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: folder,
      windowsHide: true,
      stdio: "pipe",
    });
  git("init", "-b", "main");
  git("config", "user.name", "Arke Test");
  git("config", "user.email", "test@example.invalid");
  fs.writeFileSync(path.join(folder, "README.md"), "base");
  git("add", "README.md");
  git("commit", "-m", "base");
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(folder);
  fs.writeFileSync(path.join(folder, "README.md"), "personal change");
  let files = await s.gitFiles(p.id);
  assert.equal(files[0].staged, false);
  await s.git(p.id, "stage", "README.md");
  assert.equal((await s.gitFiles(p.id))[0].staged, true);
  await s.git(p.id, "unstage", "README.md");
  assert.equal(
    fs.readFileSync(path.join(folder, "README.md"), "utf8"),
    "personal change",
  );
  await s.git(p.id, "stage", "README.md");
  await s.git(p.id, "commit", "Manual message");
  const worktree = await s.devWorktree(p.id, "feature");
  assert.equal(worktree.parentProjectId, p.id);
  fs.writeFileSync(path.join(worktree.path, "README.md"), "isolated change");
  assert.equal(
    fs.readFileSync(path.join(folder, "README.md"), "utf8"),
    "personal change",
  );
  assert.throws(() => s.templatePlan("../escape"));
  assert.equal(
    git("log", "--format=%s", "-1").toString().trim(),
    "Manual message",
  );
});
