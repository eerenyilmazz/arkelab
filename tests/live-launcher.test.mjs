import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { launcherScript, install } = require("../scripts/install-live-launcher.cjs");
const { liveEnabled, LIVE_RESTART_EXIT_CODE } = require("../electron/live-reload.cjs");

test("the live launcher rebuilds on save, relaunches on the restart code and quotes paths", () => {
  const script = launcherScript({ repo: "/Users/a b/Arke'lab", dataRoot: "/data", log: "/log" });
  assert.match(script, /cd '\/Users\/a b\/Arke'\\''lab'/);
  assert.match(script, /vite build --watch &/);
  assert.match(script, new RegExp("\\[ \\$\\? -eq " + LIVE_RESTART_EXIT_CODE + " \\]"));
  assert.match(script, /ARKELAB_LIVE=1/);
  assert.equal(liveEnabled({ isPackaged: false }, { ARKELAB_LIVE: "1" }), true);
  assert.equal(liveEnabled({ isPackaged: true }, { ARKELAB_LIVE: "1" }), false, "packaged builds never watch sources");
  assert.equal(liveEnabled({ isPackaged: false }, {}), false);
});

test("the live launcher never replaces an app it did not install", { skip: process.platform !== "darwin" }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-live-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const apps = path.join(root, "Applications");
  const bundle = install({ repo: process.cwd(), dataRoot: path.join(root, "data"), applications: apps, log: path.join(root, "live.log") });
  assert.ok(fs.statSync(path.join(bundle, "Contents", "MacOS", "ArkeLab")).mode & 0o100);
  assert.equal(install({ repo: process.cwd(), dataRoot: path.join(root, "data"), applications: apps, log: path.join(root, "live.log") }), bundle);
  const foreign = path.join(root, "Other");
  fs.mkdirSync(path.join(foreign, "ArkeLab Live.app"), { recursive: true });
  assert.throws(() => install({ repo: process.cwd(), dataRoot: "/d", applications: foreign }), /left untouched/);
});
