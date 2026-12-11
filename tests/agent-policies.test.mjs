import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs"),
  { Agents } = require("../electron/agents.cjs");
class Rpc extends EventEmitter {
  constructor() {
    super();
    this.turns = 0;
    this.quotaReads = 0;
  }
  async initialize() {
    return {};
  }
  async call(method) {
    if (method === "thread/start") return { thread: { id: "thread" } };
    if (method === "turn/start") {
      const id = "turn-" + ++this.turns;
      this.emit("message", {
        method: "turn/started",
        params: { threadId: "thread", turn: { id } },
      });
      return { turn: { id } };
    }
    if (method === "account/rateLimits/read") {
      this.quotaReads++;
      return this.deferred
        ? this.deferred
        : { rateLimits: { primary: { usedPercent: 20 }, secondary: null } };
    }
    return {};
  }
  write() {}
  async close() {
    this.emit("closed", 0);
  }
}
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-policy-")),
    folder = path.join(root, "project");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "README.md"), "stable");
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(folder),
    rpc = new Rpc(),
    a = new Agents(s, () => rpc);
  await a.connect(p.id);
  const id = s.data.agentSessions[0].id;
  t.after(async () => {
    await a.shutdown();
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-policy-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const emit = (method, extra) =>
    rpc.emit("message", {
      method,
      params: { threadId: "thread", turnId: "turn-1", ...extra },
    });
  const failQuota = async () => {
    emit("thread/tokenUsage/updated", {
      tokenUsage: { total: { inputTokens: 100, outputTokens: 20 } },
    });
    emit("turn/completed", {
      turn: {
        id: "turn-1",
        status: "failed",
        error: { message: "Limit", codexErrorInfo: "usageLimitExceeded" },
      },
    });
    await a.client(id).policyPreparation;
  };
  return { root, folder, s, p, rpc, a, id, emit, failQuota };
}
const settings = {
  autoResume: true,
  prepareHandoff: false,
  maxAttempts: 2,
  tokenThreshold: 10000,
};
test("disabled quota policy creates no polling or hidden model turn", async (t) => {
  const { a, id, rpc, s, failQuota } = await fixture(t);
  await a.send(id, "Manual start");
  await failQuota();
  await a.policyTick();
  assert.equal(rpc.turns, 1);
  assert.equal(rpc.quotaReads, 0);
  assert.equal(s.data.agentSessions[0].status, "limit-waiting");
});
test("enabled policy verifies files and reported quota, resumes once and retains an attempt ledger", async (t) => {
  const { a, id, rpc, s, failQuota } = await fixture(t);
  await a.policySave(id, settings);
  await a.send(id, "Manual start");
  await failQuota();
  s.data.agentSessions[0].limitWait.dueAt = 0;
  await a.policyTick();
  await a.policyTick();
  assert.equal(rpc.turns, 2);
  assert.equal(rpc.quotaReads, 1);
  assert.equal(s.data.agentSessions[0].policy.usedAttempts, 1);
  assert.equal(s.data.agentSessions[0].turns.at(-1).kind, "automatic-resume");
});
test("changed files block automatic continuation", async (t) => {
  const { a, id, rpc, s, folder, failQuota } = await fixture(t);
  await a.policySave(id, settings);
  await a.send(id, "Manual start");
  await failQuota();
  fs.writeFileSync(path.join(folder, "README.md"), "changed");
  s.data.agentSessions[0].limitWait.dueAt = 0;
  await a.policyTick();
  assert.equal(rpc.turns, 1);
  assert.equal(s.data.agentSessions[0].limitWait.state, "blocked");
});
test("unresolved human approval at quota failure blocks continuation even after approval expiry", async (t) => {
  const { a, id, rpc, s, failQuota } = await fixture(t);
  await a.policySave(id, settings);
  await a.send(id, "Manual start");
  rpc.emit("message", {
    id: 20,
    method: "item/commandExecution/requestApproval",
    params: {
      threadId: "thread",
      turnId: "turn-1",
      itemId: "item",
      command: "npm test",
    },
  });
  await failQuota();
  await a.policyTick();
  assert.equal(s.data.agentSessions[0].limitWait.state, "blocked");
  assert.equal(rpc.turns, 1);
  assert.equal(rpc.quotaReads, 0);
});
test("unknown usage and exhausted attempt budget never probe or start a model turn", async (t) => {
  const { a, id, rpc, s, failQuota } = await fixture(t);
  await a.policySave(id, settings);
  await a.send(id, "Manual start");
  await failQuota();
  const r = s.data.agentSessions[0];
  r.usage = null;
  r.limitWait.dueAt = 0;
  await a.policyTick();
  assert.equal(r.limitWait.state, "blocked");
  r.usage = { input: 100, output: 20 };
  await a.policySave(id, settings);
  r.policy.usedAttempts = 2;
  r.limitWait.dueAt = 0;
  await a.policyTick();
  assert.equal(r.limitWait.state, "blocked");
  assert.equal(rpc.turns, 1);
  assert.equal(rpc.quotaReads, 0);
});
test("cancelling policy during a quota read cannot start a later model turn", async (t) => {
  const { a, id, rpc, s, failQuota } = await fixture(t);
  await a.policySave(id, settings);
  await a.send(id, "Manual start");
  await failQuota();
  let resolve;
  rpc.deferred = new Promise((r) => {
    resolve = r;
  });
  s.data.agentSessions[0].limitWait.dueAt = 0;
  const tick = a.policyTick();
  for (let i = 0; i < 100 && !rpc.quotaReads; i++)
    await new Promise((r) => setTimeout(r, 10));
  assert.equal(rpc.quotaReads, 1);
  await a.policySave(id, { ...settings, autoResume: false });
  resolve({ rateLimits: { primary: { usedPercent: 0 } } });
  await tick;
  assert.equal(rpc.turns, 1);
  assert.equal(s.data.agentSessions[0].limitWait.state, "cancelled");
});
test("cancellation during the final asynchronous source verification cannot dispatch a model turn", async (t) => {
  const { a, id, rpc, s, failQuota } = await fixture(t);
  await a.policySave(id, settings);
  await a.send(id, "Manual start");
  await failQuota();
  const original = a.policySnapshot.bind(a);
  let calls = 0,
    release;
  a.policySnapshot = async (c) =>
    ++calls === 2 ? new Promise((resolve) => (release = resolve)) : original(c);
  const r = s.data.agentSessions[0];
  r.limitWait.dueAt = 0;
  const tick = a.policyTick();
  for (let i = 0; i < 100 && !release; i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(release);
  await a.policySave(id, { ...settings, autoResume: false });
  release(r.limitWait.signature);
  await tick;
  assert.equal(rpc.turns, 1);
});
test("handoff captures task/evidence and cannot hide a concurrent source change from automatic resume", async (t) => {
  const { a, id, rpc, s, p, folder, failQuota } = await fixture(t);
  s.addTask(p.id, "Handoff goal");
  const task = s.data.tasks[0],
    r = s.data.agentSessions[0];
  r.taskId = task.id;
  task.acceptance = "Review required";
  s.git = async () => {
    fs.writeFileSync(
      path.join(folder, "README.md"),
      "changed while preparing handoff",
    );
    return "## branch\n M README.md";
  };
  await a.policySave(id, { ...settings, prepareHandoff: true });
  await a.send(id, "Manual start");
  await failQuota();
  await a.client(id).handoffPreparation;
  assert.ok(r.handoffFile);
  const text = s.fileRead(p.id, r.handoffFile).content;
  assert.match(text, /Review required/);
  assert.match(text, /Decisions and evidence/);
  assert.match(text, /Verification order for the new agent/);
  assert.equal(r.limitWait.state, "blocked");
  await a.policyTick();
  assert.equal(rpc.turns, 1);
});
