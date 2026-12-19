import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { assertLayoutUpdate, mergeLayout } = require("../electron/domain/workspace-layout.cjs");
const { LayoutService } = require("../electron/application/layout-service.cjs");
const { memoryStore } = require("../electron/application/store.cjs");
const { Services } = require("../electron/services.cjs");

const terminalLayout = { version: 1, projects: { p1: { panels: { a: {} }, grid: {} } } };

test("only the default key and known, in-range values are accepted", () => {
  assert.throws(() => assertLayoutUpdate("other", { dock: "right" }), /Invalid layout key/);
  for (const values of [null, { unknown: 1 }, { dock: "left" }, { width: 199 }, { width: 381 }, { width: 250.5 }, { splitRatio: 29 }, { splitRatio: 71 }, { splitDirection: "diagonal" }, { inspector: "yes" }, { terminalSplit: 1 }])
    assert.throws(() => assertLayoutUpdate("default", values), /Invalid workspace layout/, JSON.stringify(values));
  assertLayoutUpdate("default", { dock: "bottom", width: 200, splitRatio: 70, splitDirection: "vertical", inspector: true, terminalSplit: false });
});

test("terminal layouts are validated for shape, size and forbidden keys", () => {
  assertLayoutUpdate("default", { terminalLayout });
  const bad = [
    { version: 2, projects: {} },
    { version: 1, projects: { p1: { panels: {} } } },
    { version: 1, projects: Object.fromEntries(Array.from({ length: 201 }, (_, i) => ["p" + i, { panels: {}, grid: {} }])) },
    { version: 1, projects: { p1: { panels: Object.fromEntries(Array.from({ length: 33 }, (_, i) => ["x" + i, {}])), grid: {} } } },
    JSON.parse('{"version":1,"projects":{"__proto__":{"panels":{},"grid":{}}}}'),
  ];
  for (const value of bad) assert.throws(() => assertLayoutUpdate("default", { terminalLayout: value }), /Invalid workspace layout/);
});

test("a terminal layout replaces the legacy split fields", () => {
  assert.deepEqual(mergeLayout({ dock: "right", splitRatio: 50, splitDirection: "vertical", terminalSplit: true }, { terminalLayout }), { dock: "right", terminalLayout });
  assert.deepEqual(mergeLayout(undefined, { width: 300 }), { width: 300 });
});

test("the service merges into the stored layout and saves once", () => {
  const store = memoryStore({ preferences: {} });
  const service = new LayoutService({ store });
  service.save("default", { dock: "right" });
  service.save("default", { width: 300 });
  assert.deepEqual(store.state().preferences.layouts.default, { dock: "right", width: 300 });
  assert.equal(store.saves, 2);
  assert.throws(() => service.save("default", { dock: "left" }));
  assert.equal(store.saves, 2);
});

test("Services.layoutSave keeps persisting through the facade", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-layout-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "state.json");
  const s = new Services(file);
  s.layoutSave("default", { dock: "bottom" });
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).preferences.layouts.default.dock, "bottom");
});
