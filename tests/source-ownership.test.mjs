import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { overlaps } = require("../electron/source-ownership.cjs");

const root = path.resolve("/tmp/arke-ownership");
const services = (projects) => ({ data: { projects } });
const state = services([
  { id: "app", path: path.join(root, "app") },
  { id: "nested", path: path.join(root, "app", "packages", "ui") },
  { id: "sibling", path: path.join(root, "app-two") },
  { id: "other", path: path.join(root, "other") },
  { id: "broken", path: null },
]);

test("the same project always overlaps itself", () => {
  assert.equal(overlaps(state, "app", "app"), true);
  assert.equal(overlaps(state, "missing", "missing"), true);
});

test("a nested project overlaps its parent in both directions", () => {
  assert.equal(overlaps(state, "app", "nested"), true);
  assert.equal(overlaps(state, "nested", "app"), true);
});

test("a sibling folder with a shared name prefix does not overlap", () => {
  assert.equal(overlaps(state, "app", "sibling"), false);
  assert.equal(overlaps(state, "app", "other"), false);
});

test("an unknown project or a project without a path never overlaps", () => {
  assert.equal(overlaps(state, "app", "missing"), false);
  assert.equal(overlaps(state, "app", "broken"), false);
});

test("relative segments are resolved before comparing", () => {
  const dotted = services([
    { id: "a", path: path.join(root, "app") },
    { id: "b", path: path.join(root, "x", "..", "app", "src") },
  ]);
  assert.equal(overlaps(dotted, "a", "b"), true);
});
