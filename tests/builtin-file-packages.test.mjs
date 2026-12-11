import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs"),
  examples = require("../electron/builtin-file-packages.cjs"),
  run = promisify(execFile);
test("models-free Node starter generates a working HTTP contract and is safe to repeat", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-example-")),
    folder = path.join(root, "api");
  fs.mkdirSync(folder);
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-example-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(folder);
  s.bundleSave(examples["arke.node-http"]);
  await assert.rejects(
    s.bundlePlan(p.id, "arke.node-http", "1.0.0", {
      name: "../escape",
      message: "safe",
    }),
    /characters/,
  );
  const plan = await s.bundlePlan(p.id, "arke.node-http", "1.0.0", {
    name: "my-api",
    message: 'Hello "Zürich"',
  });
  assert.equal(fs.existsSync(path.join(folder, "server.cjs")), false);
  s.filesApply(plan.id, plan.hash);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = await run(
    process.execPath,
    ["--test", "--test-reporter=tap", "contract.test.cjs"],
    { cwd: folder, windowsHide: true, timeout: 15000, env },
  );
  assert.match(result.stdout, /pass 1/);
  const repeat = await s.bundlePlan(p.id, "arke.node-http", "1.0.0", {
    name: "my-api",
    message: 'Hello "Zürich"',
  });
  assert.ok(repeat.files.every((f) => f.before === f.after));
  assert.equal(s.data.usage.length, 0);
  assert.equal(s.data.agentSessions.length, 0);
});
