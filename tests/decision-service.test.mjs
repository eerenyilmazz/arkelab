import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { DecisionService } = require("../electron/application/decision-service.cjs");
const { HistoryService } = require("../electron/application/history-service.cjs");
const { memoryStore } = require("../electron/application/store.cjs");

const NOW = "2026-01-02T03:04:05.000Z";
function setup() {
  const store = memoryStore({ projects: [{ id: "p1" }], tasks: [{ id: "t1", projectId: "p1", title: "Task" }, { id: "t2", projectId: "p2", title: "Other" }], decisions: [], runs: [], usage: [{}] });
  const written = [];
  const service = new DecisionService({
    store,
    projects: { get: (id) => { if (id !== "p1") throw Error("Project not found"); return {}; } },
    files: { read: (_, file) => ({ path: file, hash: "h1" }), write: (projectId, file, content, hash) => written.push({ projectId, file, content, hash }) },
    newId: () => "id1",
    now: () => NOW,
  });
  return { store, written, service };
}

test("a decision writes a Markdown file and a record", () => {
  const { store, written, service } = setup();
  service.save("p1", { title: " Use Postgres ", content: "Because.", sourcePath: "docs/a.md", verified: true });
  const record = store.state().decisions[0];
  assert.deepEqual(record, { id: "id1", projectId: "p1", title: "Use Postgres", file: "arkelab-decision-id1.md", source: { type: "file", path: "docs/a.md", hash: "h1" }, verification: "user-verified", createdAt: NOW, version: 1 });
  assert.equal(written[0].file, "arkelab-decision-id1.md");
  assert.equal(written[0].hash, null);
  assert.ok(written[0].content.startsWith("# Use Postgres\n\nDurum: Verified by the user\nTarih: " + NOW));
  assert.ok(written[0].content.endsWith("Because.\n"));
});

test("a task source must belong to the project", () => {
  const { store, service } = setup();
  service.save("p1", { title: "T", content: "C", taskId: "t1" });
  assert.deepEqual(store.state().decisions[0].source, { type: "task", id: "t1", title: "Task" });
  assert.throws(() => service.save("p1", { title: "T", content: "C", taskId: "t2" }), /does not belong/);
});

test("invalid input, a verified decision without a source or an unknown project writes nothing", () => {
  const { store, written, service } = setup();
  assert.throws(() => service.save("p1", { title: " ", content: "C" }), /title and content/);
  assert.throws(() => service.save("p1", { title: "x".repeat(151), content: "C" }), /title and content/);
  assert.throws(() => service.save("p1", { title: "T", content: "C", verified: true }), /Choose a source/);
  assert.throws(() => service.save("nope", { title: "T", content: "C" }), /Project not found/);
  assert.equal(written.length, 0);
  assert.equal(store.saves, 0);
});

test("history can clear usage or runs, but not while a run is active", () => {
  const store = memoryStore({ usage: [{}], runs: [{ status: "done" }] });
  const history = new HistoryService({ store });
  assert.throws(() => history.clear("decisions"), /Only usage or run history/);
  history.clear("usage");
  assert.deepEqual(store.state().usage, []);
  store.state().runs.push({ status: "running" });
  assert.throws(() => history.clear("runs"), /Stop the running recipes/);
});
