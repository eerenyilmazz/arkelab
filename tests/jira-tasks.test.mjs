import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs"),
  { Integrations } = require("../electron/integrations.cjs");
const safe = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s),
  decryptString: (b) => b.toString(),
};
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-jira-tasks-")),
    s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(root);
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-jira-tasks-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  s.addTask(p.id, "My local goal");
  const task = s.data.tasks[0];
  task.description = "A description";
  task.acceptance = "Keep acceptance";
  const remote = {
    posts: 0,
    searches: 0,
    issue: null,
    hide: false,
    lose: false,
    extraRequired: false,
    lastBody: null,
  };
  const issue = () => ({
    key: "WEB-7",
    fields: {
      project: { key: "WEB" },
      summary: "My local goal",
      updated: "2026-10-19T10:00:00Z",
      status: {
        id: "2",
        name: "Development",
        statusCategory: { key: "indeterminate" },
      },
    },
  });
  const fetcher = async (url, options) => {
    assert.ok(url.startsWith("https://team.atlassian.net/"));
    assert.equal(options.redirect, "error");
    let result;
    if (options.method === "POST") {
      assert.ok(url.endsWith("/rest/api/3/issue"));
      remote.posts++;
      remote.lastBody = JSON.parse(options.body);
      assert.equal(remote.lastBody.fields.project.key, "WEB");
      assert.equal(remote.lastBody.fields.labels, undefined);
      const property = remote.lastBody.properties[0];
      assert.equal(property.key, "arkelab.create-operation");
      remote.issue = { ...issue(), properties: { [property.key]: property.value } };
      if (remote.lose) throw Error("lost response");
      result = { key: "WEB-7" };
    } else if (url.includes("/createmeta/WEB/issuetypes/100"))
      result = {
        fields: [
          { fieldId: "summary", required: true },
          { fieldId: "labels", required: false },
          ...(remote.extraRequired
            ? [
                {
                  fieldId: "customfield_1",
                  name: "Required custom field",
                  required: true,
                },
              ]
            : []),
        ],
        total: 2,
      };
    else if (url.includes("/createmeta/WEB/issuetypes"))
      result = {
        issueTypes: [{ id: "100", name: "Task", subtask: false }],
        total: 1,
      };
    else if (url.includes("/search/jql?")) {
      remote.searches++;
      result = { issues: remote.issue && !remote.hide ? [remote.issue] : [] };
    }
    else if (url.includes("/issue/WEB-7?")) result = remote.issue || issue();
    else if (url.includes("/board/5/configuration"))
      result = { filter: { id: "42" } };
    else throw Error("Unexpected mock request: " + url);
    return {
      ok: true,
      status: options.method === "POST" ? 201 : 200,
      json: async () => result,
    };
  };
  const a = new Integrations(s, safe, fetcher);
  a.save({
    projectId: p.id,
    type: "jira",
    site: "https://team.atlassian.net",
    email: "dev@example.invalid",
    projectKey: "WEB",
    token: "TEST",
  });
  return { s, p, task, a, id: s.data.integrations[0].id, remote, fetcher };
}
test("Jira creation is planned, deduped, preserves task identity and maps source-owned status", async (t) => {
  const { s, task, a, id, remote } = fixture(t);
  a.jiraSettings(id, {
    statusMapping: { new: "todo", indeterminate: "in_review", done: "done" },
  });
  const plan = await a.jiraCreatePlan(id, task.id, "100");
  assert.equal(remote.posts, 0);
  a.jiraCreateEnqueue(id, plan.id);
  a.jiraCreateEnqueue(id, plan.id);
  assert.equal(s.data.integrations[0].outbox.length, 1);
  const o = s.data.integrations[0].outbox[0];
  await a.jiraExecute(id, o.id);
  assert.equal(o.status, "completed");
  assert.equal(remote.posts, 1);
  assert.equal(remote.searches, 0);
  assert.equal(s.data.tasks.length, 1);
  assert.equal(s.data.tasks[0].id, task.id);
  assert.equal(task.source, "jira");
  assert.equal(task.status, "in_review");
  assert.equal(task.acceptance, "Keep acceptance");
  assert.equal(remote.lastBody.fields.description.type, "doc");
  await assert.rejects(a.jiraExecute(id, o.id));
  assert.equal(remote.posts, 1);
});
test("lost creation response never posts again, including missing eventual search results and restart", async (t) => {
  const { s, task, a, id, remote, fetcher } = fixture(t);
  remote.lose = true;
  const plan = await a.jiraCreatePlan(id, task.id, "100");
  a.jiraCreateEnqueue(id, plan.id);
  const o = s.data.integrations[0].outbox[0];
  await a.jiraExecute(id, o.id);
  assert.equal(o.status, "uncertain");
  remote.hide = true;
  await a.jiraExecute(id, o.id);
  assert.equal(remote.posts, 1);
  assert.equal(o.status, "uncertain");
  const loaded = new Services(s.file),
    again = new Integrations(loaded, safe, fetcher);
  loaded.data.integrations[0].outbox[0].nextAttemptAt = null;
  remote.hide = false;
  await again.jiraExecute(id, o.id);
  assert.equal(remote.posts, 1);
  assert.equal(loaded.data.integrations[0].outbox[0].status, "completed");
  assert.equal(loaded.data.tasks[0].id, task.id);
});
test("existing remote match merges imported card references without replacing the chosen local task", async (t) => {
  const { s, p, task, a, id, remote } = fixture(t);
  remote.issue = {
    key: "WEB-7",
    fields: {
      project: { key: "WEB" },
      summary: "Remote",
      updated: "v1",
      status: { id: "1", name: "Todo", statusCategory: { key: "new" } },
    },
  };
  await a.sync(id);
  const other = s.data.tasks.find((t) => t.source === "jira");
  s.data.runs.push({
    id: "run",
    taskId: other.id,
    projectId: p.id,
    status: "passed",
  });
  const plan = await a.jiraLinkPlan(id, task.id, "WEB-7");
  assert.equal(plan.remappedRecords, 1);
  await a.jiraLinkApply(id, plan.id);
  assert.equal(s.data.tasks.length, 1);
  assert.equal(s.data.tasks[0].id, task.id);
  assert.equal(s.data.runs[0].taskId, task.id);
  assert.equal(s.taskForProject(other.id, p.id).id, task.id);
  assert.equal(s.data.taskLinkHistory[0].previousTask.id, other.id);
});
test("a board number like ARKE-1 resolves to the card in the project chain", (t) => {
  const { s, p, task } = fixture(t);
  assert.match(task.key, /^[A-Z]+-\d+$/);
  assert.equal(s.taskForProject(task.key, p.id).id, task.id);
  assert.throws(() => s.taskForProject("ARKE-999", p.id), /does not belong/);
});
test("unsupported required fields and stale local goals prevent create; board filter always keeps project constraint", async (t) => {
  const { s, task, a, id, remote, fetcher } = fixture(t);
  remote.extraRequired = true;
  await assert.rejects(a.jiraCreatePlan(id, task.id, "100"), /required/);
  assert.equal(remote.posts, 0);
  remote.extraRequired = false;
  const plan = await a.jiraCreatePlan(id, task.id, "100");
  task.title = "Changed goal";
  assert.throws(() => a.jiraCreateEnqueue(id, plan.id));
  const scoped = new Integrations(s, safe, async (url, opts) => {
    if (url.includes("/search/jql?")) {
      assert.ok(url.includes("project+%3D+%22WEB%22"));
      assert.ok(url.includes("filter+%3D+42"));
    }
    return fetcher(url, opts);
  });
  scoped.jiraSettings(id, { boardId: 5 });
  await scoped.sync(id);
  assert.equal(s.data.integrations[0].error, null);
});

test("Jira sync preserves board column order, empty columns and status IDs", async t => {
  const { s, p, id, fetcher } = fixture(t);
  const { jiraBoardColumns } = await import("../src/jira-board-columns.mjs");
  const issue = (key, id, name) => ({
    key, fields: { summary: name, updated: "v1", created: "2026-12-01T12:00:00Z", duedate: name === "Shipped" ? "2026-12-10" : null, status: { id, name, statusCategory: { key: "indeterminate" } } },
  });
  let boardReads = 0;
  const scoped = new Integrations(s, safe, async (url, opts) => {
    if (url.includes("/rest/agile/1.0/board?")) {
      boardReads++;
      assert.match(url, /projectKeyOrId=WEB/);
      return Response.json({ isLast: true, values: [{ id: 5 }] });
    }
    if (url.endsWith("/board/5/configuration")) return Response.json({ columnConfig: { columns: [
      { name: "Queue", statuses: [{ id: "1" }] },
      { name: "Building", statuses: [{ id: "2" }, { id: "3" }] },
      { name: "Shipped", statuses: [{ id: "4" }] },
    ] } });
    if (url.includes("/search/jql?")) {
      assert.equal(opts.method, "GET");
      if (new URL(url).searchParams.get("jql").includes("updated >= -10m"))
        return Response.json({ issues: [issue("WEB-2", "4", "Shipped")] });
      return Response.json({ issues: [issue("WEB-2", "2", "Doing"), issue("WEB-3", "3", "Ready"), issue("WEB-9", "9", "Waiting externally")] });
    }
    return fetcher(url, opts);
  });
  await scoped.sync(id);
  const tasks = s.data.tasks.filter(task => task.projectId === p.id && task.source === "jira");
  assert.deepEqual(tasks.map(task => [task.key, task.remoteStatusId]), [["WEB-2", "2"], ["WEB-3", "3"], ["WEB-9", "9"]]);
  delete tasks[1].remoteStatusId;
  const columns = jiraBoardColumns(s.data.integrations, tasks);
  assert.deepEqual(columns.map(column => [column.label, column.tasks.map(task => task.key)]), [
    ["Queue", []], ["Building", ["WEB-2", "WEB-3"]], ["Shipped", []], ["Waiting externally", ["WEB-9"]],
  ]);
  assert.deepEqual(columns[1].ids, ["2", "3"]);
  await scoped.sync(id, { partial: true });
  assert.equal(boardReads, 1, "partial refresh uses the last full board configuration");
  assert.equal(tasks[0].dueAt, "2026-12-10");
  assert.equal(tasks[0].createdAt, "2026-12-01T12:00:00Z");
  assert.equal(tasks[0].remoteStatusId, "4");
  assert.equal(s.data.integrations[0].cache.issues.length, 3);
});

test("Jira live refresh is coalesced across clients", async () => {
  const { syncJiraBoard } = require("../electron/jira-board-actions.cjs");
  const owner = {};
  const connection = { id: "jira" };
  let reads = 0;
  let complete;
  const jira = { sync() { reads++; return new Promise(resolve => { complete = resolve; }); } };
  const first = syncJiraBoard(owner, jira, connection, true);
  assert.equal(syncJiraBoard(owner, jira, connection, true), first);
  complete(connection);
  await first;
  assert.equal(syncJiraBoard(owner, jira, connection, true), connection);
  assert.equal(reads, 1);
});

test("Jira detail edits use configured fields and reject unknown choices", async t => {
  const { s, id } = fixture(t);
  let update;
  const jira = new Integrations(s, safe, async (url, options) => {
    if (url.endsWith("/WEB-7/editmeta")) return Response.json({ fields: {
      priority: { name: "Priority", operations: ["set"], allowedValues: [{ id: "3", name: "Medium" }] },
      customfield_10012: { name: "Start date", operations: ["set"], schema: { type: "date" } },
      customfield_10013: { name: "Unrelated", operations: ["set"], schema: { type: "date" } },
    } });
    if (options.method === "PUT") {
      update = JSON.parse(options.body);
      return new Response(null, { status: 204 });
    }
    assert.equal(new URL(url).searchParams.get("fields"), "project,priority,customfield_10012");
    return Response.json({ fields: { project: { key: "WEB" }, priority: { id: "3" } } });
  });

  const fields = await jira.jiraBoardEdit(id, "WEB-7");
  assert.deepEqual(fields.map(({ id, value }) => [id, value]), [["priority", "3"], ["customfield_10012", ""]]);
  await assert.rejects(jira.jiraBoardEdit(id, "WEB-7", "priority", "123"), /Invalid Jira option/);
  await assert.rejects(jira.jiraBoardEdit(id, "WEB-7", "customfield_10013", "2026-12-09"), /cannot be updated/);
  assert.equal(update, undefined);
  assert.deepEqual(await jira.jiraBoardEdit(id, "WEB-7", "customfield_10012", "2026-12-09"), { saved: true });
  assert.deepEqual(update, { fields: { customfield_10012: "2026-12-09" } });
});

test("a complete Jira cache excludes inaccessible or filtered cards without deleting the local record", async () => {
  const { jiraBoardColumns } = await import("../src/jira-board-columns.mjs");
  const connection = { id: "jira", ui: true, lastSync: new Date().toISOString(),
    cache: { issues: [{ key: "WEB-1", statusId: "2" }], incomplete: false },
    jiraColumns: [{ key: "todo", label: "To do", ids: ["2"] }] };
  const tasks = ["WEB-1", "WEB-2"].map(key => ({
    id: key, key, source: "jira", remoteId: "jira:" + key, remoteStatusId: "2",
  }));
  assert.deepEqual(jiraBoardColumns([connection], tasks)[0].tasks.map(task => task.key), ["WEB-1"]);
  assert.equal(tasks.length, 2);
  connection.cache.incomplete = true;
  assert.equal(jiraBoardColumns([connection], tasks)[0].tasks.length, 2);
});

test("Jira assignee search scopes existing cards and uses dedicated assignment permission", async t => {
  const { s, id } = fixture(t);
  const jira = new Integrations(s, safe, async (url, options) => {
    if (url.includes("user/assignable/search")) {
      assert.equal(new URL(url).searchParams.get("issueKey"), "WEB-7");
      return Response.json([{ accountId: "user-1", displayName: "Jira Tester", active: true }]);
    }
    if (url.endsWith("/WEB-7/assignee")) {
      assert.equal(options.method, "PUT");
      assert.deepEqual(JSON.parse(options.body), { accountId: "user-1" });
      return new Response(null, { status: 204 });
    }
    return Response.json({ key: "WEB-7", fields: { project: { key: "WEB" }, updated: "new",
      status: { id: "2" }, assignee: { accountId: "user-1", displayName: "Jira Tester" } } });
  });
  assert.deepEqual(await jira.jiraBoardAssignees(id, "", false, "WEB-7"), [{ id: "user-1", name: "Jira Tester" }]);
  await assert.rejects(jira.jiraBoardAssignees(id, "", false, "OTHER-7"), /does not belong/);
  assert.deepEqual(await jira.jiraBoardAssign(id, "WEB-7", "user-1"), { saved: true });
});

test("quick create requests an unassigned issue unless the user chooses an assignee", async t => {
  const { s, task, id, fetcher } = fixture(t);
  const jira = new Integrations(s, safe, async (url, options) => {
    if (url.includes("/createmeta/WEB/issuetypes/100?"))
      return Response.json({ fields: [{ fieldId: "assignee" }] });
    return fetcher(url, options);
  });
  const plan = await jira.jiraCreatePlan(id, task.id, "100", { column: "todo" });
  assert.deepEqual(plan.fields.assignee, { accountId: null });
  const assigned = await jira.jiraCreatePlan(id, task.id, "100", { column: "todo", assigneeId: "selected" });
  assert.deepEqual(assigned.fields.assignee, { accountId: "selected" });
});

test("move assignment uses the authenticated Jira account only after a completed transition", async t => {
  const { s, id } = fixture(t);
  const jira = new Integrations(s, safe, async (url, options) => {
    if (url.endsWith("/myself")) return Response.json({ accountId: "acting-user" });
    if (url.endsWith("/WEB-7/assignee")) {
      assert.deepEqual(JSON.parse(options.body), { accountId: "acting-user" });
      return new Response(null, { status: 204 });
    }
    return Response.json({ key: "WEB-7", fields: { project: {key:"WEB"}, updated:"now", status:{id:"2"} } });
  });
  await assert.rejects(jira.jiraAssignMover(id, "WEB-7", "move"), /No completed/);
  s.data.integrations[0].outbox.push({ id:"move", key:"WEB-7", type:"transition", status:"completed" });
  assert.deepEqual(await jira.jiraAssignMover(id, "WEB-7", "move"), { saved:true });
});
