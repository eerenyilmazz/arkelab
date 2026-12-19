import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { HandoffRecordService } = require("../electron/application/handoff-record-service.cjs");
const { memoryStore } = require("../electron/application/store.cjs");

const NOW = "2026-01-02T03:04:05.000Z";
function setup(overrides = {}) {
  const store = memoryStore({
    decisions: [{ projectId: "p1", title: "Dec", file: "d.md", verification: "unverified", source: null }, { projectId: "p2", title: "Other", file: "o.md" }],
    runs: [{ id: "r1", taskId: "t1", name: "test", status: "done", finishedAt: "2026-01-01" }],
    integrations: [{ id: "j1", type: "jira", site: "https://jira.example.test" }],
  });
  const p = { id: "p1", name: "Project", pins: { pkg: { version: "1.0.0", hash: "abc" } }, presentation: { nextStep: "Ship", blockers: "None" } };
  const task = { id: "t1", title: "Task", status: "todo", description: "Desc", integrationId: "j1", remoteId: "jira:ABC-1" };
  const service = new HandoffRecordService({
    store,
    projects: { get: () => p },
    tasks: { forProject: () => task },
    gitStatus: async () => "clean",
    sourceIndex: async () => ({ indexedAt: "I", indexedCount: 2, truncated: false, entries: { "a.md": { hash: "h" } } }),
    fileHash: () => "fh",
    now: () => NOW,
    ...overrides,
  });
  return service;
}

test("the record lists the task, project facts and evidence in a fixed order", async () => {
  const text = await setup().content("p1", "t1", { threadId: "th", turnId: "tu" });
  const lines = text.split("\n");
  assert.equal(lines[0], "# Model-free handoff record");
  assert.equal(lines[1], "Date: " + NOW);
  assert.ok(lines.includes("Project: Project (p1)"));
  assert.ok(lines.includes("Previous native thread / turn: th / tu"));
  assert.ok(lines.includes("Next step: Ship"));
  assert.ok(lines.includes("clean"));
  assert.ok(lines.some((l) => l.startsWith("I · 2 files · index within the allowed scope · hash ")));
  assert.ok(lines.includes("r1 · test · done · 2026-01-01"));
  assert.ok(lines.includes("Dec · d.md · unverified · document hash: fh · saved source: null"));
  assert.ok(!text.includes("Other"));
  assert.ok(lines.includes("pkg@1.0.0 · abc"));
  assert.ok(lines.includes("https://jira.example.test/browse/ABC-1"));
  const order = ["## Purpose and acceptance", "## Done / remaining work", "## Branch / worktree and current changes", "## Source freshness", "## Tests, checks and failed attempts", "## Decisions and evidence references", "## Pinned knowledge packages", "## Resource links"];
  assert.deepEqual(order.map((h) => lines.indexOf(h)), [...order.map((h) => lines.indexOf(h))].sort((a, b) => a - b));
});

test("unavailable Git, index or decision files are reported, not guessed", async () => {
  const text = await setup({
    gitStatus: async () => { throw Error("no git"); },
    sourceIndex: async () => { throw Error("busy"); },
    fileHash: () => { throw Error("missing"); },
  }).content("p1", "t1");
  assert.ok(text.includes("Could not verify the Git status"));
  assert.ok(text.includes("Could not verify the source index"));
  assert.ok(text.includes("document hash: not verified"));
  assert.ok(text.includes("Previous native thread: not guaranteed by the record"));
});
