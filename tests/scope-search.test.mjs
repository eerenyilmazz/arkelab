import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs");
test("scope filtering happens before index access and never exposes another project or private state", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-scope-")),
    s = new Services(path.join(root, "private", "state.json"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-scope-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const name of ["a", "b"]) {
    fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(
      path.join(root, name, "README.md"),
      "shared needle " + name,
    );
    s.addProject(path.join(root, name));
  }
  s.save();
  const allowed = s.data.projects[0],
    denied = s.data.projects[1];
  const original = s.contextIndex;
  s.contextIndex = function (id, force) {
    assert.notEqual(
      id,
      denied.id,
      "denied project is never indexed for this search",
    );
    return original.call(this, id, force);
  };
  const result = s.scopeSearch({ type: "project", id: allowed.id }, "needle");
  assert.deepEqual(result.searchedProjects, [allowed.id]);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].projectId, allowed.id);
  assert.throws(() =>
    s.scopeSearch({ type: "studio", id: "missing" }, "needle"),
  );
  assert.throws(() => s.scopeSearch({ type: "project", id: "missing" }, "needle"));
  s.projectPresentation(allowed.id, {
    phase: "Testing",
    nextStep: "Review",
    blockers: "",
    color: "#d6a584",
    columns: {
      todo: "Todo",
      triage: "Triage",
      ready: "Ready",
      in_progress: "Doing",
      in_review: "Review",
      in_test: "Test",
      blocked: "Blocked",
      done: "Done",
      cancelled: "Cancelled",
    },
  });
  assert.equal(
    new Services(s.file).data.projects[0].presentation.phase,
    "Testing",
  );
  assert.equal(s.data.tasks.length, 0);
});
