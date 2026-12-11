import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs");
const old = "2020-01-01T00:00:00Z";
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-storage-")),
    data = path.join(root, "data");
  const s = new Services(path.join(data, "state.json")),
    p = s.addProject(root);
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-storage-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, data, s, p };
}
function log(data, name, content = "old log") {
  const folder = path.join(data, "service-logs");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, name);
  fs.writeFileSync(file, content);
  fs.utimesSync(file, new Date(old), new Date(old));
  return file;
}
test("storage plans are readonly, reject changed data and preserve live records and project files", (t) => {
  const { s, p, data, root } = fixture(t),
    file = log(data, "old.log");
  fs.writeFileSync(path.join(root, "README.md"), "Project source");
  s.data.runs.push(
    { id: "old-run", projectId: p.id, status: "passed", finishedAt: old },
    { id: "live-run", projectId: p.id, status: "running", startedAt: old },
  );
  s.save();
  const plan = s.storagePlan({ days: 30, types: ["logs", "runs"] });
  assert.equal(plan.files.length, 1);
  assert.equal(plan.records.length, 1);
  assert.ok(fs.existsSync(file));
  fs.writeFileSync(file, "changed");
  assert.throws(() => s.storageApply(plan.id, plan.hash), /changed/);
  assert.equal(s.data.runs.length, 2);
  assert.ok(fs.existsSync(file));
  fs.utimesSync(file, new Date(old), new Date(old));
  const fresh = s.storagePlan({ days: 30, types: ["logs", "runs"] });
  s.storageApply(fresh.id, fresh.hash);
  assert.equal(fs.existsSync(file), false);
  assert.equal(s.data.runs.length, 1);
  assert.equal(s.data.runs[0].id, "live-run");
  assert.equal(
    fs.readFileSync(path.join(root, "README.md"), "utf8"),
    "Project source",
  );
});
test("cleanup never follows a junction outside private storage", (t) => {
  const { s, root, data } = fixture(t),
    outside = path.join(root, "outside");
  fs.mkdirSync(outside);
  const target = path.join(outside, "private.log");
  fs.writeFileSync(target, "keep");
  fs.utimesSync(target, new Date(old), new Date(old));
  fs.symlinkSync(
    outside,
    path.join(data, "service-logs"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const plan = s.storagePlan({ days: 30, types: ["logs"] });
  assert.equal(plan.files.length, 0);
  s.storageApply(plan.id, plan.hash);
  assert.equal(fs.readFileSync(target, "utf8"), "keep");
});
test("automatic retention stays off by default and daily dedupe survives restart; interrupted recovery is retained", (t) => {
  const { s, data } = fixture(t);
  log(data, "old.log");
  s.data.fileTransactions.push(
    { id: "applied", status: "applied", createdAt: old, changes: [] },
    { id: "interrupted", status: "interrupted", createdAt: old, changes: [] },
  );
  assert.equal(s.retentionSweep(), false);
  s.retentionSave({ enabled: true, days: 30, types: ["logs", "recovery"] });
  assert.equal(s.retentionSweep(), true);
  assert.equal(s.data.fileTransactions.length, 1);
  assert.equal(s.data.fileTransactions[0].id, "interrupted");
  const reloaded = new Services(s.file);
  assert.equal(reloaded.retentionSweep(), false);
  assert.equal(reloaded.data.storageHistory.length, 1);
  assert.equal(reloaded.catalogExport().storageHistory, undefined);
});
