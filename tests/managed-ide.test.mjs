import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const { verifiedArchive, download, ManagedIde } = createRequire(
  import.meta.url,
)("../electron/managed-ide.cjs");
test("managed IDE rejects corrupt download without activating an archive and removes partial files", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-ide-download-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "runtime.tar.gz");
  fs.writeFileSync(file, "corrupt cached runtime");
  assert.equal(await verifiedArchive(file), false);
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response("not the expected release");
  t.after(() => {
    globalThis.fetch = original;
  });
  await assert.rejects(
    download(file, () => {}, new AbortController().signal),
    /[Cc]ould not verify/,
  );
  assert.equal(fs.readFileSync(file, "utf8"), "corrupt cached runtime");
  assert.deepEqual(fs.readdirSync(root), ["runtime.tar.gz"]);
});
test("managed IDE stopping removes its lease and closes only the owned input", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-ide-stop-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const manager = new ManagedIde(root),
    lease = path.join(root, "owned-lease");
  fs.writeFileSync(lease, "");
  let ended = false;
  manager.current = {
    lease,
    heartbeat: setInterval(() => {}, 10000),
    child: {
      exitCode: 0,
      stdin: {
        end() {
          ended = true;
        },
      },
    },
  };
  await manager.stop();
  assert.equal(ended, true);
  assert.equal(fs.existsSync(lease), false);
  assert.equal(manager.current, null);
  assert.equal(manager.status().phase, "idle");
});
