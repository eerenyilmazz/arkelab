import test from "node:test";
import assert from "node:assert/strict";
import { layoutGraph, edgePath } from "../src/git-graph.mjs";

// main: m3 (merge) ← m2 ← m1 ; feature: f1 branched from m1, merged into m3.
const commits = [
  { hash: "m3", parents: ["m2", "f1"] },
  { hash: "f1", parents: ["m1"] },
  { hash: "m2", parents: ["m1"] },
  { hash: "m1", parents: [] },
];

test("a merged branch gets its own lane and rejoins the trunk", () => {
  const { rows, edges, width } = layoutGraph(commits);
  const lane = Object.fromEntries(rows.map((row) => [row.commit.hash, row.lane]));
  assert.deepEqual(lane, { m3: 0, f1: 1, m2: 0, m1: 0 });
  assert.equal(width, 2);
  assert.equal(edges.filter((edge) => edge.merge).length, 1);
});

test("freed lanes are reused and missing parents run off the bottom", () => {
  const { rows, edges, width } = layoutGraph([
    { hash: "a", parents: ["b", "x"] },
    { hash: "x", parents: ["b"] },
    { hash: "b", parents: ["old"] },
    { hash: "c", parents: [] },
  ]);
  // Lane 0 still waits for "old"; lane 1 was freed when x joined b, so c reuses it.
  assert.equal(rows.find((row) => row.commit.hash === "c").lane, 1);
  assert.equal(width, 2);
  const tail = edges.find((edge) => edge.from.commit.hash === "b");
  assert.equal(tail.to, null);
  assert.match(edgePath(tail, { rowHeight: 10, laneWidth: 10, total: 4 }), /L 5 40$/);
});
