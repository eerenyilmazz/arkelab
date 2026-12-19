import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { ProjectPresentationService } = require("../electron/application/project-presentation-service.cjs");
const { memoryStore } = require("../electron/application/store.cjs");
const { columns } = require("../electron/task-board.cjs");

const NOW = "2026-01-02T03:04:05.000Z";
const names = () => Object.fromEntries(columns.map((k, i) => [k, " Column " + i + " "]));
const valid = () => ({ phase: " Build ", nextStep: " Ship ", blockers: "", color: "#A1b2C3", columns: names() });
function setup() {
  const store = memoryStore({ projects: [{ id: "p1" }] });
  const projects = { get: (id) => { const p = store.state().projects.find((x) => x.id === id); if (!p) throw Error("Project not found"); return p; } };
  return { store, service: new ProjectPresentationService({ store, projects, columns, now: () => NOW }) };
}

test("a valid presentation is trimmed, stamped and saved on the project", () => {
  const { store, service } = setup();
  service.save("p1", valid());
  const saved = store.state().projects[0].presentation;
  assert.equal(saved.phase, "Build");
  assert.equal(saved.nextStep, "Ship");
  assert.equal(saved.columns[columns[0]], "Column 0");
  assert.equal(saved.updatedAt, NOW);
  assert.equal(saved.source, "user-declared");
  assert.equal(store.saves, 1);
});

test("invalid text, color or column names are refused without saving", () => {
  const { store, service } = setup();
  const cases = [
    { ...valid(), phase: "x".repeat(81) },
    { ...valid(), nextStep: 5 },
    { ...valid(), color: "red" },
    { ...valid(), columns: { ...names(), [columns[0]]: "  " } },
    { ...valid(), columns: { ...names(), [columns[1]]: " Column 0" } },
    { ...valid(), columns: { ...names(), [columns[2]]: "y".repeat(41) } },
  ];
  for (const values of cases) assert.throws(() => service.save("p1", values));
  assert.equal(store.saves, 0);
});

test("an unknown project is refused", () => {
  assert.throws(() => setup().service.save("missing", valid()), /Project not found/);
});
