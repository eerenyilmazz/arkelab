import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { UsageService } = require("../electron/application/usage-service.cjs");
const { memoryStore } = require("../electron/application/store.cjs");

const NOW = "2026-01-02T03:04:05.000Z";
const setup = () => {
  const store = memoryStore({ usage: [] });
  const projects = { get: (id) => { if (id !== "p1") throw Error("Project not found"); return {}; } };
  return { store, usage: new UsageService({ store, projects, now: () => NOW }) };
};
const event = (extra = {}) => ({ source: "s", eventId: "e1", quality: "measured", projectId: "p1", provider: "claude", ...extra });

test("an event is recorded once per source and event id", () => {
  const { store, usage } = setup();
  usage.add(event({ input: 10, output: 5, model: "m", cachedInput: 2 }));
  usage.add(event({ input: 99 }));
  assert.equal(store.state().usage.length, 1);
  assert.deepEqual(store.state().usage[0], { source: "s", eventId: "e1", quality: "measured", projectId: "p1", sessionId: null, provider: "claude", at: NOW, input: 10, output: 5, model: "m", cachedInput: 2 });
});

test("unknown quality never stores token counts", () => {
  const { store, usage } = setup();
  usage.add(event({ quality: "unknown", input: 10, output: 3 }));
  assert.equal(store.state().usage[0].input, null);
  assert.equal(store.state().usage[0].output, null);
});

test("invalid quality, counts, model or project are refused", () => {
  const { store, usage } = setup();
  assert.throws(() => usage.add(event({ quality: "guess" })), /measurement quality/);
  assert.throws(() => usage.add(event({ input: -1 })), /token count/);
  assert.throws(() => usage.add(event({ model: " " })), /model name/);
  assert.throws(() => usage.add(event({ cachedInput: 1.5 })), /usage detail/);
  assert.throws(() => usage.add(event({ projectId: "nope" })), /Project not found/);
  assert.equal(store.state().usage.length, 0);
});
