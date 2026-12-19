import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");

test("the project JSON check records passed, failed and not-applicable files as a run", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-check-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, "project");
  fs.mkdirSync(folder);
  const s = new Services(path.join(root, "private", "state.json"));
  const p = s.addProject(folder);
  s.projectCheck(p.id);
  let run = s.data.runs.at(-1);
  assert.equal(run.status, "passed");
  assert.deepEqual(JSON.parse(run.output).map((c) => c.status), ["not-applicable", "not-applicable"]);
  fs.writeFileSync(path.join(folder, "package.json"), "{\"name\":\"x\"}");
  fs.writeFileSync(path.join(folder, "arkelab.project.json"), "{broken");
  s.projectCheck(p.id);
  run = s.data.runs.at(-1);
  assert.equal(run.status, "failed");
  assert.equal(run.type, "control");
  assert.equal(run.model, false);
  assert.deepEqual(JSON.parse(run.output).map((c) => c.status), ["passed", "failed"]);
});
