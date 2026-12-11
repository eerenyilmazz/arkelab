import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Supervisor } = require("../electron/supervisor.cjs");
// CI installs dependencies with --ignore-scripts, so the Electron binary may be missing; the test is skipped then.
let electron = null;
try {
  electron = require("electron");
} catch {}

test("a supervisor left by an older version is retired instead of blocking startup", { skip: process.platform === "win32" ? "uses a Unix socket" : !electron ? "Electron binary is not installed" : false }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-sv-"));
  const token = "t".repeat(64);
  fs.writeFileSync(path.join(root, "supervisor-auth.json"), JSON.stringify({ token }));
  const endpoint = path.join(os.tmpdir(), "arkelab-" + createHash("sha256").update(root).digest("hex").slice(0, 20) + ".sock");
  const seen = [];
  let live = [{ session: { id: "old-1" } }];
  // The old version: same framing, another protocol number.
  const old = net.createServer((socket) => {
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf("\n")) >= 0) {
        const req = JSON.parse(buffer.slice(0, i));
        buffer = buffer.slice(i + 1);
        if (req.token !== token) return socket.destroy();
        seen.push(req.action + (req.args?.id ? ":" + req.args.id : ""));
        let result = true;
        if (req.action === "ping") result = { protocol: 0, pid: 0 };
        if (req.action === "list") result = live;
        if (req.action === "stop") live = live.filter((e) => e.session.id !== req.args.id);
        socket.write(JSON.stringify({ id: req.id, result }) + "\n");
        if (req.action === "shutdown") setTimeout(() => old.close(), 20);
      }
    });
  });
  await new Promise((r) => old.listen(endpoint, r));
  const supervisor = new Supervisor(root, electron);
  t.after(async () => {
    await supervisor.call("shutdown").catch(() => {});
    supervisor.close?.();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await supervisor.connect();
  assert.deepEqual(seen.filter((a) => a !== "list"), ["ping", "stop:old-1", "shutdown"]);
  const ping = await supervisor.call("ping");
  assert.equal(ping.protocol, 1, "the new supervisor took the endpoint");
});
