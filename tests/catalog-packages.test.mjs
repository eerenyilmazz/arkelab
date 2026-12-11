import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-catalog-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-catalog-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    a: new Services(path.join(root, "a", "state.json")),
    b: new Services(path.join(root, "b", "state.json")),
    root,
  };
}
test("shared file packages are opt-in, download only proposes and immutable versions cannot be replaced", (t) => {
  const { a, b } = fixture(t),
    bundle = {
      format: "arkelab-file-package",
      schema: 1,
      kind: "feature",
      id: "example.docs",
      name: "Docs",
      version: "1.0.0",
      files: [{ path: "docs/readme.md", content: "Public docs" }],
    };
  a.bundleSave(bundle);
  assert.equal(a.catalogExport().filePackages, undefined);
  a.preferences({ sharedFilePackages: ["example.docs@1.0.0"] });
  const shared = a.catalogExport();
  assert.equal(shared.schema, 2);
  assert.equal(shared.filePackages.length, 1);
  a.data.usage.push({ private: "PRIVATE_USAGE" });
  a.data.sessions.push({ private: "PRIVATE_LOG" });
  assert.ok(!JSON.stringify(a.catalogExport()).includes("PRIVATE_"));
  b.catalogPreview(shared);
  assert.equal(b.data.filePackages.length, 0);
  const proposal = b.data.incoming.find((p) => p.type === "filePackages");
  b.catalogAccept(proposal.id);
  assert.equal(b.data.filePackages.length, 1);
  assert.equal(
    b.catalogExport().filePackages,
    undefined,
    "received packages are never re-shared by default",
  );
  const changed = structuredClone(shared);
  changed.filePackages[0].files[0].content = "Changed same version";
  b.catalogPreview(changed);
  const bad = b.data.incoming.find((p) => p.type === "filePackages");
  assert.equal(bad.immutableConflict, true);
  assert.throws(() => b.catalogAccept(bad.id), /new version/);
  const hook = structuredClone(shared);
  hook.filePackages[0].hooks = { start: "unsafe" };
  assert.throws(() => b.catalogPreview(hook), /manifest/);
});
test("knowledge merges use accepted base and keep personal overrides out of the shared catalog and old pins intact", async (t) => {
  const { a, b, root } = fixture(t);
  const project = b.addProject(root);
  a.packageSave({
    id: "guide",
    name: "Guide",
    version: "1",
    content: "Heading\n\nBase\n",
    source: "team",
  });
  b.catalogPreview(a.catalogExport());
  b.catalogAccept(b.data.incoming.find((p) => p.type === "packages").id);
  b.packagePin(project.id, "guide");
  b.packageSave({
    id: "guide",
    name: "Guide",
    version: "1",
    content: "Personal heading\n\nBase\n",
    source: "team",
  });
  assert.equal(b.catalogExport().packages[0].content, "Heading\n\nBase");
  a.packageSave({
    id: "guide",
    name: "Guide",
    version: "2",
    content: "Heading\n\nBase\n\nIncoming ending\n",
    source: "team",
  });
  b.catalogPreview(a.catalogExport());
  const proposal = b.data.incoming.find((p) => p.type === "packages");
  assert.equal(proposal.conflict, true);
  const plan = await b.catalogMergePlan(proposal.id);
  assert.equal(plan.conflict, false);
  assert.ok(plan.merged.includes("Personal heading"));
  b.catalogAccept(proposal.id, { mode: "manual", content: plan.merged });
  assert.ok(b.data.packages[0].content.includes("Personal heading"));
  assert.ok(b.data.packages[0].content.includes("Incoming ending"));
  assert.ok(
    !b.catalogExport().packages[0].content.includes("Personal heading"),
  );
  assert.equal(b.project(project.id).pins.guide.version, "1");
});
