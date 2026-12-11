import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "arke-board-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  fs.mkdirSync(project);
  const s = new Services(path.join(root, "private", "state.json"));
  s.data.projects.push({ id: "p", name: "ArkeLab", path: project });
  return s;
}

test("issues get Jira-like keys, a creator and a change history", (t) => {
  const s = fixture(t);
  s.addTask("p", "Board revize", { issueType: "story" }, "ayaz");
  s.addTask("p", "Second", {}, "ayaz");
  const [first, second] = s.data.tasks;
  assert.equal(first.key, "ARKE-1");
  assert.equal(second.key, "ARKE-2");
  assert.equal(first.createdBy, "ayaz");
  s.updateTask(first.id, { title: "Board revizyonu", priority: "high", roles: { tester: "burak" } }, "ayaz");
  s.moveTask(first.id, "triage", "burak");
  s.addTaskComment(first.id, "Started", "burak");
  const fields = first.history.map((entry) => entry.field);
  assert.deepEqual(fields, ["created", "title", "priority", "roles.tester", "status", "comment"]);
  assert.equal(first.history.find((entry) => entry.field === "status").actor, "burak");
  s.deleteTask(second.id);
  s.addTask("p", "Third", {}, "ayaz");
  assert.equal(s.data.tasks.at(-1).key, "ARKE-3", "deleted numbers are not reused");
});

test("sprints run planned → active → completed and send unfinished work to the backlog or next sprint", (t) => {
  const s = fixture(t);
  s.createSprint("p", { name: "Sprint 1" });
  s.createSprint("p", { name: "Sprint 2" });
  const [one, two] = s.data.sprints;
  s.addTask("p", "Done", { sprintId: one.id, status: "triage" });
  s.addTask("p", "Continue", { sprintId: one.id });
  const [doneTask, openTask] = s.data.tasks;
  assert.equal(openTask.sprintId, one.id);
  assert.equal(openTask.sprintName, "Sprint 1");
  s.startSprint(one.id);
  assert.throws(() => s.startSprint(two.id), /an active sprint/);
  for (const status of ["ready", "in_progress", "in_review", "done"]) s.moveTask(doneTask.id, status);
  s.completeSprint(one.id, two.id, "ayaz");
  assert.equal(one.status, "completed");
  assert.equal(doneTask.sprintId, one.id, "finished work stays in its sprint");
  assert.equal(openTask.sprintId, two.id);
  assert.equal(openTask.sprintName, "Sprint 2");
  s.deleteSprint(two.id);
  assert.equal(openTask.sprintId, null);
  assert.throws(() => s.addTask("p", "x", { sprintId: "missing" }), /Sprint not found/);
});

test("Jira cards keep Jira as the source of truth", (t) => {
  const s = fixture(t);
  s.addTask("p", "Remote", {});
  const task = s.data.tasks[0];
  task.source = "jira";
  assert.throws(() => s.deleteTask(task.id), /Jira/);
  assert.throws(() => s.updateTask(task.id, { title: "x" }), /Jira/);
});

test("cards with a legacy sprint id still save, and history shows sprint names", (t) => {
  const s = fixture(t);
  s.addTask("p", "Old", { sprintId: undefined });
  const task = s.data.tasks[0];
  task.sprintId = "jira-42";
  task.sprintName = "Old Sprint";
  s.updateTask(task.id, { sprintId: "jira-42", priority: "high" }, "ayaz");
  assert.equal(task.priority, "high");
  s.createSprint("p", { name: "New" });
  s.updateTask(task.id, { sprintId: s.data.sprints[0].id }, "ayaz");
  const entry = task.history.find((item) => item.field === "sprintId");
  assert.deepEqual([entry.from, entry.to], ["Old Sprint", "New"]);
});
