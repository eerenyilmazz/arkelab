import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
test("catalog extraction validates every JSX file before touching any source, avoiding lost messages on a later parse error", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-i18n-extract-"));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-i18n-extract-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(root, "src", "locales"), { recursive: true });
  const first = "export const First = () => <button>Verify first</button>;";
  fs.writeFileSync(path.join(root, "src", "a.jsx"), first);
  fs.writeFileSync(
    path.join(root, "src", "z.jsx"),
    "export const Bad = () => <button>broken",
  );
  fs.writeFileSync(path.join(root, "src", "locales", "tr.json"), "{}");
  const result = spawnSync(
    process.execPath,
    [path.resolve("scripts/localize-ui.mjs"), "--write"],
    { cwd: root, encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(root, "src", "a.jsx"), "utf8"), first);
  assert.equal(
    fs.readFileSync(path.join(root, "src", "locales", "tr.json"), "utf8"),
    "{}",
  );
});
