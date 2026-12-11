import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
test("decision documents stay in selected project, need evidence for verified status and are excluded from team export", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-memory-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-memory-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const a = path.join(root, "a"),
    b = path.join(root, "b");
  fs.mkdirSync(a);
  fs.mkdirSync(b);
  fs.writeFileSync(path.join(a, "README.md"), "source");
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(a);
  s.addProject(b);
  assert.throws(() =>
    s.decisionSave(p.id, {
      title: "Decision",
      content: "Reason",
      verified: true,
    }),
  );
  s.decisionSave(p.id, {
    title: "Decision",
    content: "Reason",
    verified: true,
    sourcePath: "README.md",
  });
  assert.equal(s.data.decisions[0].verification, "user-verified");
  assert.ok(fs.existsSync(path.join(a, s.data.decisions[0].file)));
  assert.deepEqual(fs.readdirSync(b), []);
  assert.equal(s.catalogExport().decisions, undefined);
  assert.ok(s.data.decisions[0].source.hash);
});
