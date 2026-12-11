import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs"),
  { Editors } = require("../electron/editors.cjs"),
  { localIdeUrl } = require("../electron/embedded-ide.cjs");
test("IDE launch uses known executable and scoped arguments, strips app credentials, and never invokes a shell", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-editor-"));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-editor-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const folder = path.join(root, "project with spaces & chars");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "file.md"), "fixture");
  const exe = path.join(root, "fixture-editor.exe");
  fs.writeFileSync(exe, "not an executable");
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(folder),
    calls = [];
  const launch = (file, args, options) => {
    calls.push({ file, args, options });
    const child = new EventEmitter();
    child.unref = () => {};
    queueMicrotask(() => child.emit("spawn"));
    return child;
  };
  const editor = new Editors(s, launch, [
    { id: "vscode", name: "VS Code", paths: [exe] },
  ]);
  const saved = process.env.ARKELAB_TOKEN;
  process.env.ARKELAB_TOKEN = "NEVER_FORWARD";
  t.after(() => {
    if (saved === undefined) delete process.env.ARKELAB_TOKEN;
    else process.env.ARKELAB_TOKEN = saved;
  });
  await editor.open(p.id, { path: "file.md", line: 3, column: 2 });
  assert.equal(calls[0].file, exe);
  assert.equal(calls[0].options.shell, false);
  assert.equal(calls[0].options.env.ARKELAB_TOKEN, undefined);
  assert.equal(calls[0].args[0], "--new-window");
  assert.equal(calls[0].args[1], fs.realpathSync(folder));
  assert.equal(calls[0].args[3], path.join(fs.realpathSync(folder), "file.md") + ":3:2");
  await assert.rejects(editor.open(p.id, { path: "../outside.md" }));
  await assert.rejects(editor.open(p.id, { path: "file.md", line: 0 }));
  assert.equal(calls.length, 1);
  editor.save("vscode", "reuse");
  await editor.open(p.id);
  assert.equal(calls[1].args[0], "--reuse-window");
  fs.unlinkSync(exe);
  await assert.rejects(editor.open(p.id), /not found/);
  assert.equal(calls.length, 2);
});
test("embedded IDE accepts only explicit loopback endpoints without credential URLs or extra query parameters", () => {
  assert.equal(
    localIdeUrl("http://127.0.0.1:3000/?folder=%2Fwork").origin,
    "http://127.0.0.1:3000",
  );
  assert.equal(localIdeUrl("http://[::1]:3000/").port, "3000");
  for (const url of [
    "https://example.com:3000/",
    "http://127.0.0.1.evil:3000/",
    "file:///C:/project",
    "http://user:pass@127.0.0.1:3000/",
    "http://127.0.0.1:3000/?token=secret",
    "http://127.0.0.1:3000/#token",
    "http://127.0.0.1/",
  ])
    assert.throws(() => localIdeUrl(url));
});
