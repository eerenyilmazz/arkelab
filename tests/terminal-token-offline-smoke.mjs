import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { _electron } from "playwright";

const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const executablePath = process.argv[2];
if (!executablePath || process.platform === "win32") {
  throw Error("Pass the macOS or Linux Electron package executable to the offline smoke test");
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-meter-offline-"));
const profile = path.join(root, "profile");
const project = path.join(root, "fixture-project");
const bin = path.join(root, "bin");
const config = path.join(root, "claude");
const shell = path.join(bin, "fixture-shell");
fs.mkdirSync(project);
fs.mkdirSync(bin);
fs.writeFileSync(shell, [
  "#!/bin/sh",
  'if [ "$1" = "-ilc" ]; then printf "__ARKELAB_PATH__%s__ARKELAB_PATH__" "$PATH"; exit 0; fi',
  'if [ "$#" -eq 1 ] && [ "$1" = "-l" ]; then exec /bin/sh; fi',
  '[ "$1" = "-l" ] && [ "$2" = "-c" ] || exit 64',
  'case "$3" in "exec claude --session-id "*) exec /bin/sh -c "$3";; *) exit 64;; esac',
].join("\n") + "\n", { mode: 0o700 });
fs.writeFileSync(path.join(bin, "claude"), [
  "#!/usr/bin/env node",
  'if (process.argv[2] === "--version") { console.log("ArkeLab offline CLI fixture"); process.exit(0); }',
  'if (process.argv[2] !== "--session-id") process.exit(64);',
  'console.log("Offline fixture ready");',
  'process.stdin.resume();',
].join("\n") + "\n", { mode: 0o700 });
const services = new Services(path.join(profile, "state.json"));
const p = services.addProject(project);
services.save();
const env = {
  ...process.env, ARKELAB_CHANNEL: "preview", ARKELAB_DATA_DIR: profile, CLAUDE_CONFIG_DIR: config,
  SHELL: shell, PATH: [bin, "/usr/bin", "/bin", path.dirname(process.execPath)].join(path.delimiter),
};
delete env.ELECTRON_RUN_AS_NODE;
let app;
let page;
const ids = [];
try {
  app = await _electron.launch({ executablePath: path.resolve(executablePath), env });
  page = await app.firstWindow();
  await page.waitForFunction(() => Boolean(window.arke));
  await app.evaluate(() => {
    const catalog = process.mainModule.require("./tool-catalog.cjs");
    let starts = 0;
    catalog.syncContent = async () => ({
      failed: ++starts === 2 ? [{ id: "offline-skill", error: "fixture error" }] : [],
    });
  });
  const launch = () => page.evaluate(projectId => window.arke.call("terminal:start", { projectId, provider: "claude" }), p.id);
  const first = await launch();
  ids.push(first.id);
  const second = await launch();
  ids.push(second.id);
  assert.equal(first.nativeResumeId, first.id);
  assert.equal(second.nativeResumeId, second.id);
  const logs = path.join(config, "projects", "fixture");
  fs.mkdirSync(logs, { recursive: true });
  for (const [session, input] of [[first, 50], [second, 80]]) {
    const row = {
      type: "assistant", timestamp: new Date().toISOString(), requestId: session.id,
      cwd: session.sourcePath, sessionId: session.nativeResumeId,
      message: { id: "fixture", model: "fixture", usage: {
        input_tokens: input, cache_read_input_tokens: 100, cache_creation_input_tokens: 20, output_tokens: 4,
      } },
    };
    fs.writeFileSync(path.join(logs, session.nativeResumeId + ".jsonl"), JSON.stringify(row) + "\r\n");
  }
  await page.evaluate(id => window.arke.call("terminal:auto-continue", { id, enabled: true, tokenCap: 1000 }), second.id);
  const budgetRow = JSON.parse(fs.readFileSync(path.join(logs, second.id + ".jsonl")));
  budgetRow.requestId = "budget-fixture";
  budgetRow.message.id = "budget-fixture";
  budgetRow.message.usage.input_tokens = 650;
  budgetRow.message.usage.cache_read_input_tokens = 0;
  budgetRow.message.usage.cache_creation_input_tokens = 0;
  budgetRow.message.usage.output_tokens = 0;
  fs.appendFileSync(path.join(logs, second.id + ".jsonl"), JSON.stringify(budgetRow) + "\r\n");
  const read = id => page.evaluate(id => window.arke.call("terminal:usage", { id }), id);
  assert.deepEqual(await read(first.id), { input: 50, cached: 100, write: 20, output: 4, total: 174, turns: 1 });
  assert.deepEqual(await read(second.id), { input: 730, cached: 100, write: 20, output: 4, total: 854, turns: 2 });
  assert.equal(first.skillWarning, null);
  assert.ok(second.skillWarning);
  await page.reload();
  await page.locator(".workspace-switcher select").selectOption(p.id);
  await page.locator(`[role="tab"][data-session-id="${first.id}"]`).click();
  await page.getByText("174 token", { exact: true }).waitFor();
  await page.locator(`[role="tab"][data-session-id="${second.id}"]`).click();
  await page.getByText("854 / 1.000 token", { exact: true }).waitFor();
  await page.getByRole("status").filter({ hasText: second.skillWarning }).waitFor();
  await page.getByText("Approaching the auto-continue limit", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Retry tools" }).click();
  await page.getByRole("status").filter({ hasText: second.skillWarning }).waitFor({ state: "hidden" });

  const shellSession = await page.evaluate(projectId => window.arke.call("terminal:start", { projectId, provider: "shell" }), p.id);
  ids.push(shellSession.id);
  const shellId = "7f32f465-eaa5-4a95-922a-8024a771162e";
  await page.evaluate(({ id, shellId }) => window.arke.call("terminal:write", { id, data: "exec claude --session-id " + shellId + "\r" }),
    { id: shellSession.id, shellId });
  const shellRow = { ...budgetRow, sessionId: shellId, requestId: shellId };
  fs.writeFileSync(path.join(logs, shellId + ".jsonl"), JSON.stringify(shellRow) + "\r\n");
  await page.waitForFunction(async id => (await window.arke.call("terminal:usage", { id }))?.total === 650, shellSession.id, { timeout: 45000, polling: 1000 });
  console.log("PASS offline packaged desktop usage, budget warning, Shell CLI detection and skill retry");
} finally {
  for (const id of ids) {
    await page?.evaluate(id => window.arke.call("terminal:stop", { id }), id).catch(() => {});
  }
  await app?.close();
  fs.rmSync(root, { recursive: true, force: true });
}
