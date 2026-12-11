import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs"),
  { Profiles } = require("../electron/profiles.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-workflow-")),
    s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(root);
  fs.writeFileSync(path.join(root, "README.md"), "initial");
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-workflow-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, s, p };
}
test("automatic workflow stops at source-bound human review and rejects a stale approval", async (t) => {
  const { s, p, root } = fixture(t);
  s.workflowCreate(
    "Review",
    p.id,
    [{ type: "wait", seconds: 1 }, { type: "review" }],
    { automatic: true },
  );
  const w = s.data.workflows[0];
  await s.workflowTick();
  assert.equal(w.status, "waiting-time");
  await s.workflowTick();
  assert.equal(w.cursor, 0);
  w.waitUntil = Date.now() - 1;
  await s.workflowTick();
  await s.workflowTick();
  assert.equal(w.status, "waiting");
  const token = w.reviewToken;
  await s.workflowTick();
  assert.equal(w.status, "waiting");
  await assert.rejects(s.workflowNext(w.id), /approval/);
  fs.writeFileSync(path.join(root, "README.md"), "changed");
  await assert.rejects(s.workflowNext(w.id, token), /changed/);
  assert.notEqual(w.reviewToken, token);
  await assert.rejects(s.workflowNext(w.id, token), /approval/);
  await s.workflowNext(w.id, w.reviewToken);
  assert.equal(w.status, "completed");
  assert.ok(!s.projectScan(p.id).files.some((f) => f.startsWith("private/")));
  assert.throws(() => s.fileRead(p.id, "private/state.json"), /personal/);
  assert.throws(
    () => s.filesPlan(p.id, [{ path: "private/new.md", after: "bad" }]),
    /personal/,
  );
});
test("cancel targets the workflow run and restart never repeats an uncertain agent dispatch", async (t) => {
  const { s, p, root } = fixture(t);
  s.workflowCreate("Cancel", p.id, [{ type: "recipe", script: "check" }]);
  const w = s.data.workflows[0];
  let release, cancelled;
  s.recipeRun = async (_p, _s, _t, started) => {
    started({ id: "owned" });
    s._children = new Map([["owned", {}]]);
    return new Promise(
      (resolve) =>
        (release = () => resolve({ id: "owned", status: "cancelled" })),
    );
  };
  s.cancelRun = async (id) => {
    cancelled = id;
    release();
  };
  const run = s.workflowNext(w.id);
  await assert.rejects(s.workflowNext(w.id), /being processed/);
  await s.workflowCancel(w.id);
  await run;
  assert.equal(cancelled, "owned");
  assert.equal(w.status, "cancelled");
  assert.equal(w.cursor, 0);
  s.data.agentSessions.push({
    id: "agent",
    projectId: p.id,
    status: "idle",
    turns: [],
  });
  s.workflowCreate(
    "Agent",
    p.id,
    [{ type: "agent", sessionId: "agent", prompt: "inspect" }],
    { automatic: true, allowModel: true },
  );
  const a = s.data.workflows[1];
  a.status = "waiting-agent";
  a.agentDispatchStarted = true;
  s.save();
  const profiles = new Profiles(path.join(root, "private"));
  const restored = profiles.services.data.workflows.find((x) => x.id === a.id);
  assert.equal(restored.status, "failed");
  await profiles.services.workflowTick();
  assert.equal(restored.cursor, 0);
});
test("agent workflow dispatches once, waits for exact completion and preserves independent task checks", async (t) => {
  const { s, p } = fixture(t),
    record = { id: "agent", projectId: p.id, status: "idle", turns: [] };
  s.data.agentSessions.push(record);
  let sends = 0;
  const client = { turnId: null };
  s._agents = {
    clients: new Map([[record.id, client]]),
    client: () => client,
    send: async () => {
      sends++;
      client.turnId = "turn";
      record.turns.push({ id: "turn", status: "running" });
    },
  };
  s.workflowCreate(
    "Agent",
    p.id,
    [
      { type: "agent", sessionId: "agent", prompt: "inspect" },
      { type: "review" },
    ],
    { allowModel: true, automatic: true },
  );
  const w = s.data.workflows[0];
  await s.workflowTick();
  await s.workflowTick();
  assert.equal(sends, 1);
  assert.equal(w.status, "waiting-agent");
  client.turnId = null;
  record.lastCompletedTurnId = "turn";
  record.turns[0].status = "completed";
  await s.workflowTick();
  await s.workflowTick();
  assert.equal(w.status, "waiting");
  assert.equal(sends, 1);
});
