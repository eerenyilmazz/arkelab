import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Profiles } = require("../electron/profiles.cjs");
const { Services } = require("../electron/services.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-domains-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-domains-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}
test("legacy migration preserves tasks, isolates profiles and restores preferences", (t) => {
  const root = fixture(t),
    folder = path.join(root, "project");
  fs.mkdirSync(folder);
  const legacy = {
    schema: 1,
    studios: [{ id: "arke", name: "ArkeLab" }],
    workspaces: [{ id: "development", studioId: "arke", name: "Development" }],
    projects: [
      {
        id: "existing",
        name: "Existing",
        path: folder,
        workspaceId: "development",
      },
    ],
    tasks: [
      { id: "task", projectId: "existing", title: "Keep", status: "planned" },
    ],
    sessions: [],
  };
  fs.writeFileSync(path.join(root, "state.json"), JSON.stringify(legacy));
  const profiles = new Profiles(root, null);
  assert.equal(profiles.state().tasks[0].id, "task");
  assert.ok(fs.existsSync(path.join(root, "state.json.pre-v2.json")));
  assert.ok(fs.existsSync(path.join(root, "state.json.pre-v3.json")));
  assert.equal(profiles.services.data.schema, 3);
  profiles.services.preferences({ defaultProvider: "codex" });
  const second = profiles.create("Second developer");
  profiles.open(second.id);
  assert.equal(profiles.state().tasks.length, 0);
  assert.equal(profiles.state().projects.length, 0);
  profiles.services.preferences({ defaultProvider: "claude" });
  profiles.open("default");
  assert.equal(profiles.state().preferences.defaultProvider, "codex");
  assert.equal(profiles.state().tasks.length, 1);
  assert.equal(new Profiles(root, null).state().profile.id, "default");
});
test("catalog export excludes personal data, imports require explicit acceptance and preserve pins", (t) => {
  const root = fixture(t),
    a = new Services(path.join(root, "a.json")),
    b = new Services(path.join(root, "b.json"));
  const p = a.addProject(root);
  a.addTask(p.id, "PRIVATE_TASK");
  a.packageSave({
    id: "rules",
    name: "Rules",
    version: "1",
    content: "Shared knowledge",
    source: "test",
  });
  a.packagePin(p.id, "rules");
  const exported = a.catalogExport();
  const serialized = JSON.stringify(exported);
  assert.ok(!serialized.includes(root));
  assert.ok(!serialized.includes("PRIVATE_TASK"));
  assert.equal(exported.projects, undefined);
  const incoming = b.catalogPreview(exported);
  assert.equal(b.data.packages.length, 0);
  b.catalogAccept(incoming.find((p) => p.type === "packages").id);
  assert.equal(b.data.packages[0].content, "Shared knowledge");
  assert.throws(() =>
    b.catalogAccept(incoming.find((p) => p.type === "packages").id),
  );
  const other = {
    ...exported,
    packages: [{ ...exported.packages[0], version: "2", content: "New" }],
  };
  const proposal = a.catalogPreview(other).find((p) => p.type === "packages");
  a.catalogAccept(proposal.id);
  assert.equal(a.data.projects[0].pins.rules.snapshot.version, "1");
  const stale = a.catalogPreview(exported).find((p) => p.type === "packages");
  a.packageSave({
    id: "rules",
    name: "Local",
    version: "3",
    content: "Changed locally",
    source: "test",
  });
  assert.throws(() => a.catalogAccept(stale.id));
});
test("scoped search excludes env and other projects; writes reject traversal and stale versions", (t) => {
  const root = fixture(t),
    s = new Services(path.join(root, "private", "state.json")),
    folder = path.join(root, "source");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "README.md"), "visible needle");
  fs.writeFileSync(path.join(folder, ".env"), "PRIVATE_NEEDLE");
  const p = s.addProject(folder);
  assert.equal(s.contextSearch(p.id, "needle").results.length, 1);
  assert.throws(() => s.fileRead(p.id, "../private/state.json"));
  assert.throws(() => s.fileRead(p.id, ".env"));
  const file = s.fileRead(p.id, "README.md");
  fs.writeFileSync(path.join(folder, "README.md"), "external change");
  assert.throws(() => s.fileWrite(p.id, file.path, "overwrite", file.hash));
  assert.equal(
    fs.readFileSync(path.join(folder, "README.md"), "utf8"),
    "external change",
  );
  assert.throws(() => s.contextSearch("unknown", "needle"));
});
test("usage events deduplicate and unknown remains null; task checks stay independent of completion", (t) => {
  const root = fixture(t),
    s = new Services(path.join(root, "state.json")),
    p = s.addProject(root);
  s.addTask(p.id, "Test");
  const task = s.data.tasks[0];
  s.updateTask(task.id, { agentFinished: true, testsPassed: true });
  assert.equal(task.status, "todo");
  const event = {
    source: "test",
    eventId: "1",
    projectId: p.id,
    provider: "codex",
    quality: "unknown",
    input: 100,
    output: 100,
  };
  s.usageAdd(event);
  s.usageAdd(event);
  assert.equal(s.data.usage.length, 1);
  assert.equal(s.data.usage[0].input, null);
  assert.throws(() =>
    s.usageAdd({ ...event, eventId: "2", quality: "measured", input: -1 }),
  );
});
