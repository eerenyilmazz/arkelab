import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-handoff-"));
  const folder = path.join(root, "project");
  fs.mkdirSync(folder);
  const s = new Services(path.join(root, "private", "state.json"));
  const p = s.addProject(folder);
  s.addTask(p.id, "Write the handoff");
  const task = s.data.tasks.at(-1);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { s, p, task, folder };
}

test("a handoff writes a new Markdown file for the task", async (t) => {
  const { s, p, task, folder } = fixture(t);
  const result = await s.handoff(p.id, task.id);
  const files = fs.readdirSync(folder).filter((f) => f.startsWith("arkelab-handoff-" + task.id + "-") && f.endsWith(".md"));
  assert.equal(files.length, 1);
  assert.match(files[0], new RegExp("^arkelab-handoff-" + task.id + "-[0-9a-f]{8}\\.md$"));
  assert.ok(fs.readFileSync(path.join(folder, files[0]), "utf8").length > 0);
  assert.ok(result);
});

test("a running agent terminal in the project blocks the handoff, a shell does not", async (t) => {
  const { s, p, task, folder } = fixture(t);
  s.data.sessions.push({ id: "shell", projectId: p.id, provider: "shell", status: "running" });
  await s.handoff(p.id, task.id);
  s.data.sessions.push({ id: "agent", projectId: p.id, provider: "claude", status: "running" });
  await assert.rejects(s.handoff(p.id, task.id), /Stop the agent terminals/);
  assert.equal(fs.readdirSync(folder).filter((f) => f.startsWith("arkelab-handoff-")).length, 1);
});

test("a connected programmatic agent blocks the handoff", async (t) => {
  const { s, p, task } = fixture(t);
  s.data.agentSessions.push({ id: "a1", projectId: p.id, status: "connected" });
  await assert.rejects(s.handoff(p.id, task.id), /Close the programmatic agent connection/);
  s.data.agentSessions[0].status = "disconnected";
  await s.handoff(p.id, task.id);
});

test("an agent starting while the content is prepared blocks the write", async (t) => {
  const { s, p, task, folder } = fixture(t);
  s._agents = { starting: new Set([p.id]), clients: new Map() };
  await assert.rejects(s.handoff(p.id, task.id), /An agent started during the handoff/);
  s._agents = { starting: new Set(), clients: new Map([["c", { record: { projectId: p.id } }]]) };
  await assert.rejects(s.handoff(p.id, task.id), /An agent started during the handoff/);
  s._agents = { starting: new Set(), clients: new Map() };
  s._agentPending = () => [{ provider: "codex", projectId: p.id }];
  await assert.rejects(s.handoff(p.id, task.id), /An agent started during the handoff/);
  assert.equal(fs.readdirSync(folder).filter((f) => f.startsWith("arkelab-handoff-")).length, 0);
});

test("a task from another project is refused", async (t) => {
  const { s, p } = fixture(t);
  const other = fixture(t);
  await assert.rejects(s.handoff(p.id, other.task.id));
});
