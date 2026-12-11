import { installStateWait } from "./wait-state.mjs";
import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const artifacts = process.env.CURSOR_ARTIFACTS_DIR || "/opt/cursor/artifacts";
const local = path.resolve(".test-artifacts");
fs.mkdirSync(local, { recursive: true });
fs.mkdirSync(artifacts, { recursive: true });
const data = fs.mkdtempSync(path.join(local, "terminal-shell-"));
const env = { ...process.env, ARKELAB_DATA_DIR: data };
delete env.ELECTRON_RUN_AS_NODE;
const logFile = path.join(local, "terminal-shell.log");
const log = (message) => {
  fs.appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`);
  console.error(message);
};
const shot = async (page, name) => {
  const file = `${name}.png`;
  await page.screenshot({ path: path.join(local, file) });
  await page.screenshot({ path: path.join(artifacts, file) });
};
async function stop(app) {
  const closed = app.close().then(() => true, () => true);
  const finished = await Promise.race([closed, new Promise((resolve) => setTimeout(() => resolve(false), 8000))]);
  if (!finished) {
    try { process.kill(app.process().pid, "SIGKILL"); } catch { /* already gone */ }
  }
}
async function launch() {
  const app = await electron.launch({ args: [".", "--disable-gpu"], env });
  const page = await app.firstWindow();
  installStateWait(page);
  const errors = [];
  page.on("pageerror", (error) => { errors.push(error.message); log(`pageerror ${error.message}`); });
  page.on("console", (message) => {
    if (message.type() !== "error" || message.text().includes("font-src")) return;
    log(`console ${message.text()}`);
  });
  page.on("dialog", (dialog) => dialog.accept());
  return { app, page, errors };
}
const resize = async (app, page, width, height = 980) => {
  await app.evaluate(({ BrowserWindow }, size) => {
    BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height);
  }, { width, height });
  await page.waitForFunction((target) => Math.abs(window.innerWidth - target) <= 8, width);
};
const assertFits = async (page, label) => {
  const box = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(box.scroll <= box.client + 1, `${label} ${JSON.stringify(box)}`);
  assert.ok(box.body <= box.client + 1, `${label} ${JSON.stringify(box)}`);
};
let failed = false;
const first = await launch();
try {
  const { app, page, errors } = first;
  await resize(app, page, 1600);
  await page.locator(".app").waitFor();
  log("app ready");
  await page.getByRole("button", { name: "Terminals", exact: true }).click();
  await page.getByRole("button", { name: "Shell", exact: true }).click();
  await page.locator(".terminal-mount[data-input-ready='true']").waitFor();
  const input = page.locator(".terminal-pane .xterm-helper-textarea").first();
  await input.focus();
  await page.keyboard.type("echo SHELL_KEEP");
  await page.keyboard.press("Enter");
  await page.waitForFunction(async () => {
    const state = await window.arke.call("state");
    const id = state.sessions.at(-1)?.id;
    return id && (await window.arke.call("terminal:buffer", { id })).includes("SHELL_KEEP");
  });
  const firstId = await page.evaluate(async () => (await window.arke.call("state")).sessions.at(-1).id);
  for (let index = 0; index < 2; index += 1) {
    await page.getByRole("button", { name: "New terminal", exact: true }).click();
    await page.getByRole("menuitem", { name: "Shell", exact: true }).click();
  }
  await page.waitForFunction(async () => (await window.arke.call("state")).sessions.filter((session) => session.status === "running").length >= 3);
  await page.waitForFunction(() => document.querySelectorAll(".terminal-tab").length >= 3);
  log("three tabs");
  const beforeSwitch = await page.evaluate(async (id) => (await window.arke.call("terminal:buffer", { id })).split("SHELL_KEEP").length - 1, firstId);
  await page.locator(".terminal-tab").first().click();
  const creates = await page.locator(`.terminal-cache-host[data-session-id="${firstId}"]`).getAttribute("data-terminal-creates");
  assert.equal(creates, "1", "switching panes must not create the xterm again");
  const kept = await page.evaluate(async (id) => (await window.arke.call("terminal:buffer", { id })).split("SHELL_KEEP").length - 1, firstId);
  assert.ok(beforeSwitch >= 2, "the first command must be in the buffer");
  assert.equal(kept, beforeSwitch, "switching panes must not replay the snapshot");
  await input.focus();
  await page.keyboard.insertText(process.platform === "win32" ? "Write-Output 'SHELL alpha beta alpha'" : "printf 'SHELL alpha beta alpha\\n'");
  await page.keyboard.press("Enter");
  await page.waitForFunction(async (id) => (await window.arke.call("terminal:buffer", { id })).includes("SHELL alpha beta alpha"), firstId);
  const row = page.locator(".terminal-pane .xterm-rows > div").filter({ hasText: "SHELL alpha beta alpha" }).last();
  const box = await row.boundingBox();
  assert.ok(box, "output row must be visible");
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + Math.min(box.width - 8, 280), box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press("Control+C");
  await page.waitForTimeout(200);
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.match(copied, /SHELL alpha beta alpha/);
  const before = await page.locator(".terminal-pane .xterm-rows").evaluateAll(nodes => nodes.map(n => n.innerText).join("\n").split("SHELL alpha beta alpha").length - 1);
  await input.focus();
  await page.keyboard.press("Control+V");
  await page.waitForFunction(before => [...document.querySelectorAll(".terminal-pane .xterm-rows")].map(n => n.innerText).join("\n").split("SHELL alpha beta alpha").length - 1 > before, before);
  await page.getByRole("button", { name: "Search output", exact: true }).click();
  await page.getByRole("textbox", { name: "Search output", exact: true }).fill("alpha");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.locator(".tw-search small").filter({ hasText: /^1\/\d+/ }).waitFor();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.locator(".tw-search small").filter({ hasText: /^2\/\d+/ }).waitFor();
  await shot(page, "terminal-shell-tabs");
  await page.getByRole("button", { name: "Terminal view", exact: true }).click();
  await page.getByRole("button", { name: "Dracula", exact: true }).click();
  await page.waitForFunction(async () => (await window.arke.call("state")).preferences.terminal.theme === "dracula");
  await page.locator('.terminal-pane[data-theme="dracula"]').waitFor();
  const backgrounds = await page.locator(".terminal-pane .xterm-viewport").evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundColor));
  assert.ok(backgrounds.length >= 1 && backgrounds.every((color) => color === "rgb(40, 42, 54)"), JSON.stringify(backgrounds));
  await page.keyboard.press("Escape");
  await shot(page, "terminal-shell-theme");
  await page.locator(".xterm-helper-textarea").first().blur();
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".app")?.dataset.sidebar === "rail");
  await assertFits(page, "1600");
  await resize(app, page, 1000, 900);
  await page.waitForFunction(() => document.querySelector(".app")?.dataset.shellMode === "rail");
  await assertFits(page, "1000");
  await resize(app, page, 700, 900);
  await page.waitForFunction(() => document.querySelector(".app")?.dataset.shellMode === "drawer");
  await assertFits(page, "700");
  await shot(page, "terminal-shell-700");
  await page.evaluate(() => window.arke.call("preferences", { keepTerminalsOnClose: true }));
  await page.waitForFunction(async () => (await window.arke.call("state")).preferences.keepTerminalsOnClose === true);
  assert.deepEqual(errors, []);
  log("first pass");
} catch (error) {
  failed = true;
  log(String(error?.stack || error));
  if (first.page) await shot(first.page, "terminal-shell-error").catch(() => {});
  throw error;
} finally {
  await stop(first.app);
}
if (failed) process.exit(1);
const second = await launch();
try {
  const { page, errors } = second;
  await resize(second.app, page, 1600);
  await page.getByRole("button", { name: "Terminals", exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll(".terminal-tab").length >= 3, undefined, { timeout: 20000 });
  await page.locator(".terminal-pane").first().waitFor({ timeout: 20000 });
  await page.waitForFunction(async () => {
    const state = await window.arke.call("state");
    const running = state.sessions.filter((session) => session.status === "running");
    if (running.length < 3) return false;
    const buffers = await Promise.all(running.map((session) => window.arke.call("terminal:buffer", { id: session.id })));
    return buffers.some((buffer) => String(buffer).includes("SHELL_KEEP"));
  });
  const themes = await page.locator(".terminal-pane").evaluateAll((nodes) => nodes.map((node) => node.dataset.theme));
  assert.ok(themes.length >= 1 && themes.every((theme) => theme === "dracula"), JSON.stringify(themes));
  await assertFits(page, "restored");
  await shot(page, "terminal-shell-restored");
  assert.deepEqual(errors, []);
  console.log("Terminal shell integration smoke PASS");
} catch (error) {
  failed = true;
  log(String(error?.stack || error));
  if (second.page) await shot(second.page, "terminal-shell-error").catch(() => {});
  throw error;
} finally {
  await stop(second.app);
}
process.exit(failed ? 1 : 0);
