import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { StorageService } = require("../electron/application/storage-service.cjs");
const { memoryStore } = require("../electron/application/store.cjs");
const { retentionOptions } = require("../electron/domain/retention.cjs");

const DAY = 86400000;
const NOW = Date.parse("2026-06-01T00:00:00Z");
const old = new Date(NOW - 40 * DAY).toISOString();
function setup({ files = {}, live = {} } = {}) {
  const store = memoryStore({
    preferences: {},
    storageHistory: [],
    usage: [{ source: "s", eventId: "e", at: old }],
    runs: [{ id: "r-done", status: "done", finishedAt: old }, { id: "r-run", status: "running", startedAt: old }],
    sessions: [{ id: "live", status: "running", startedAt: old }],
  });
  const disk = { ...files };
  const fs = {
    list: (folder) => Object.keys(disk).filter((p) => p.startsWith(folder + "/")).map((p) => ({ relative: p, id: p.split("/")[1].split(".")[0], size: disk[p].length, mtimeMs: NOW - 40 * DAY })),
    read: (p) => Buffer.from(disk[p]),
    remove: (p) => { delete disk[p]; },
    recordId: (p) => p.split("/")[1].split(".")[0],
  };
  let n = 0;
  const service = new StorageService({
    store,
    files: fs,
    live: { agentIds: () => [], serviceIds: () => live.services || [], hasService: (id) => (live.services || []).includes(id), hasAgent: () => false },
    newId: () => "id" + n++,
    clock: { now: () => NOW, iso: () => new Date(NOW).toISOString() },
  });
  return { store, service, disk };
}

test("retention options are validated and deduplicated", () => {
  assert.deepEqual(retentionOptions({ days: 30, types: ["logs", "logs", "runs"] }), { days: 30, types: ["logs", "runs"] });
  for (const bad of [{ days: 0, types: ["logs"] }, { days: 3651, types: ["logs"] }, { days: 30, types: [] }, { days: 30, types: ["photos"] }]) assert.throws(() => retentionOptions(bad), /1–3650 days/);
});

test("a plan lists only old, finished records and files of non-live processes", () => {
  const { service } = setup({ files: { "service-logs/svc1.log": "a", "service-logs/live.log": "b", "agent-logs/a1.log": "c" }, live: { services: ["svc1"] } });
  const plan = service.plan({ days: 30, types: ["usage", "runs", "logs"] });
  assert.deepEqual(plan.records.map((r) => r.key).sort(), ['["s","e"]', "r-done"]);
  assert.deepEqual(plan.files.map((f) => f.path), ["agent-logs/a1.log"]);
});

test("applying deletes the planned items and records history; a changed record aborts", () => {
  const { store, service, disk } = setup({ files: { "agent-logs/a1.log": "c" } });
  let plan = service.plan({ days: 30, types: ["runs", "logs"] });
  service.apply(plan.id, plan.hash);
  assert.equal(disk["agent-logs/a1.log"], undefined);
  assert.deepEqual(store.state().runs.map((r) => r.id), ["r-run"]);
  assert.equal(store.state().storageHistory.at(-1).records, 1);
  assert.throws(() => service.apply(plan.id, plan.hash), /Prepare the cleanup plan again/);
  plan = service.plan({ days: 30, types: ["usage"] });
  store.state().usage[0].at = old + "x";
  assert.throws(() => service.apply(plan.id, plan.hash), /Records changed/);
});

test("automatic retention runs at most once a day", () => {
  const { store, service } = setup();
  assert.equal(service.sweep(), false);
  service.saveRetention({ enabled: true, days: 30, types: ["runs"] });
  assert.equal(service.sweep(), true);
  assert.equal(store.state().preferences.retention.lastRunAt, new Date(NOW).toISOString());
  assert.equal(service.sweep(), false);
});
