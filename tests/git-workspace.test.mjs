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
function fixture(t, repository = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-gitws-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, "project");
  fs.mkdirSync(folder);
  if (repository) {
    git(folder, "init", "-q", "-b", "main");
    fs.writeFileSync(path.join(folder, "a.txt"), "one\n");
    git(folder, "add", ".");
    git(folder, "commit", "-qm", "first commit");
  }
  const s = new Services(path.join(root, "private", "state.json"));
  return { folder, s, p: s.addProject(folder) };
}

test("a folder without Git reports no repository", async (t) => {
  const { s, p } = fixture(t, false);
  const summary = await s.gitSummary(p.id);
  assert.deepEqual(summary, { repository: false, files: [], branch: null, ahead: 0, behind: 0, log: [], remotes: [] });
});

test("the summary lists branch, log and changed files", async (t) => {
  const { folder, s, p } = fixture(t);
  fs.writeFileSync(path.join(folder, "a.txt"), "two\n");
  fs.writeFileSync(path.join(folder, "new.txt"), "fresh\n");
  const summary = await s.gitSummary(p.id);
  assert.equal(summary.repository, true);
  assert.equal(summary.branch, "main");
  assert.equal(summary.log.length, 1);
  assert.ok(summary.files.some((f) => f.path === "a.txt"));
  assert.ok(summary.files.some((f) => f.path === "new.txt" && f.status === "??"));
  assert.equal(summary.ahead, null); // no upstream configured
});

test("commit detail and diffs are limited to the commit's and the change list's files", async (t) => {
  const { folder, s, p } = fixture(t);
  const hash = git(folder, "rev-parse", "HEAD").trim();
  const detail = await s.gitCommitDetail(p.id, hash);
  assert.equal(detail.body, "first commit");
  assert.deepEqual(detail.files, [{ status: "A", path: "a.txt" }]);
  assert.match(await s.gitCommitDiff(p.id, hash, "a.txt"), /\+one/);
  await assert.rejects(s.gitCommitDiff(p.id, hash, "other.txt"), /not in this commit/);
  await assert.rejects(s.gitCommitDetail(p.id, "zz"), /Invalid commit/);
  fs.writeFileSync(path.join(folder, "a.txt"), "two\n");
  fs.writeFileSync(path.join(folder, "new.txt"), "fresh\n");
  assert.match(await s.gitFileDiff(p.id, "a.txt", false), /-one\n\+two/);
  assert.equal(await s.gitFileDiff(p.id, "new.txt", false), "New file\n\nfresh\n");
  git(folder, "add", "a.txt");
  assert.match(await s.gitFileDiff(p.id, "a.txt", true), /\+two/);
  await assert.rejects(s.gitFileDiff(p.id, "missing.txt", false), /not in the change list/);
  await assert.rejects(s.gitFileDiff(p.id, "a\nb", false), /File path required/);
});
