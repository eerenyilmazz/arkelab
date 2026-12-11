import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, s: new Services(path.join(root, "private", "state.json")) };
}
test("import does not alter project instructions; stable IDs and persistent tasks", (t) => {
  const { root, s } = fixture(t);
  const p = path.join(root, "project");
  fs.mkdirSync(p);
  fs.writeFileSync(path.join(p, "AGENTS.md"), "preserve");
  const a = s.addProject(p);
  assert.equal(s.addProject(p).id, a.id);
  s.addTask(a.id, "Real task");
  s.moveTask(s.data.tasks[0].id, "triage");
  s.moveTask(s.data.tasks[0].id, "ready");
  s.moveTask(s.data.tasks[0].id, "in_progress");
  s.moveTask(s.data.tasks[0].id, "in_review");
  assert.equal(new Services(s.file).data.tasks[0].status, "in_review");
  assert.deepEqual(fs.readdirSync(p), ["AGENTS.md"]);
  assert.equal(fs.readFileSync(path.join(p, "AGENTS.md"), "utf8"), "preserve");
  assert.throws(() => s.moveTask(s.data.tasks[0].id, "fake"));
  assert.throws(() => s.moveTask(s.data.tasks[0].id, "todo"), /Invalid column transition/);
});
test("template prevents traversal and overwrites; plan writes nothing", (t) => {
  const { root, s } = fixture(t);
  for (const name of ["../escape", "x/y", "x;whoami", "X", "a".repeat(51)])
    assert.throws(() => s.templatePlan(name));
  const before = fs.readdirSync(root);
  assert.equal(s.templatePlan("hello").model, false);
  assert.deepEqual(fs.readdirSync(root), before);
  const p = s.createTemplate(root, "hello");
  assert.ok(fs.existsSync(path.join(p.path, "index.html")));
  fs.writeFileSync(path.join(p.path, "index.html"), "personal");
  assert.throws(() => s.createTemplate(root, "hello"));
  assert.equal(
    fs.readFileSync(path.join(p.path, "index.html"), "utf8"),
    "personal",
  );
});
test("unregistered project cannot run git and invalid tasks are rejected", async (t) => {
  const { s } = fixture(t);
  await assert.rejects(s.git("unknown", "status"));
  assert.throws(() => s.addTask("unknown", "task"));
});
test("task fields validate priority labels assignee and jira move stays locked", (t) => {
  const { root, s } = fixture(t);
  const folder = path.join(root, "board");
  fs.mkdirSync(folder);
  const project = s.addProject(folder);
  s.addTask(project.id, "With fields", {
    priority: "high",
    labels: ["api", "urgent"],
    description: "Ship hybrid board",
    assignee: "burak",
    issueType: "story",
    status: "ready",
  });
  const created = s.data.tasks[0];
  assert.equal(created.priority, "high");
  assert.deepEqual(created.labels, ["api", "urgent"]);
  assert.equal(created.assignee, "burak");
  assert.equal(created.description, "Ship hybrid board");
  assert.equal(created.issueType, "story");
  assert.equal(created.status, "ready");
  assert.ok(created.updatedAt);
  assert.equal(created.updatedAt, created.createdAt);
  s.updateTask(created.id, {
    priority: "critical",
    labels: ["done-soon"],
    assignee: null,
    roles: { developer: "dev-a", tester: "qa-b", pm: "pm-c" },
    storyPoints: 5,
  });
  assert.equal(s.data.tasks[0].priority, "critical");
  assert.deepEqual(s.data.tasks[0].labels, ["done-soon"]);
  assert.equal(s.data.tasks[0].assignee, null);
  assert.equal(s.data.tasks[0].roles.developer, "dev-a");
  assert.equal(s.data.tasks[0].storyPoints, 5);
  assert.throws(() =>
    s.addTask(project.id, "bad", { priority: "urgent" }),
  );
  assert.throws(() =>
    s.updateTask(created.id, { labels: ["x".repeat(41)] }),
  );
  assert.throws(() =>
    s.updateTask(created.id, { labels: Array(21).fill("a") }),
  );
  s.addTaskComment(created.id, "first note", "burak");
  assert.equal(s.data.tasks[0].comments.length, 1);
  assert.equal(s.data.tasks[0].comments[0].text, "first note");
  s.data.tasks[0].source = "jira";
  s.save();
  assert.throws(() => s.moveTask(created.id, "done"), /Jira/);
  s.updateTask(created.id, { assignee: "local-note", priority: "low" });
  assert.equal(s.data.tasks[0].assignee, "local-note");
  assert.equal(s.data.tasks[0].priority, "low");
  assert.equal(s.data.tasks[0].status, "ready");
});
test("ensureSelfProject defaults arkelab-source board to local without clobbering mixed", (t) => {
  const { root, s } = fixture(t);
  const source = path.join(root, "source");
  fs.mkdirSync(source);
  const project = s.ensureSelfProject(source);
  assert.equal(project.kind, "arkelab-source");
  assert.equal(project.taskSource, "local");
  project.taskSource = "mixed";
  s.save();
  assert.equal(s.ensureSelfProject(source).taskSource, "mixed");
});
test("legacy statuses migrate and transition whitelist plus done DoD flags", (t) => {
  const { root, s } = fixture(t);
  const folder = path.join(root, "legacy");
  fs.mkdirSync(folder);
  const project = s.addProject(folder);
  s.data.tasks.push({
    id: "legacy-1",
    projectId: project.id,
    title: "Old card",
    status: "planned",
    source: "local",
  });
  s.save();
  const loaded = new Services(s.file);
  assert.equal(loaded.data.tasks[0].status, "todo");
  loaded.moveTask("legacy-1", "triage");
  assert.throws(() => loaded.moveTask("legacy-1", "in_test"), /Invalid column transition/);
  loaded.moveTask("legacy-1", "ready");
  loaded.moveTask("legacy-1", "in_progress");
  loaded.moveTask("legacy-1", "in_test");
  loaded.updateTask("legacy-1", { testsPassed: false });
  assert.throws(() => loaded.moveTask("legacy-1", "done"), /testsPassed/);
  loaded.updateTask("legacy-1", { testsPassed: true, humanReviewed: true });
  loaded.moveTask("legacy-1", "done");
  assert.equal(loaded.data.tasks[0].status, "done");
});
