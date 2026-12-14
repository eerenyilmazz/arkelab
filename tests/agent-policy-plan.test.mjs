// The agent tool policy hook is added and removed only through the ai-tools plan/apply flow (ADR-006).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const aiTools = require("../electron/ai-tools.cjs");
const policy = require("../electron/agent-policy.cjs");

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arkelab-policy-plan-"));
  const project = path.join(root, "project"),
    data = path.join(root, "data");
  fs.mkdirSync(path.join(project, ".claude"), { recursive: true });
  fs.mkdirSync(data);
  const other = { matcher: "Bash", hooks: [{ type: "command", command: "node own-check.mjs", timeout: 30 }] };
  fs.writeFileSync(
    path.join(project, ".claude", "settings.json"),
    JSON.stringify({ permissions: { allow: ["Bash(npm test)"] }, hooks: { PreToolUse: [other] } }, null, 2),
  );
  const services = Object.assign(Object.create(aiTools), {
    privateRoot: data,
    data: { preferences: { agentToolPolicy: true }, projects: [{ id: "p1", path: project }] },
    project: (id) => {
      if (id !== "p1") throw Error("Record not found");
      return { id, path: project };
    },
    fileTarget() {},
  });
  const read = (name) => JSON.parse(fs.readFileSync(path.join(project, ".claude", name), "utf8"));
  const shared = () => read("settings.json"),
    settings = () => read("settings.local.json");
  return { root, project, data, services, settings, shared, other };
}

test("turning the policy on adds one PreToolUse hook to the local settings and leaves the shared file alone", (t) => {
  const { root, project, services, settings, shared, other } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const before = fs.readFileSync(path.join(project, ".claude", "settings.json"), "utf8");
  assert.equal(policy.sync(services, "p1", true), true);
  assert.equal(fs.readFileSync(path.join(project, ".claude", "settings.json"), "utf8"), before);
  assert.deepEqual(shared().hooks.PreToolUse, [other]);
  assert.deepEqual(settings().hooks.PreToolUse, [
    { matcher: policy.MATCHER, hooks: [{ type: "command", command: policy.hookCommand(), timeout: 30 }] },
  ]);
  // Applying again changes nothing.
  assert.equal(policy.sync(services, "p1", true), false);
  assert.equal(settings().hooks.PreToolUse.length, 1);
  // The change went through plan/apply, which keeps a backup of every plan.
  assert.ok(fs.readdirSync(path.join(services.privateRoot, "ai-config-backups")).length >= 1);
});

test("a hook left from an older install location is replaced, not duplicated", (t) => {
  const { root, services, settings } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  policy.sync(services, "p1", true);
  const s = settings();
  s.hooks.PreToolUse[0].hooks[0].command = 'node "C:/Old/arke-tools/agent-policy-hook.mjs"';
  fs.writeFileSync(path.join(services.project("p1").path, ".claude", "settings.local.json"), JSON.stringify(s));
  assert.equal(policy.sync(services, "p1", true), true);
  const groups = settings().hooks.PreToolUse;
  assert.equal(groups.length, 1);
  assert.equal(groups[0].hooks[0].command, policy.hookCommand());
});

test("turning the policy off removes only ArkeLab's hook", (t) => {
  const { root, services, settings, shared, other } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  policy.sync(services, "p1", true);
  services.data.preferences.agentToolPolicy = false;
  assert.deepEqual(policy.removeEverywhere(services), []);
  assert.deepEqual(settings().hooks.PreToolUse, []);
  assert.deepEqual(shared().hooks.PreToolUse, [other]);
  assert.equal(policy.sync(services, "p1", false), false);
});

// An earlier build wrote the entry into the shared .claude/settings.json.
function legacy(project, other) {
  const entry = { matcher: policy.MATCHER, hooks: [{ type: "command", command: policy.hookCommand(), timeout: 30 }] };
  const file = path.join(project, ".claude", "settings.json");
  const s = JSON.parse(fs.readFileSync(file, "utf8"));
  s.hooks.PreToolUse = [other, entry];
  fs.writeFileSync(file, JSON.stringify(s, null, 2));
}

test("an entry left in the shared settings.json is cleaned up when the policy is turned off", (t) => {
  const { root, project, services, shared, other } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  legacy(project, other);
  services.data.preferences.agentToolPolicy = false;
  assert.deepEqual(policy.removeEverywhere(services), []);
  assert.deepEqual(shared().hooks.PreToolUse, [other]);
  assert.deepEqual(shared().permissions, { allow: ["Bash(npm test)"] });
});

test("turning the policy on moves an entry from the shared settings.json to the local file", (t) => {
  const { root, project, services, settings, shared, other } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  legacy(project, other);
  assert.equal(policy.sync(services, "p1", true), true);
  assert.deepEqual(shared().hooks.PreToolUse, [other]);
  assert.equal(settings().hooks.PreToolUse.length, 1);
});

const git = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" });

test("in a Git project the install path never reaches a file Git would commit", (t) => {
  const { root, project, services } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(git(project, "init", "-q").status, 0);
  // Ignore the machine's global excludes so the test sees what ArkeLab itself does.
  fs.writeFileSync(path.join(root, "no-excludes"), "");
  assert.equal(git(project, "config", "core.excludesFile", path.join(root, "no-excludes")).status, 0);
  assert.notEqual(git(project, "check-ignore", "-q", "--", policy.LOCAL_FILE).status, 0);
  policy.sync(services, "p1", true);
  assert.equal(git(project, "check-ignore", "-q", "--", policy.LOCAL_FILE).status, 0);
  assert.equal(git(project, "add", "-A").status, 0);
  const staged = git(project, "diff", "--cached", "--name-only").stdout.split("\n").filter(Boolean);
  assert.ok(staged.includes(".claude/settings.json"));
  assert.ok(!staged.includes(policy.LOCAL_FILE));
  const hookDir = path.dirname(policy.hookPath());
  for (const file of staged) {
    const text = fs.readFileSync(path.join(project, file), "utf8");
    for (const form of [hookDir, hookDir.split(path.sep).join("/"), JSON.stringify(hookDir).slice(1, -1)])
      assert.ok(!text.includes(form), file + " contains the install path");
  }
  // Nothing is added to a committed .gitignore; the exclusion is repository-local.
  assert.ok(!staged.includes(".gitignore"));
  // Running sync again does not repeat the exclusion line.
  policy.sync(services, "p1", true);
  const exclude = fs.readFileSync(path.join(project, ".git", "info", "exclude"), "utf8");
  assert.equal(exclude.split("/" + policy.LOCAL_FILE).length, 2);
});

test("a tracked settings.local.json is refused instead of written", (t) => {
  const { root, project, services } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(git(project, "init", "-q").status, 0);
  fs.writeFileSync(path.join(project, policy.LOCAL_FILE), "{}\n");
  assert.equal(git(project, "add", "-f", "--", policy.LOCAL_FILE).status, 0);
  assert.throws(() => policy.sync(services, "p1", true), /tracked by Git/);
  assert.equal(fs.readFileSync(path.join(project, policy.LOCAL_FILE), "utf8"), "{}\n");
});

test("policy and audit paths reach only Claude terminals, and only when the setting is on", (t) => {
  const { root, data, services } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(policy.env(services, "p1", "claude"), {
    AGT_CLAUDE_POLICY_PATH: policy.policyPath(),
    AGT_CLAUDE_AUDIT_PATH: path.join(data, "agent-policy", "p1.audit.json"),
  });
  assert.ok(!policy.env(services, "p1", "claude").AGT_CLAUDE_AUDIT_PATH.includes(path.join(os.homedir(), ".claude")));
  assert.deepEqual(policy.env(services, "p1", "codex"), {});
  services.data.preferences.agentToolPolicy = false;
  assert.deepEqual(policy.env(services, "p1", "claude"), {});
  assert.throws(() => policy.auditPath(services, "../p1"));
});

test("decision counts come from the project's audit log", async (t) => {
  const { root, project, services } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  policy.sync(services, "p1", true);
  assert.deepEqual(
    { ...(await policy.stats(services, "p1")), since: null, until: null },
    { enabled: true, installed: true, allow: 0, ask: 0, deny: 0, total: 0, valid: true, since: null, until: null },
  );
  const env = { ...process.env, ...policy.env(services, "p1", "claude") };
  for (const command of ["git status", "npm test", "git push origin main", "rm -rf src"]) {
    const r = spawnSync(process.execPath, [policy.hookPath()], {
      input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: project, session_id: "t" }),
      encoding: "utf8",
      env,
    });
    assert.equal(r.status, 0, r.stderr);
  }
  const counts = await policy.stats(services, "p1");
  assert.deepEqual([counts.allow, counts.ask, counts.deny, counts.total, counts.valid], [2, 1, 1, 4, true]);
  assert.ok(counts.since && counts.until);
});
