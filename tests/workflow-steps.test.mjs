import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const { definition } = require("../electron/daily-routines.cjs");
const steps = require("../electron/workflow-steps.cjs");
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-steps-")),
    project = path.join(root, "project"),
    remote = path.join(root, "remote.git");
  fs.mkdirSync(project);
  const git = (...args) => execFileSync("git", args, { cwd: project, encoding: "utf8", windowsHide: true }).trim();
  execFileSync("git", ["init", "--bare", remote], { stdio: "ignore" });
  git("init", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  fs.writeFileSync(path.join(project, "package.json"), JSON.stringify({ name: "steps-fixture", version: "1.0.0", scripts: { check: 'node -e "console.log(1)"' } }));
  fs.writeFileSync(path.join(project, "a.txt"), "base\n");
  git("add", ".");
  git("commit", "-m", "initial");
  git("remote", "add", "origin", remote);
  git("push", "origin", "main");
  const s = new Services(path.join(root, "profile", "state.json")),
    p = s.addProject(project);
  return { root, project, git, s, p };
}
const save = (f, list, more = {}) => f.s.routineSave(f.p.id, { name: "Steps", purpose: "test", parameters: [], steps: list, ...more });
async function start(f, saved, values = {}) {
  const plan = await f.s.routinePlan(f.p.id, saved.id, saved.version, values);
  return f.s.routineStart(f.p.id, plan.id, plan.hash);
}
const run = (f, id) => f.s.data.dailyRoutineRuns.find((r) => r.id === id);
async function until(f, id, done) {
  const limit = Date.now() + 30000;
  while (Date.now() < limit) {
    if (done(run(f, id))) return run(f, id);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw Error("Workflow did not reach the expected state: " + run(f, id)?.status);
}
const settled = (r) => !["running", "cancelling", "waiting"].includes(r.status);
async function finish(f, saved, values) {
  const started = await start(f, saved, values);
  return until(f, started.id, settled);
}
const commit = (f, file, text, message) => {
  fs.writeFileSync(path.join(f.project, file), text);
  f.git("add", ".");
  f.git("commit", "-m", message);
};

test("preflight and version checks fail with a readable checklist and pass once fixed", async () => {
  const f = fixture();
  assert.match((await finish(f, save(f, [{ type: "check-preflight" }]))).steps[0].output, /✓ Working tree clean[\s\S]*Up to date with origin\/main/);
  f.git("switch", "-c", "feature");
  commit(f, "b.txt", "b\n", "feature work");
  const noBump = await finish(f, save(f, [{ type: "check-version" }], { name: "Version" }));
  assert.equal(noBump.status, "failed");
  assert.match(noBump.error, /is not greater/);
  fs.writeFileSync(path.join(f.project, "package.json"), JSON.stringify({ name: "steps-fixture", version: "1.0.1", scripts: { check: 'node -e "console.log(1)"' } }));
  f.git("commit", "-am", "bump");
  const bumped = await finish(f, save(f, [{ type: "check-version" }], { name: "Version 2" }));
  assert.equal(bumped.status, "passed");
  assert.match(bumped.steps[0].output, /1\.0\.0 → 1\.0\.1/);
  fs.writeFileSync(path.join(f.project, "dirty.txt"), "x");
  const dirty = await finish(f, save(f, [{ type: "check-preflight" }], { name: "Dirty" }));
  assert.equal(dirty.status, "failed");
  assert.match(dirty.steps[0].output, /✗ The working tree is not clean/);
});

test("conflict check names the files that would conflict with main and passes when none do", async () => {
  const f = fixture();
  f.git("switch", "-c", "feature");
  commit(f, "a.txt", "feature\n", "feature edit");
  f.git("switch", "main");
  commit(f, "a.txt", "main\n", "main edit");
  f.git("push", "origin", "main");
  f.git("switch", "feature");
  const conflict = await finish(f, save(f, [{ type: "check-conflicts" }]));
  assert.equal(conflict.status, "failed");
  assert.match(conflict.steps[0].output, /✗ a\.txt/);
  f.git("reset", "--hard", "HEAD~1");
  commit(f, "c.txt", "c\n", "unrelated");
  const clean = await finish(f, save(f, [{ type: "check-conflicts" }], { name: "Clean" }));
  assert.equal(clean.status, "passed");
});

test("an approval step pauses the run until a person approves; rejecting or cancelling ends it", async () => {
  const f = fixture(),
    saved = save(f, [{ type: "approval", message: "Continue?" }, { type: "git-status" }]);
  const approved = await start(f, saved);
  await until(f, approved.id, (r) => r.status === "waiting");
  assert.equal(run(f, approved.id).steps[0].status, "waiting");
  assert.throws(() => f.s.routineApprove("other-project", approved.id, true), /waiting for approval/);
  f.s.routineApprove(f.p.id, approved.id, true);
  const done = await until(f, approved.id, settled);
  assert.equal(done.status, "passed");
  assert.equal(done.steps[1].status, "passed");
  assert.throws(() => f.s.routineApprove(f.p.id, approved.id, true), /waiting for approval/);
  const rejected = await start(f, saved);
  await until(f, rejected.id, (r) => r.status === "waiting");
  f.s.routineApprove(f.p.id, rejected.id, false);
  const refused = await until(f, rejected.id, settled);
  assert.equal(refused.status, "failed");
  assert.match(refused.error, /Approval rejected/);
  assert.equal(refused.steps[1].status, "pending", "later steps never run after a rejection");
  const stopped = await start(f, saved);
  await until(f, stopped.id, (r) => r.status === "waiting");
  await f.s.routineCancel(f.p.id, stopped.id);
  assert.equal((await until(f, stopped.id, settled)).status, "cancelled");
});

test("board steps use the app task workflow, never move a card to Done, and fill built-in variables", async () => {
  const f = fixture(),
    calls = [];
  f.s.addTask(f.p.id, "ARKE-7 · Sample job");
  f.s._routineApp = {
    tasks: () => ({
      transition: async (project, id, args, agent) => (calls.push(["transition", id, args.status, agent]), { completed: true }),
      comment: async (project, id, text, author) => (calls.push(["comment", id, text, author]), {}),
    }),
    notify: (title, body) => calls.push(["notify", title, body]),
  };
  assert.throws(() => definition({ name: "x", purpose: "", steps: [{ type: "task-transition", task: "ARKE-7", to: "done" }] }), /Done/);
  const saved = save(f, [
    { type: "task-comment", task: "{{task}}", text: "Passed: {{@workflow}} {{@branch}}" },
    { type: "task-transition", task: "{{task}}", to: "in_review" },
    { type: "notify", text: "Done {{@commit}}" },
  ], { name: "Review", parameters: [{ name: "task", label: "Task", default: "ARKE-7", required: true }] });
  const done = await finish(f, saved);
  assert.equal(done.status, "passed", done.error);
  const task = f.s.data.tasks.find((t) => t.title.startsWith("ARKE-7"));
  assert.deepEqual(calls[0], ["comment", task.id, "Passed: Review main", "workflow (Review)"]);
  assert.deepEqual(calls[1], ["transition", task.id, "in_review", "workflow (Review)"]);
  assert.match(calls[2][2], /^Done [a-f0-9]{7,}$/);
  const missing = await finish(f, saved, { task: "ARKE-99" });
  assert.equal(missing.status, "failed");
  assert.match(missing.error, /ARKE-99 not found in this project/);
  await assert.rejects(f.s.routinePlan(f.p.id, saved.id, saved.version, { task: "arke 7; rm" }), /Invalid task key/);
});

test("build cleanup keeps active executables, rollback, and in-progress packages", async (t) => {
  const { cleanupBuilds } = require("../electron/build-retention.cjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-builds-")),
    base = path.join(root, "app-updates", "builds"),
    id = (n) => String(n).repeat(40).slice(0, 40);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(base, { recursive: true });
  [1, 2, 3, 4, 5, 6, 7].forEach((n, index) => {
    fs.mkdirSync(path.join(base, id(n)));
    if (n !== 4) fs.writeFileSync(path.join(base, id(n), "verified.json"), "{}");
    const at = new Date(Date.now() - (10 - index) * 3600000);
    fs.utimesSync(path.join(base, id(n)), at, at);
  });
  fs.mkdirSync(path.join(base, "not-a-build"));
  fs.writeFileSync(path.join(root, "app-updates", "current.json"), "\uFEFF" + JSON.stringify({ commit: id(1) }));
  fs.writeFileSync(path.join(root, "app-updates", "previous.json"), JSON.stringify({ commit: id(2) }));
  const listExecutables = async () => [path.join(fs.realpathSync(base), id(3), "mac-arm64", "ArkeLab Dev")];
  const message = await cleanupBuilds(root, 1, { listExecutables });
  assert.match(message, /2 old builds deleted/);
  assert.deepEqual(fs.readdirSync(base).sort(), [id(1), id(2), id(3), id(4), id(7), "not-a-build"].sort());
  assert.match(await cleanupBuilds(root, 0, { listExecutables }), /1 old builds deleted/);
  assert.deepEqual(fs.readdirSync(base).sort(), [id(1), id(2), id(3), id(4), "not-a-build"].sort());
  await assert.rejects(cleanupBuilds(root, 0, { listExecutables: async () => { throw Error("process inventory unavailable"); } }), /inventory unavailable/);
  assert.equal(await cleanupBuilds(path.join(root, "missing"), 2), "No builds to delete");
  assert.throws(() => definition({ name: "x", purpose: "", steps: [{ type: "cleanup-builds", keep: 0 }] }), /1–5/);
});

test("report steps write a handoff note Git ignores, summarise token usage, and compare team branches", async () => {
  const f = fixture();
  f.s.addTask(f.p.id, "ARKE-8 · Open task");
  f.s.data.usage.push(
    { eventId: "1", provider: "codex", model: "gpt-x", projectId: f.p.id, at: new Date().toISOString(), input: 1000, output: 200 },
    { eventId: "2", provider: "codex", model: "gpt-x", projectId: f.p.id, at: new Date(Date.now() - 3 * 86400000).toISOString(), input: 50, output: 5 },
    { eventId: "3", provider: "claude", model: "opus", projectId: "other", at: new Date().toISOString(), input: 9, output: 9 },
  );
  f.git("switch", "-c", "teammate");
  commit(f, "a.txt", "theirs\n", "their edit");
  f.git("push", "origin", "teammate");
  f.git("switch", "main");
  f.git("switch", "-c", "mine");
  commit(f, "a.txt", "mine\n", "my edit");
  const report = await finish(f, save(f, [{ type: "report-handoff" }, { type: "report-usage" }, { type: "report-team" }]));
  assert.equal(report.status, "passed", report.error);
  const note = fs.readFileSync(path.join(f.project, ".arkelab", "handoff.md"), "utf8");
  assert.match(note, /Handoff note/);
  assert.match(note, /Branch: mine/);
  assert.match(note, /ARKE-8/);
  assert.equal(f.git("status", "--porcelain"), "", "the handoff note never shows up as a project change");
  assert.match(report.steps[1].output, /codex · gpt-x: 1,000 in · 200 out · 1 records/);
  assert.match(report.steps[1].output, /Last 7 days:\n {2}codex · gpt-x: 1,050 in/);
  assert.doesNotMatch(report.steps[1].output, /opus/);
  assert.match(report.steps[2].output, /✗ origin\/teammate: 1 shared files → a\.txt/);
});

test("service steps start a project script as a managed service and stop it again", async () => {
  const f = fixture(),
    file = path.join(f.project, "package.json"),
    pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  pkg.scripts.dev = 'node -e "setTimeout(()=>{},30000)"';
  fs.writeFileSync(file, JSON.stringify(pkg));
  f.git("commit", "-am", "dev script");
  const saved = save(f, [{ type: "service-start", script: "dev" }, { type: "git-status" }, { type: "service-stop", script: "dev" }, { type: "service-stop", script: "dev" }]);
  try {
    const done = await finish(f, saved);
    assert.equal(done.status, "passed", done.error);
    assert.match(done.steps[0].output, /dev service started/);
    assert.match(done.steps[2].output, /dev service stopped/);
    assert.match(done.steps[3].output, /no service to stop/);
  } finally {
    await f.s.serviceShutdown?.();
  }
});

test("agents run workflows through the bridge with a short wait and a compact result, but never publish or approve", async (t) => {
  const { Bridge } = require("../electron/bridge.cjs");
  const f = fixture(),
    file = path.join(f.project, "package.json"),
    pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  pkg.scripts.slow = 'node -e "setTimeout(()=>console.log(\'LONG-OUTPUT-\'.repeat(400)),2500)"';
  fs.writeFileSync(file, JSON.stringify(pkg));
  f.git("commit", "-am", "slow script");
  f.s.preferences({ agentTools: true, agentToolPermissions: ["recipes"] });
  const bridge = await new Bridge().start();
  t.after(() => bridge.close());
  const env = bridge.grant(f.s, f.p.id);
  const call = async (action, args = {}) => (await fetch(env.ARKELAB_ENDPOINT + "/action", { method: "POST", headers: { Authorization: "Bearer " + env.ARKELAB_TOKEN }, body: JSON.stringify({ action, args }) })).json();
  const quick = (await call("routine.save", { name: "Quick", purpose: "short", steps: [{ type: "git-status" }] })).result;
  const fast = await call("routine.run", { id: quick.id, waitSeconds: 10 });
  assert.equal(fast.result.status, "passed");
  assert.deepEqual(fast.result.steps.map((s) => [s.n, s.type, s.status]), [[1, "git-status", "passed"]]);
  const slow = (await call("routine.save", { name: "Slow", purpose: "long", steps: [{ type: "npm", script: "slow" }, { type: "approval", message: "Continue?" }] })).result;
  const started = await call("routine.run", { id: slow.id, waitSeconds: 0 });
  assert.equal(started.result.status, "running");
  assert.match(started.result.note, /routine\.result/);
  const waiting = await call("routine.result", { runId: started.result.runId, waitSeconds: 25 });
  assert.equal(waiting.result.status, "waiting", JSON.stringify(waiting));
  assert.match(waiting.result.note, /the agent cannot approve/);
  assert.ok(JSON.stringify(waiting.result).length < 2500, "a long script log never reaches the agent in full");
  assert.ok(waiting.result.steps[0].output.length <= 160);
  assert.equal((await call("routine.cancel", { runId: started.result.runId })).result.status, "cancelling");
  await until(f, started.result.runId, settled);
  const publishing = (await call("routine.save", { name: "Publish", purpose: "publish", steps: [{ type: "git-status" }, { type: "git-push" }] })).result;
  const refused = await call("routine.run", { id: publishing.id });
  assert.match(refused.error, /includes a publish\/push step/);
  assert.equal(f.s.data.dailyRoutineRuns.filter((r) => r.routineId === publishing.id).length, 0);
  assert.equal((await call("routine.result", { runId: "missing" })).error, "The run record was not found in this project");
  const list = (await call("routine.list")).result;
  assert.ok(list.routines.every((r) => Array.isArray(r.steps) && typeof r.steps[0] === "string"), "list carries step types, not full definitions");
  assert.equal(list.routines.find((r) => r.id === quick.id).last.status, "passed");
  assert.ok(JSON.stringify(list).length < 12000);
  const got = (await call("routine.get", { id: slow.id })).result;
  assert.equal(got.versions, 1);
  assert.equal(got.revision.steps.length, 2);
  assert.ok((await call("routine.get", { id: slow.id, version: 9 })).error);
});
