import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const { TaskWorkflow } = require("../electron/task-workflow.cjs");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-task-flow-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-task-flow-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const services = new Services(path.join(root, "private", "state.json"));
  const project = services.addProject(root);
  const safe = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(value),
    decryptString: (value) => value.toString(),
  };
  return { services, project, safe };
}

test("connected Jira is the task source even when project setting is local; similar work blocks duplicate creation", async (t) => {
  const { services, project, safe } = fixture(t);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  workflow.jira.fetch = async (url) => {
    assert.match(url, /\/rest\/api\/3\/search\/jql\?/);
    return { ok: true, json: async () => ({ issues: [{
      key: "ARKE-17",
      fields: { summary: "Fix Jira sync", updated: "2026-10-23T00:00:00Z", status: { name: "In Progress", statusCategory: { key: "indeterminate" } }, assignee: { accountId: "other", displayName: "Ayaz" } },
    }] }) };
  };
  workflow.jira.save({ projectId: project.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "test" });
  const checked = await workflow.check(project.id, "Fix Jira sync");
  assert.equal(checked.source, "jira");
  assert.deepEqual(checked.matches.map((item) => item.key), ["ARKE-17"]);
  assert.equal(checked.matches[0].assignee, "Ayaz");
  const result = await workflow.create(project.id, "Fix Jira sync");
  assert.equal(result.created, false);
  assert.equal(services.data.tasks.length, 1);
});

test("projects without Jira use local board and reject another person's claim", async (t) => {
  const { services, project, safe } = fixture(t);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  const created = await workflow.create(project.id, "Local test task");
  assert.equal(created.source, "local");
  assert.equal((await workflow.claim(project.id, created.task.id)).claimed, true);
  const another = new TaskWorkflow(services, safe, "Ayaz");
  assert.deepEqual(await another.claim(project.id, created.task.id), {
    claimed: false, id: created.task.id, assignee: "Burak",
  });
});

test("a new project's board does not inherit another project's Jira connection or issues", async (t) => {
  const { services, project, safe } = fixture(t);
  const otherPath = path.join(services.project(project.id).path, "other-project");
  fs.mkdirSync(otherPath);
  const other = services.addProject(otherPath);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  workflow.jira.save({ projectId: project.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "test" });
  const snapshot = await workflow.list(other.id);
  assert.equal(snapshot.source, "local");
  assert.deepEqual(snapshot.tasks, []);
  const created = await workflow.create(other.id, "Independent task");
  assert.equal(created.source, "local");
  assert.equal(created.task.projectId, other.id);
  assert.equal(workflow.connection(other.id), null);
});

test("ARKE-5 can be imported by key when the Jira search returns no cards", async (t) => {
  const { services, project, safe } = fixture(t);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  workflow.jira.fetch = async (url) => ({
    ok: true,
    json: async () => url.includes("/search/jql?")
      ? { issues: [] }
      : { key: "ARKE-5", fields: {
        project: { key: "ARKE" }, summary: "Test maddesi",
        updated: "2026-10-23T00:00:00Z",
        status: { id: "1", name: "To Do", statusCategory: { key: "new" } },
      } },
  });
  workflow.jira.save({ projectId: project.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "test" });
  const connection = services.data.integrations[0];
  assert.equal((await workflow.list(project.id)).tasks.length, 0);
  const checked = await workflow.check(project.id, "ARKE-5");
  assert.deepEqual(checked.matches.map((item) => item.key), ["ARKE-5"]);
  const task = services.data.tasks[0];
  assert.equal(task.title, "ARKE-5 · Test maddesi");
  assert.equal((await workflow.list(project.id)).tasks.length, 1);
});

test("Jira claim refuses another assignee and verifies a new assignment", async (t) => {
  const { services, project, safe } = fixture(t);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  workflow.jira.save({ projectId: project.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "test" });
  const connection = services.data.integrations[0];
  const task = { id: "task-5", projectId: project.id, source: "jira", integrationId: connection.id, remoteId: connection.id + ":ARKE-5", title: "ARKE-5 · Test", status: "planned" };
  services.data.tasks.push(task);
  let assignee = { accountId: "other", displayName: "Ayaz" }, writes = 0;
  workflow.jira.fetch = async (url, options) => {
    if (url.endsWith("/myself")) return { ok: true, json: async () => ({ accountId: "me" }) };
    if (options.method === "PUT") {
      writes++;
      assignee = { accountId: "me", displayName: "Burak" };
      return { ok: true, status: 204 };
    }
    return { ok: true, json: async () => ({ key: "ARKE-5", fields: { project: { key: "ARKE" }, assignee } }) };
  };
  assert.deepEqual(await workflow.claim(project.id, task.id), { claimed: false, key: "ARKE-5", assignee: "Ayaz" });
  assert.equal(writes, 0);
  assignee = null;
  assert.deepEqual(await workflow.claim(project.id, task.id), { claimed: true, key: "ARKE-5", assignee: "Burak" });
  assert.equal(writes, 1);
});

test("Jira card moved by board status picks the matching Jira transition and writes it back", async (t) => {
  const { services, project, safe } = fixture(t);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  workflow.jira.save({ projectId: project.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "test" });
  const connection = services.data.integrations[0];
  services.data.tasks.push({ id: "t1", projectId: project.id, title: "ARKE-9 · x", status: "ready", source: "jira", remoteId: connection.id + ":ARKE-9", integrationId: connection.id, remoteStatus: "To Do" });
  const calls = [];
  workflow.jira.jiraTransitions = async (id, key) => {
    const plan = { id: "plan1", key, transitions: [
      { id: "11", name: "Start", to: "In Progress" }, { id: "12", name: "Finish", to: "Done" } ] };
    connection.transitionPlans = [plan];
    return plan;
  };
  workflow.jira.jiraEnqueue = (id, planId, transitionId) => {
    calls.push(["enqueue", planId, transitionId]);
    connection.outbox = [{ id: "op1", planId, status: "queued" }];
  };
  workflow.jira.jiraExecute = async () => { connection.outbox[0].status = "completed"; };
  workflow.jira.sync = async () => {};
  const result = await workflow.transition(project.id, "t1", { status: "in_progress" }, "agent");
  assert.equal(result.completed, true);
  assert.deepEqual(calls, [["enqueue", "plan1", "11"]]);
  const none = await workflow.transition(project.id, "t1", { status: "in_test" }, "agent");
  assert.equal(none.completed, false);
  assert.equal(none.transitions.length, 2);
});

test("Jira card comment and field updates are written to Jira before local state", async (t) => {
  const { services, project, safe } = fixture(t);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  workflow.jira.save({ projectId: project.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "test" });
  const connection = services.data.integrations[0];
  services.data.tasks.push({ id: "t2", projectId: project.id, title: "ARKE-9 · x", status: "ready", source: "jira", remoteId: connection.id + ":ARKE-9", integrationId: connection.id, priority: "medium", labels: [], comments: [], history: [] });
  const calls = [];
  workflow.jira.request = async (c, endpoint, options = {}) => { calls.push([options.method, endpoint, options.body]); return {}; };
  const commented = await workflow.comment(project.id, "t2", "Test comment", "burak");
  assert.deepEqual(commented.jira.synced, ["comment"]);
  assert.equal(calls[0][0], "POST");
  assert.match(calls[0][1], /ARKE-9\/comment$/);
  assert.equal(services.data.tasks.at(-1).comments.length, 1);
  const updated = await workflow.update(project.id, "t2", { priority: "critical", labels: ["a"] }, "burak");
  assert.deepEqual(updated.jira.synced, ["labels", "priority"]);
  assert.equal(calls[1][0], "PUT");
  assert.equal(calls[1][2].fields.priority.name, "Highest");
  assert.equal(updated.task.priority, "critical");
  workflow.jira.request = async () => { throw Error("Jira rejected"); };
  await assert.rejects(() => workflow.comment(project.id, "t2", "Other", "burak"), /Jira rejected/);
  assert.equal(services.data.tasks.at(-1).comments.length, 1);
});

test("a created Jira card joins the single active sprint; failures leave the card and report why", async (t) => {
  const { services, project, safe } = fixture(t);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  workflow.jira.save({ projectId: project.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "test" });
  const connection = services.data.integrations[0];
  services.data.tasks.push({ id: "t3", projectId: project.id, title: "ARKE-9 · x", source: "jira" });
  const task = services.data.tasks.at(-1);
  const calls = [];
  workflow.jira.request = async (c, endpoint, options = {}) => {
    calls.push([options.method || "GET", endpoint]);
    if (endpoint.includes("/board?")) return { values: [{ id: 7, type: "scrum" }] };
    if (endpoint.includes("/sprint?state=active")) return { values: [{ id: 42, name: "Sprint 3" }] };
    return {};
  };
  const added = await workflow.addToActiveSprint(connection, task, "ARKE-9");
  assert.deepEqual(added, { added: true, id: "42", name: "Sprint 3" });
  assert.deepEqual(calls.at(-1), ["POST", "/rest/agile/1.0/sprint/42/issue"]);
  assert.equal(task.sprintName, "Sprint 3");
  workflow.jira.request = async (c, endpoint) => endpoint.includes("/board?") ? { values: [{ id: 7, type: "scrum" }] } : { values: [] };
  assert.equal((await workflow.addToActiveSprint(connection, task, "ARKE-9")).added, false);
  // Team-managed projects expose their sprint board as type "simple"; a kanban-only project has none.
  workflow.jira.request = async (c, endpoint) => endpoint.includes("/board?") ? { values: [{ id: 9, type: "simple" }] } : { values: [{ id: 43, name: "Sprint 4" }] };
  assert.equal((await workflow.addToActiveSprint(connection, task, "ARKE-9")).id, "43");
  workflow.jira.request = async (c, endpoint) => endpoint.includes("/board?") ? { values: [{ id: 9, type: "kanban" }] } : {};
  assert.match((await workflow.addToActiveSprint(connection, task, "ARKE-9")).reason, /board found in the project \(board types: kanban\)/);
  workflow.jira.request = async () => { throw Error("403"); };
  assert.match((await workflow.addToActiveSprint(connection, task, "ARKE-9")).reason, /403/);
});

test("overview can read the active Jira sprint, including team-managed boards", async (t) => {
  const { services, project, safe } = fixture(t);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  assert.equal(await workflow.activeSprint(project.id), null);
  workflow.jira.save({ projectId: project.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "test" });
  const calls = [];
  workflow.jira.request = async (c, endpoint) => {
    calls.push(endpoint);
    if (endpoint.includes("/board?")) return { values: [{ id: 9, type: "simple" }] };
    return { values: [{ id: 2, name: "SCRUM Sprint 0", startDate: "2026-10-20T09:00:00Z", endDate: "2026-11-03T09:00:00Z", goal: "Release" }] };
  };
  assert.deepEqual(await workflow.activeSprint(project.id), {
    id: "2", projectId: project.id, name: "SCRUM Sprint 0", status: "active",
    goal: "Release", startAt: "2026-10-20T09:00:00Z", endAt: "2026-11-03T09:00:00Z",
  });
  assert.equal(calls.at(-1), "/rest/agile/1.0/board/9/sprint?state=active");
});

test("Jira statuses map to their own board column by name, so In Review never reads as Done and Done is really written", async (t) => {
  const { services, project, safe } = fixture(t);
  const workflow = new TaskWorkflow(services, safe, "Burak");
  workflow.jira.save({ projectId: project.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "test" });
  const connection = services.data.integrations[0];
  const attach = (key, name, category) => {
    const task = { id: "t-" + key, projectId: project.id, title: key, status: "todo" };
    services.data.tasks.push(task);
    workflow.jira.jiraAttach(connection, task, { key, fields: { summary: "x", updated: "v1", status: { name, statusCategory: { key: category } } } });
    return task;
  };
  assert.equal(attach("ARKE-1", "In Review", "done").status, "in_review", "a done-category review status is not Done");
  assert.equal(attach("ARKE-2", "Triage", "indeterminate").status, "triage");
  assert.equal(attach("ARKE-3", "Done", "done").status, "done");
  assert.equal(attach("ARKE-4", "Custom Status", "indeterminate").status, "in_progress", "unknown names still fall back to the category mapping");
  // A card that an older sync left as "done" while Jira still says In Review must not be reported as unchanged.
  const stale = services.data.tasks.find((item) => item.id === "t-ARKE-1");
  stale.status = "done";
  const calls = [];
  workflow.jira.jiraTransitions = async (id, key) => {
    const plan = { id: "plan1", key, transitions: [{ id: "4", name: "Done", to: "Done" }, { id: "51", name: "In Review", to: "In Review" }] };
    connection.transitionPlans = [plan];
    return plan;
  };
  workflow.jira.jiraEnqueue = (id, planId, transitionId) => {
    calls.push(transitionId);
    connection.outbox = [{ id: "op1", planId, status: "queued" }];
  };
  workflow.jira.jiraExecute = async () => { connection.outbox[0].status = "completed"; };
  workflow.jira.sync = async () => {};
  const result = await workflow.transition(project.id, stale.id, { status: "done" }, "agent");
  assert.equal(result.completed, true);
  assert.notEqual(result.unchanged, true);
  assert.deepEqual(calls, ["4"]);
});
