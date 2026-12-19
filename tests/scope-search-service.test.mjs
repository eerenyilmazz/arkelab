import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { ScopeSearchService } = require("../electron/application/scope-search-service.cjs");

const projectList = (n) => Array.from({ length: n }, (_, i) => ({ id: "p" + i, name: "Project " + i }));
function service(list, search) {
  return new ScopeSearchService({ projects: { get: (id) => { const p = list.find((x) => x.id === id); if (!p) throw Error("Project not found"); return p; }, all: () => list }, search });
}

test("input and scope are validated", () => {
  const s = service(projectList(1), () => ({ results: [] }));
  assert.throws(() => s.run({ type: "global", id: "x" }, " a "), /2–300/);
  assert.throws(() => s.run({ type: "global", id: "x" }, "a".repeat(301)), /2–300/);
  assert.throws(() => s.run({ type: "folder", id: "x" }, "query"), /explicit scope/);
  assert.throws(() => s.run({ type: "project", id: "missing" }, "query"), /Project not found/);
});

test("a project scope searches only that project and labels results", () => {
  const seen = [];
  const s = service(projectList(3), (id) => { seen.push(id); return { results: [{ path: "a.md" }] }; });
  const out = s.run({ type: "project", id: "p1" }, "query");
  assert.deepEqual(seen, ["p1"]);
  assert.deepEqual(out.results, [{ path: "a.md", projectId: "p1", projectName: "Project 1" }]);
  assert.ok(!out.truncated);
});

test("global search is capped at 20 projects and 160 results, and errors are collected", () => {
  const s = service(projectList(22), (id) => { if (id === "p3") throw Error("index busy"); return { results: Array.from({ length: 10 }, (_, i) => ({ line: i })) }; });
  const out = s.run({ type: "global", id: "all" }, "query");
  assert.equal(out.searchedProjects.length, 20);
  assert.equal(out.results.length, 160);
  assert.equal(out.truncated, true);
  assert.deepEqual(out.errors, [{ projectId: "p3", message: "index busy" }]);
});

test("a truncated project index marks the whole result truncated", () => {
  const out = service(projectList(1), () => ({ results: [], truncated: true })).run({ type: "global", id: "all" }, "query");
  assert.equal(out.truncated, true);
});
