import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const { branchSlug } = require("../electron/task-git.cjs");

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "arke-taskgit-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, "repo");
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@t");
  git("config", "user.name", "Test");
  git("commit", "-q", "--allow-empty", "-m", "ilk");
  const s = new Services(path.join(root, "private", "state.json"));
  s.data.projects.push({ id: "p", name: "ArkeLab", path: repo });
  return { s, git };
}

test("cards find their commits and branches, start on work and get marked merged", async (t) => {
  const { s, git } = fixture(t);
  s.addTask("p", "Sign-in form", {}, "ayaz");
  s.addTask("p", "Report screen", { status: "ready" }, "ayaz");
  s.addTask("p", "Untouched", {}, "ayaz");
  const [login, report, idle] = s.data.tasks;
  git("switch", "-q", "-c", "arke-2-report");
  git("commit", "-q", "--allow-empty", "-m", "ARKE-2 report skeleton");
  git("switch", "-q", "main");
  git("commit", "-q", "--allow-empty", "-m", "fix(arke-1): validation");
  const links = await s.taskGitLinks("p");
  assert.equal(links.defaultBranch, "main");
  assert.equal(links.byKey["ARKE-1"].merged, true);
  assert.equal(links.byKey["ARKE-2"].merged, false);
  assert.deepEqual(links.byKey["ARKE-2"].branches.map((b) => b.name), ["arke-2-report"]);
  assert.equal(login.merged, true, "a referencing commit on main sets the merged flag");
  assert.equal(login.status, "todo", "merged work is not dragged into progress");
  assert.equal(report.status, "in_progress", "a branch for the card starts it");
  assert.equal(idle.status, "todo");
  assert.ok(report.history.some((h) => h.actor === "git (automatic)" && h.field === "status"));
  s.setGitAutomation("p", false);
  git("commit", "-q", "--allow-empty", "-m", "ARKE-3 started");
  await s.taskGitLinks("p");
  assert.equal(idle.status, "todo", "automation can be switched off per project");
});

test("starting a branch from a card names it by key and walks the card into progress", async (t) => {
  const { s, git } = fixture(t);
  s.addTask("p", "Sign-out Flow Ñandú", {}, "ayaz");
  const task = s.data.tasks[0];
  assert.equal(branchSlug(task), "arke-1-sign-out-flow-nandu");
  await assert.rejects(s.taskStartBranch(task.id, "rastgele-dal", "ayaz"), /ARKE-1/);
  const result = await s.taskStartBranch(task.id, "", "ayaz");
  assert.equal(result.branch, "arke-1-sign-out-flow-nandu");
  assert.equal(git("branch", "--show-current").toString().trim(), "arke-1-sign-out-flow-nandu");
  assert.equal(task.status, "in_progress");
  assert.deepEqual(task.history.filter((h) => h.field === "status").map((h) => h.to), ["ready", "in_progress"]);
});

test("Jira cards link by their Jira key; Jira keeps their status, the merged flag is local", async (t) => {
  const { s, git } = fixture(t);
  s.addTask("p", "PROJ-7 · Payment screen", { status: "todo" }, "ayaz");
  const task = s.data.tasks[0];
  Object.assign(task, { source: "jira", remoteId: "conn1:PROJ-7", localTitle: "Payment screen" });
  git("commit", "-q", "--allow-empty", "-m", "PROJ-7 payment validation");
  const links = await s.taskGitLinks("p");
  assert.equal(links.byKey["PROJ-7"].commits.length, 1);
  assert.equal(task.status, "todo", "Jira owns the status");
  assert.equal(task.merged, true);
  const started = await s.taskStartBranch(task.id, "", "ayaz");
  assert.equal(started.branch, "proj-7-payment-screen");
  assert.equal(task.status, "todo");
});

test("commit SHAs are noted on the card once, merged work goes to review, branch start is safe", async (t) => {
  const { s, git } = fixture(t);
  s.addTask("p", "Payment", { status: "ready" }, "ayaz");
  const task = s.data.tasks[0];
  const notes = [];
  const moves = [];
  const writer = { comment: async (card, text) => notes.push([card.key, text]), move: async (card, status) => { moves.push(status); s.moveTask(card.id, status, "test"); } };
  const repo = s.project("p").path;
  fs.writeFileSync(path.join(repo, "a.txt"), "1");
  git("add", "a.txt");
  await assert.rejects(s.taskStartBranch(task.id, "", "ayaz", { writer }), /uncommitted changes/);
  git("commit", "-q", "-m", "preparation");
  const first = await s.taskStartBranch(task.id, "", "ayaz", { writer });
  assert.equal(task.status, "in_progress");
  assert.match(notes.at(-1)[1], /Work started · branch arke-1-payment/);
  git("switch", "-q", "main");
  const again = await s.taskStartBranch(task.id, "", "ayaz", { writer });
  assert.equal(again.branch, first.branch, "an existing task branch is switched to, not recreated");
  git("commit", "-q", "--allow-empty", "-m", "ARKE-1 payment form");
  await s.taskGitLinks("p", { writer });
  await s.taskGitLinks("p", { writer });
  assert.equal(notes.filter(([, text]) => /^Commit /.test(text)).length, 1, "each commit is noted once");
  git("switch", "-q", "main");
  git("merge", "-q", "--no-ff", "-m", "merge", first.branch);
  await s.taskGitLinks("p", { writer });
  assert.deepEqual(moves, ["in_review"]);
  assert.equal(task.status, "in_review", "Done stays a person's call");
});
