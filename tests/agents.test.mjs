import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs"),
  { Agents } = require("../electron/agents.cjs"),
  { Profiles } = require("../electron/profiles.cjs");
class FakeRpc extends EventEmitter {
  constructor() {
    super();
    this.writes = [];
    this.calls = [];
  }
  async initialize() {
    return { userAgent: "fixture-codex" };
  }
  write(m) {
    this.writes.push(m);
  }
  async call(method, params) {
    this.calls.push({ method, params });
    if (method.startsWith("thread/"))
      return { thread: { id: "thread-1" }, model: "fixture" };
    if (method === "turn/start") {
      this.emit("message", {
        method: "turn/started",
        params: { threadId: "thread-1", turn: { id: "turn-1" } },
      });
      return { turn: { id: "turn-1" } };
    }
    return {};
  }
  async close() {
    this.emit("closed", 0);
  }
}
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-agents-"));
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(root),
    rpc = new FakeRpc(),
    a = new Agents(s, () => rpc);
  t.after(async () => {
    await a.shutdown();
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-agents-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  await a.connect(p.id);
  const id = s.data.agentSessions[0].id;
  return { s, p, rpc, a, id, root };
}
const event = (rpc, method, extra) =>
  rpc.emit("message", {
    method,
    params: { threadId: "thread-1", turnId: "turn-1", ...extra },
  });
const approval = (rpc) =>
  rpc.emit("message", {
    id: 71,
    method: "item/commandExecution/requestApproval",
    params: {
      threadId: "thread-1",
      turnId: "turn-1",
      itemId: "cmd-1",
      command: "git status",
      cwd: "fixture",
      reason: "Check",
    },
  });
test("connection creates no turn; approval is bound to exact live operation and cannot be replayed", async (t) => {
  const { s, p, rpc, a, id } = await fixture(t);
  assert.ok(!rpc.calls.some((c) => c.method === "turn/start"));
  assert.equal(rpc.calls[0].params.sandbox, "read-only");
  s.addTask(p.id, "User task");
  await a.send(id, "Inspect");
  approval(rpc);
  const prompt = s.data.approvals[0];
  assert.equal(prompt.status, "pending");
  assert.equal(s.data.agentSessions[0].status, "waiting-approval");
  await assert.rejects(a.respond(id, prompt.id, "wrong", "accept"));
  await a.respond(id, prompt.id, prompt.hash, "accept");
  assert.deepEqual(rpc.writes.at(-1), {
    id: 71,
    result: { decision: "accept" },
  });
  await assert.rejects(a.respond(id, prompt.id, prompt.hash, "accept"));
  event(rpc, "serverRequest/resolved", { requestId: 71 });
  assert.equal(prompt.status, "resolved");
  event(rpc, "turn/completed", { turn: { id: "turn-1", status: "completed" } });
  assert.equal(s.data.tasks[0].status, "todo");
});
test("interrupt expires approvals immediately and unsupported permission requests never receive grants", async (t) => {
  const { s, rpc, a, id } = await fixture(t);
  await a.send(id, "Inspect");
  approval(rpc);
  const prompt = s.data.approvals[0];
  await a.interrupt(id);
  await assert.rejects(a.respond(id, prompt.id, prompt.hash, "accept"));
  rpc.emit("message", {
    id: 99,
    method: "item/permissions/requestApproval",
    params: { threadId: "thread-1", turnId: "turn-1" },
  });
  assert.ok(rpc.writes.at(-1).error);
  assert.equal(rpc.writes.at(-1).result, undefined);
});
test("cumulative usage updates replace rather than sum, survive reconnect and stay out of shared catalog", async (t) => {
  const { s, rpc, a, id, p, root } = await fixture(t);
  await a.send(id, "Inspect");
  const usage = {
    tokenUsage: {
      total: { inputTokens: 100, outputTokens: 30, cachedInputTokens: 20 },
      last: {},
    },
  };
  event(rpc, "thread/tokenUsage/updated", usage);
  event(rpc, "thread/tokenUsage/updated", usage);
  event(rpc, "thread/tokenUsage/updated", {
    tokenUsage: {
      total: { inputTokens: 120, outputTokens: 50, cachedInputTokens: 30 },
    },
  });
  assert.equal(s.data.usage.length, 1);
  assert.equal(s.data.usage[0].input, 120);
  assert.equal(s.data.usage[0].output, 50);
  await a.close(id);
  await a.connect(p.id, null, id);
  event(rpc, "thread/tokenUsage/updated", usage);
  assert.equal(s.data.usage[0].input, 120);
  assert.equal(s.catalogExport().agentSessions, undefined);
  assert.equal(s.catalogExport().approvals, undefined);
  const profiles = new Profiles(path.join(root, "private"), null);
  assert.deepEqual(profiles.backup().data.agentSessions, []);
});
test("a changed file operation invalidates approval hash and another agent cannot write the same project", async (t) => {
  const { s, rpc, a, id, p } = await fixture(t);
  await a.send(id, "Inspect");
  event(rpc, "item/started", {
    item: { id: "cmd-1", type: "commandExecution", command: "first" },
  });
  approval(rpc);
  const prompt = s.data.approvals[0];
  event(rpc, "item/started", {
    item: { id: "cmd-1", type: "commandExecution", command: "changed" },
  });
  await assert.rejects(
    a.respond(id, prompt.id, prompt.hash, "accept"),
    /changed/,
  );
  await assert.rejects(a.connect(p.id), /already/);
  const childFolder = path.join(s.project(p.id).path, "nested-source");
  fs.mkdirSync(childFolder);
  const nested = s.addProject(childFolder);
  await assert.rejects(a.connect(nested.id), /nested/);
  s._agents = a;
  assert.throws(() => s.relinkProject(p.id, childFolder), /Stop/);
});
test("attachments are explicit, project scoped, stale checked and single use; image input uses native localImage", async (t) => {
  const { s, p, rpc, a, id, root } = await fixture(t);
  const file = path.join(root, "note.md");
  fs.writeFileSync(file, "ATTACHMENT_CONTENT");
  const picked = a.attachmentPick(id, [file]);
  assert.equal(rpc.calls.filter((c) => c.method === "turn/start").length, 0);
  fs.writeFileSync(file, "changed");
  await assert.rejects(a.send(id, "Read", "manual", [picked[0].id]), /changed/);
  assert.throws(() => a.attachmentPick(id, [s.file]), /personal/);
  const selected = a.attachmentPick(id, [file]);
  await a.send(id, "Read", "manual", [selected[0].id]);
  assert.ok(
    rpc.calls
      .find((c) => c.method === "turn/start")
      .params.input[1].text.includes("changed"),
  );
  event(rpc, "turn/completed", { turn: { id: "turn-1", status: "completed" } });
  await assert.rejects(
    a.send(id, "Read again", "manual", [selected[0].id]),
    /stale/,
  );
  const image = path.join(root, "sample.png");
  fs.writeFileSync(image, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const imagePick = a.attachmentPick(id, [image]);
  await a.send(id, "Inspect image", "manual", [imagePick[0].id]);
  assert.equal(
    rpc.calls.filter((c) => c.method === "turn/start").at(-1).params.input[1]
      .type,
    "localImage",
  );
  assert.equal(s.fileOptional(p.id, "missing.md").content, null);
});
