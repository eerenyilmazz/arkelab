import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Profiles } = require("../electron/profiles.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-context-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-context-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const profiles = new Profiles(path.join(root, "private"), null),
    folder = path.join(root, "source");
  fs.mkdirSync(folder);
  const p = profiles.services.addProject(folder);
  return { root, folder, profiles, s: profiles.services, p };
}
test("incremental index detects changes/deletions, excludes known secrets and denies junction escapes", (t) => {
  const { root, folder, s, p } = fixture(t);
  fs.writeFileSync(path.join(folder, "README.md"), "needle");
  fs.writeFileSync(path.join(folder, "credentials.json"), "SECRET_NEEDLE");
  fs.writeFileSync(
    path.join(folder, "settings.json"),
    '\n"api_key": "SECRET_LONG_NEEDLE"',
  );
  const first = s.contextIndex(p.id);
  assert.equal(first.indexedCount, 2);
  assert.equal(s.contextSearch(p.id, "SECRET_LONG_NEEDLE").results.length, 0);
  assert.equal(s.contextIndex(p.id).changedCount, 0);
  fs.writeFileSync(path.join(folder, "README.md"), "changed");
  assert.equal(s.contextIndex(p.id).changedCount, 1);
  assert.equal(s.contextSearch(p.id, "needle").results.length, 0);
  fs.unlinkSync(path.join(folder, "README.md"));
  assert.equal(s.contextIndex(p.id).indexedCount, 1);
  const outside = path.join(root, "outside");
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "README.md"), "SIBLING_NEEDLE");
  fs.symlinkSync(
    outside,
    path.join(folder, "linked"),
    process.platform === "win32" ? "junction" : "dir",
  );
  assert.throws(() => s.fileRead(p.id, "linked/README.md"));
  assert.equal(s.contextSearch(p.id, "SIBLING_NEEDLE").results.length, 0);
});
test("personal restore creates separate profile and excludes live sessions, outputs and credentials", (t) => {
  const { profiles, s, p } = fixture(t);
  s.addTask(p.id, "Keep task");
  s.data.runs.push({ id: "run", output: "PRIVATE_OUTPUT", status: "passed" });
  s.data.sessions.push({ id: "session", status: "running" });
  s.data.integrations.push({ id: "credential-reference" });
  const backup = profiles.backup();
  assert.equal(backup.data.sessions.length, 0);
  assert.equal(backup.data.integrations.length, 0);
  assert.equal(backup.data.runs[0].output, undefined);
  const restored = profiles.restore(backup);
  assert.equal(profiles.registry.activeId, "default");
  profiles.open(restored.id);
  assert.equal(profiles.state().tasks[0].title, "Keep task");
  assert.equal(profiles.state().runs.length, 0);
  assert.throws(() => profiles.restore({ format: "unknown" }));
});
test("restore rejects broken identities before creating a profile and requires fresh automation/tool/sharing consent", (t) => {
  const { profiles, s, p } = fixture(t);
  s.addTask(p.id, "Keep task");
  s.preferences({ agentTools: true, agentToolPermissions: ["recipes"] });
  s.workflowCreate("Review", p.id, [{ type: "review" }], { automatic: true });
  s.retentionSave({ enabled: true, days: 30, types: ["logs"] });
  const backup = profiles.backup(),
    before = profiles.registry.profiles.length,
    broken = structuredClone(backup);
  broken.data.tasks[0].projectId = "missing-project";
  assert.throws(() => profiles.restore(broken), /links/);
  assert.equal(profiles.registry.profiles.length, before);
  const unsafe = structuredClone(backup);
  unsafe.data.preferences = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => profiles.restore(unsafe), /special field/);
  const restored = profiles.restore(backup);
  profiles.open(restored.id);
  const data = profiles.services.data;
  assert.equal(data.preferences.agentTools, false);
  assert.deepEqual(data.preferences.agentToolPermissions, []);
  assert.deepEqual(data.preferences.sharedFilePackages, []);
  assert.equal(data.preferences.retention.enabled, false);
  assert.equal(data.workflows[0].automatic, false);
});
