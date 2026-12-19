import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const { Bridge } = require("../electron/bridge.cjs");

test('PM dispatch tool requires team permission and retains the originating terminal identity', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arke-pm-bridge-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = new Services(path.join(root, 'state.json'));
  const folder = path.join(root, 'project'); fs.mkdirSync(folder);
  const project = s.addProject(folder);
  s.preferences({ agentTools: true, agentToolPermissions: [] });
  const bridge = await new Bridge().start(); t.after(() => bridge.close());
  bridge.companyDispatch = async (context, args) => ({ sessionId: context.sessionId, projectId: context.projectId, roleId: args.roleId });
  const request = async (env, action, args) => {
    const response = await fetch(env.ARKELAB_ENDPOINT + '/action', { method: 'POST', headers: { Authorization: 'Bearer ' + env.ARKELAB_TOKEN }, body: JSON.stringify({ action, args }) });
    return { status: response.status, body: await response.json() };
  };
  const denied = bridge.grant(s, project.id);
  assert.equal((await request(denied, 'company.dispatch', { roleId: 'frontend-developer', instruction: 'Build' })).status, 400);
  s.preferences({ agentToolPermissions: ['team'] });
  const allowed = bridge.grant(s, project.id); bridge.keep('pm-session', allowed.ARKELAB_TOKEN, project.id);
  const result = await request(allowed, 'company.dispatch', { roleId: 'frontend-developer', instruction: 'Build' });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.result, { sessionId: 'pm-session', projectId: project.id, roleId: 'frontend-developer' });
});
test("CLI/MCP bridge scopes every entry point, revokes disabled tools, and implements stdio calls", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bridge-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-bridge-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const s = new Services(path.join(root, "private", "state.json"));
  const a = path.join(root, "a"),
    b = path.join(root, "b");
  fs.mkdirSync(a);
  fs.mkdirSync(b);
  fs.writeFileSync(path.join(a, "README.md"), "allowed");
  fs.writeFileSync(path.join(b, "README.md"), "PRIVATE_SIBLING");
  const project = s.addProject(a),
    other = s.addProject(b);
  s.addTask(other.id, "PRIVATE_OTHER_TASK");
  const bridge = await new Bridge().start();
  t.after(() => bridge.close());
  assert.deepEqual(bridge.grant(s, project.id), {});
  s.preferences({ agentTools: true });
  const env = bridge.grant(s, project.id);
  async function call(action, args = {}, extra = {}) {
    const response = await fetch(env.ARKELAB_ENDPOINT + "/action", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.ARKELAB_TOKEN, ...extra },
      body: JSON.stringify({ action, args }),
    });
    return { status: response.status, data: await response.json() };
  }
  assert.deepEqual((await call("tasks.list")).data.result, []);
  assert.equal(
    (await call("file.read", { projectId: other.id, path: "../b/README.md" }))
      .status,
    400,
  );
  assert.equal((await call("project.info")).data.result.id, project.id);
  assert.equal(
    (await call("task.create", { title: "Scoped task" })).data.result.projectId,
    project.id,
  );
  assert.equal(
    (await call("project.info", {}, { Origin: "https://untrusted.example" }))
      .status,
    403,
  );
  const child = spawn(
    process.execPath,
    [path.resolve("electron/cli.cjs"), "mcp"],
    { env: { ...process.env, ...env, ARKELAB_ENDPOINT_FILE: "" }, stdio: ["pipe", "pipe", "pipe"] },
  );
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (c) => (output += c));
  child.stdin.end(
    [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18" },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "tasks_list", arguments: {} },
      },
    ]
      .map((v) => JSON.stringify(v))
      .join("\n") + "\n",
  );
  const exit = await new Promise((resolve) => child.once("close", resolve));
  assert.equal(exit, 0);
  const messages = output.trim().split("\n").map(JSON.parse);
  assert.equal(messages.length, 3);
  assert.ok(messages[1].result.tools.length >= 23);
  assert.ok(messages[1].result.tools.some(tool => tool.name === 'company_sessions'));
  assert.ok(messages[1].result.tools.some(tool => tool.name === 'company_catalog'));
  assert.ok(messages[1].result.tools.some(tool => tool.name === 'company_record'));
  assert.ok(messages[1].result.tools.some(tool => tool.name === 'company_brief'));
  assert.ok(messages[1].result.tools.some(tool => tool.name === 'company_suggest'));
  assert.ok(!output.includes("PRIVATE_OTHER_TASK"));
  assert.ok(output.includes("Scoped task"));
  assert.ok(
    !messages[1].result.tools.some((name) => String(name).startsWith("jira")),
    "agent must not receive jira write tools",
  );
  const created = (await call("task.create", {
    title: "Move me",
    priority: "high",
    labels: ["bridge"],
    description: "from mcp",
    issueType: "bug",
    status: "ready",
  })).data.result;
  assert.equal(created.priority, "high");
  assert.deepEqual(created.labels, ["bridge"]);
  assert.equal(created.issueType, "bug");
  assert.equal(created.status, "ready");
  s.data.runs.push({
    id: "run-1",
    projectId: project.id,
    taskId: created.id,
    name: "check",
    status: "passed",
    finishedAt: "2026-01-02T00:00:00.000Z",
  });
  s.save();
  const got = (await call("task.get", { id: created.id })).data.result;
  assert.equal(got.id, created.id);
  assert.ok(Array.isArray(got.runs));
  assert.equal(got.runs.length, 1);
  assert.deepEqual(got.runs[0], {
    id: "run-1",
    status: "passed",
    finishedAt: "2026-01-02T00:00:00.000Z",
  });
  const moved = (
    await call("task.move", { id: created.id, status: "in_progress" })
  ).data.result;
  assert.equal(moved.status, "in_progress");
  assert.match(
    (await call("task.move", { id: created.id, status: "todo" })).data.error,
    /Invalid column transition/,
  );
  const updated = (
    await call("task.update", {
      id: created.id,
      changes: { assignee: "agent", priority: "medium", storyPoints: 3 },
    })
  ).data.result;
  assert.equal(updated.assignee, "agent");
  assert.equal(updated.priority, "medium");
  assert.equal(updated.storyPoints, 3);
  const commented = (
    await call("task.comment", { id: created.id, text: "bridge note" })
  ).data.result;
  assert.equal(commented.comment.text, "bridge note");
  assert.equal(commented.task.comments.length, 1);
  const listed = (await call("tasks.list", { status: "in_progress" })).data
    .result;
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, created.id);
  assert.equal(
    (await call("task.get", { id: s.data.tasks.find((t) => t.projectId === other.id).id })).status,
    400,
  );
  assert.equal(
    (await call("task.move", {
      id: s.data.tasks.find((t) => t.projectId === other.id).id,
      status: "done",
    })).status,
    400,
  );
  const jiraTask = s.data.tasks.find((t) => t.id === created.id);
  jiraTask.source = "jira";
  jiraTask.remoteStatus = "In Progress";
  jiraTask.remoteId = "int-1:WEB-9";
  s.save();
  const remote = (await call("task.get", { id: created.id })).data.result;
  assert.equal(remote.remoteStatus, "In Progress");
  assert.equal(remote.source, "jira");
  assert.match(
    (await call("task.move", { id: created.id, status: "done" })).data.error,
    /Jira/,
  );
  assert.equal(
    (await call("task.update", {
      id: created.id,
      changes: { assignee: "note-only" },
    })).data.result.assignee,
    "note-only",
  );
  assert.equal(
    s.data.tasks.find((t) => t.id === created.id).status,
    "in_progress",
  );
  assert.equal((await call("recipe.plan", { script: "check" })).status, 400);
  s.preferences({ agentToolPermissions: ["recipes", "packages"] });
  assert.equal(
    (await call("recipe.plan", { script: "check" })).status,
    400,
    "old token never gains newly enabled permissions",
  );
  const extended = bridge.grant(s, project.id);
  const privileged = async (action, args = {}) => {
    const response = await fetch(extended.ARKELAB_ENDPOINT + "/action", {
      method: "POST",
      headers: { Authorization: "Bearer " + extended.ARKELAB_TOKEN },
      body: JSON.stringify({ action, args }),
    });
    return { status: response.status, data: await response.json() };
  };
  fs.writeFileSync(
    path.join(a, "package.json"),
    JSON.stringify({
      scripts: { check: "node -e \"console.log('BRIDGE_RECIPE_OK')\"" },
    }),
  );
  const plan = (await privileged("recipe.plan", { script: "check" })).data
    .result;
  assert.ok(plan.command.includes("BRIDGE_RECIPE_OK"));
  assert.equal(
    (await privileged("recipe.run", { planId: plan.id })).data.result.status,
    "passed",
  );
  assert.equal(
    (await privileged("recipe.run", { planId: plan.id })).status,
    400,
    "consumed plans cannot rerun commands",
  );
  const foreignPlan = s.filesPlan(
    other.id,
    [{ path: "new.md", after: "denied" }],
    { kind: "file-package" },
  );
  assert.equal(
    (
      await privileged("package.apply", {
        id: foreignPlan.id,
        hash: foreignPlan.hash,
      })
    ).status,
    400,
  );
  fs.writeFileSync(path.join(a, "migration.json"), '{"old":1}');
  const migration = JSON.stringify({format:"arkelab-migration",schema:1,id:"bridge.rename",version:"1.0.0",files:[{path:"migration.json",adapter:"json",operations:[{op:"rename",path:"/old",to:"/new",expected:1}]}]});
  assert.equal((await call("migration.plan", {manifest:migration})).status,400);
  const migrationPlan=(await privileged("migration.plan",{manifest:migration})).data.result;
  assert.equal((await privileged("package.apply",{id:migrationPlan.id,hash:migrationPlan.hash})).data.result.applied,true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(a,"migration.json"))),{new:1});
  s.preferences({ agentToolPermissions: [] });
  assert.equal(
    (await privileged("packages.list")).status,
    400,
    "revocation applies to existing tokens",
  );
  s.preferences({ agentTools: false });
  assert.equal((await call("project.info")).status, 403);
});

test("task gate blocks writes until the board is scanned and a task is claimed", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bridge-gate-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = new Services(path.join(root, "private", "state.json"));
  const dir = path.join(root, "a");
  fs.mkdirSync(dir);
  const project = s.addProject(dir);
  const bridge = await new Bridge().start();
  t.after(() => bridge.close());
  bridge.taskGate = true;
  bridge.identityName = () => "burak";
  bridge.safeStorage = { isEncryptionAvailable: () => true, encryptString: (v) => Buffer.from(v), decryptString: (v) => v.toString() };
  s.preferences({ agentTools: true });
  const env = bridge.grant(s, project.id);
  const call = async (action, args = {}) => {
    const r = await fetch(env.ARKELAB_ENDPOINT + "/action", { method: "POST", headers: { Authorization: "Bearer " + env.ARKELAB_TOKEN }, body: JSON.stringify({ action, args }) });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await call("task.gate")).data.result.open, false);
  const blocked = await call("file.write", { path: "a.txt", content: "x" });
  assert.equal(blocked.status, 400);
  assert.match(blocked.data.error, /Task gate/);
  const created = await call("task.create", { title: "Gate test task" });
  assert.equal(created.status, 200);
  assert.equal((await call("task.gate")).data.result.open, false);
  await call("task.check", { title: "Gate test" });
  assert.match((await call("task.gate")).data.result.reason, /Claim a task/);
  assert.equal((await call("task.claim", { id: created.data.result.id })).data.result.claimed, true);
  assert.equal((await call("task.gate")).data.result.open, true);
});

test("task.start scans, creates, claims and opens the gate in one call, and stops on a similar open task", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bridge-start-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = new Services(path.join(root, "private", "state.json"));
  const dir = path.join(root, "a");
  fs.mkdirSync(dir);
  const project = s.addProject(dir);
  const bridge = await new Bridge().start();
  t.after(() => bridge.close());
  bridge.taskGate = true;
  bridge.identityName = () => "burak";
  bridge.safeStorage = { isEncryptionAvailable: () => true, encryptString: (v) => Buffer.from(v), decryptString: (v) => v.toString() };
  s.preferences({ agentTools: true });
  const env = bridge.grant(s, project.id);
  const call = async (action, args = {}) => {
    const r = await fetch(env.ARKELAB_ENDPOINT + "/action", { method: "POST", headers: { Authorization: "Bearer " + env.ARKELAB_TOKEN }, body: JSON.stringify({ action, args }) });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await call("task.gate")).data.result.open, false);
  const started = (await call("task.start", { title: "Single-call start task" })).data.result;
  assert.equal(started.started, true);
  // A local board only allows todo → triage/ready first; task.start reports that instead of bypassing the workflow.
  assert.equal(started.status, "todo");
  assert.match(started.transition.message, /Invalid column transition/);
  assert.equal(started.assignee, "burak");
  assert.equal((await call("task.gate")).data.result.open, true);
  const again = (await call("task.start", { title: "Single-call start task" })).data.result;
  assert.equal(again.started, false);
  assert.ok(again.matches.length >= 1, "a similar open task stops the start instead of duplicating it");
});
test("a terminal that outlives an app restart keeps its endpoint and token, and the CLI follows the pointer file when the port changes", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bridge-restart-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = path.join(root, "state"),
    dir = path.join(root, "a");
  fs.mkdirSync(dir);
  const s = new Services(path.join(root, "private", "state.json"));
  const project = s.addProject(dir);
  s.preferences({ agentTools: true });
  const open = async () => new Bridge(undefined, () => true, state).start();
  const ask = async (endpoint, token) =>
    fetch(endpoint + "/action", { method: "POST", headers: { Authorization: "Bearer " + token }, body: JSON.stringify({ action: "project.info", args: {} }) });
  const first = await open(),
    env = first.grant(s, project.id);
  assert.equal(env.ARKELAB_ENDPOINT_FILE, path.join(state, "bridge-endpoint.json"));
  first.keep("terminal-1", env.ARKELAB_TOKEN, project.id);
  assert.equal((await ask(first.endpoint, env.ARKELAB_TOKEN)).status, 200);
  await first.close();
  // App restart: same port is reused, but the token is unknown until the surviving terminal is re-bound.
  const second = await open();
  t.after(() => second.close());
  assert.equal(second.endpoint, first.endpoint);
  assert.equal((await ask(second.endpoint, env.ARKELAB_TOKEN)).status, 403);
  assert.equal(second.adopt("unknown-terminal", s, project.id), null);
  assert.equal(second.adopt("terminal-1", s, "other-project"), null);
  assert.equal(second.adopt("terminal-1", s, project.id), env.ARKELAB_TOKEN);
  assert.equal((await ask(second.endpoint, env.ARKELAB_TOKEN)).status, 200);
  // Tools switched off: a remembered token is not accepted again.
  s.preferences({ agentTools: false });
  assert.equal(second.adopt("terminal-1", s, project.id), null);
  s.preferences({ agentTools: true });
  await second.close();
  // The old port is taken by someone else: the bridge moves, the terminal's frozen address is dead, the pointer file is not.
  const { createServer } = await import("node:net");
  const blocker = createServer();
  await new Promise((resolve) => blocker.listen(Number(new URL(first.endpoint).port), "127.0.0.1", resolve));
  const third = await open();
  t.after(() => third.close());
  await new Promise((resolve) => blocker.close(resolve));
  assert.notEqual(third.endpoint, first.endpoint);
  assert.equal(third.adopt("terminal-1", s, project.id), env.ARKELAB_TOKEN);
  const cli = path.resolve("electron/cli.cjs");
  const run = (extra) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [cli, "project.info"], { env: { ...process.env, ARKELAB_ENDPOINT: first.endpoint, ARKELAB_TOKEN: env.ARKELAB_TOKEN, ...extra }, windowsHide: true });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("exit", (code) => resolve({ code, out }));
    });
  assert.notEqual((await run({ ARKELAB_ENDPOINT_FILE: "" })).code, 0, "stale address alone cannot reach the bridge");
  const followed = await run({ ARKELAB_ENDPOINT_FILE: env.ARKELAB_ENDPOINT_FILE });
  assert.equal(followed.code, 0, followed.out);
  assert.match(followed.out, new RegExp(project.id));
  // A closed terminal forgets its token for good.
  third.revoke(env.ARKELAB_TOKEN);
  await third.close();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(state, "bridge-state.json"), "utf8")).sessions, {});
});
test("after a restart the terminal token returns once the person signs in, and each refusal says why", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bridge-signin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = path.join(root, "state"),
    dir = path.join(root, "a");
  fs.mkdirSync(dir);
  const s = new Services(path.join(root, "private", "state.json"));
  const project = s.addProject(dir);
  s.preferences({ agentTools: true });
  let signedIn = true;
  const open = async () => new Bridge(undefined, () => signedIn, state).start();
  const ask = async (endpoint, token) => {
    const response = await fetch(endpoint + "/action", { method: "POST", headers: { Authorization: "Bearer " + token }, body: JSON.stringify({ action: "project.info", args: {} }) });
    return { status: response.status, error: (await response.json()).error };
  };
  const first = await open(),
    env = first.grant(s, project.id);
  first.keep("terminal-1", env.ARKELAB_TOKEN, project.id);
  await first.close();
  // Restart: nobody has signed in yet, so the first adopt is refused.
  signedIn = false;
  const second = await open();
  t.after(() => second.close());
  const terminals = new Map([["terminal-1", { owner: s, session: { projectId: project.id } }]]);
  assert.equal(second.adopt("terminal-1", s, project.id), null);
  assert.equal(second.readopt(terminals, s), 0);
  assert.match((await ask(second.endpoint, env.ARKELAB_TOKEN)).error, /not recognized/);
  // Signing in re-binds the surviving terminal without opening a new one.
  signedIn = true;
  s.preferences({ agentToolPermissions: ["team"] });
  assert.equal(second.readopt(terminals, s), 1);
  assert.equal(terminals.get("terminal-1").toolToken, env.ARKELAB_TOKEN);
  assert.deepEqual(second.tokens.get(env.ARKELAB_TOKEN).permissions, []);
  assert.equal((await ask(second.endpoint, env.ARKELAB_TOKEN)).status, 200);
  assert.equal(second.readopt(terminals, s), 1, "a second call keeps the same token");
  // Distinct reasons for the other refusals.
  signedIn = false;
  assert.match((await ask(second.endpoint, env.ARKELAB_TOKEN)).error, /Not signed in/);
  signedIn = true;
  s.preferences({ agentTools: false });
  assert.match((await ask(second.endpoint, env.ARKELAB_TOKEN)).error, /turned off in ArkeLab settings/);
  s.preferences({ agentTools: true });
  // An idle token expires after 24 hours; a token in use slides forward.
  const entry = second.tokens.get(env.ARKELAB_TOKEN);
  entry.createdAt = Date.now() - 23 * 3600000;
  assert.equal((await ask(second.endpoint, env.ARKELAB_TOKEN)).status, 200);
  assert.ok(Date.now() - entry.createdAt < 60000, "use renews the window");
  entry.createdAt = Date.now() - 25 * 3600000;
  assert.match((await ask(second.endpoint, env.ARKELAB_TOKEN)).error, /expired/);
});

test("a terminal keeps its original project path and only its original profile can restore its grant", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bridge-project-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // mkdirSync's return value is not a reliable path on every platform; use the paths directly.
  const original = path.join(root, "original");
  const replacement = path.join(root, "replacement");
  fs.mkdirSync(original, { recursive: true });
  fs.mkdirSync(replacement, { recursive: true });
  const s = new Services(path.join(root, "private", "state.json"));
  const project = s.addProject(original);
  s.preferences({ agentTools: true, agentToolPermissions: ["git-read"] });
  const bridge = await new Bridge(undefined, undefined, path.join(root, "bridge")).start();
  t.after(() => bridge.close());
  const env = bridge.grant(s, project.id);
  bridge.keep("terminal", env.ARKELAB_TOKEN, project.id);
  assert.equal(bridge.readopt(new Map([["terminal", { owner: {}, session: { projectId: project.id } }]]), s), 0);
  s.relinkProject(project.id, replacement);
  assert.equal(bridge.adopt("terminal", s, project.id), null);
  const response = await fetch(bridge.endpoint + "/action", {
    method: "POST", headers: { Authorization: "Bearer " + env.ARKELAB_TOKEN }, body: JSON.stringify({ action: "tools.list" }),
  });
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /The project location changed/);
});
test("a packaged app keeps the agent CLI outside app.asar, and the bridge reads its tools from that copy", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bridge-packaged-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // electron-builder copies cli.cjs to Resources/arke-tools; the bridge must use the path it was given, not a
  // cli.cjs beside itself (absent inside app.asar). This copy lists only two tools, so the source is visible.
  const real = createRequire(import.meta.url)("../electron/cli.cjs").tools;
  const kept = real.filter((tool) => ["project_info", "tools_list"].includes(tool.name));
  const cli = path.join(root, "arke-tools", "cli.cjs");
  fs.mkdirSync(path.dirname(cli));
  fs.writeFileSync(cli, "module.exports = { tools: " + JSON.stringify(kept) + " };");
  const s = new Services(path.join(root, "private", "state.json"));
  const dir = path.join(root, "a");
  fs.mkdirSync(dir);
  const project = s.addProject(dir);
  const bridge = await new Bridge(cli).start();
  t.after(() => bridge.close());
  s.preferences({ agentTools: true });
  const env = bridge.grant(s, project.id);
  const r = await fetch(env.ARKELAB_ENDPOINT + "/action", { method: "POST", headers: { Authorization: "Bearer " + env.ARKELAB_TOKEN }, body: JSON.stringify({ action: "tools.list" }) });
  const body = await r.json();
  assert.equal(r.status, 200, JSON.stringify(body));
  assert.equal(JSON.stringify(body.result).includes("tasks_list"), false, "tools come from the given CLI, not electron/cli.cjs");
  assert.match(JSON.stringify(body.result), /project_info/);
});

test("task gate opens for a verified repository admin and stays closed for everyone else", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bridge-admin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = new Services(path.join(root, "private", "state.json"));
  const dir = path.join(root, "a");
  fs.mkdirSync(dir);
  const project = s.addProject(dir);
  const bridge = await new Bridge().start();
  t.after(() => bridge.close());
  bridge.taskGate = true;
  bridge.identityName = () => "burak";
  let admin = false, refreshed = 0;
  bridge.branches = { identity: { isAdmin: () => admin, refreshRepositoryAccess: async () => { refreshed++; } } };
  s.preferences({ agentTools: true });
  const env = bridge.grant(s, project.id);
  const call = async (action, args = {}) => {
    const r = await fetch(env.ARKELAB_ENDPOINT + "/action", { method: "POST", headers: { Authorization: "Bearer " + env.ARKELAB_TOKEN }, body: JSON.stringify({ action, args }) });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await call("task.gate")).data.result.open, false);
  admin = true;
  const open = (await call("task.gate")).data.result;
  assert.equal(open.open, true);
  assert.equal(open.admin, true);
  assert.equal((await call("file.write", { path: "a.txt", content: "x" })).status, 200);
  assert.ok(refreshed >= 2, "the gate refreshes GitHub permissions before deciding");
  admin = false;
  assert.equal((await call("task.gate")).data.result.open, false, "revoked admin is gated again");
});

test("an unknown token is reported as a detached session, a logged-out profile is not", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-bridge-detached-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = new Services(path.join(root, "private", "state.json"));
  const dir = path.join(root, "a");
  fs.mkdirSync(dir);
  const project = s.addProject(dir);
  const bridge = await new Bridge().start();
  t.after(() => bridge.close());
  s.preferences({ agentTools: true });
  const env = bridge.grant(s, project.id);
  const post = async (token) => {
    const r = await fetch(env.ARKELAB_ENDPOINT + "/action", { method: "POST", headers: { Authorization: "Bearer " + token }, body: JSON.stringify({ action: "task.gate", args: {} }) });
    return { status: r.status, data: await r.json() };
  };
  const unknown = await post("f".repeat(64));
  assert.equal(unknown.status, 403);
  assert.equal(unknown.data.code, "session-detached");
  bridge.authorize = () => false;
  const loggedOut = await post(env.ARKELAB_TOKEN);
  assert.equal(loggedOut.status, 403);
  assert.equal(loggedOut.data.code, undefined);
});
