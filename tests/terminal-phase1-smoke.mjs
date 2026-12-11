import { installStateWait } from "./wait-state.mjs";
import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const artifacts = process.env.CURSOR_ARTIFACTS_DIR || "/opt/cursor/artifacts";
const local = path.resolve(".test-artifacts");
fs.mkdirSync(local, { recursive: true });
fs.mkdirSync(artifacts, { recursive: true });
const data = fs.mkdtempSync(path.join(local, "terminal-phase1-"));
const env = { ...process.env, ARKELAB_DATA_DIR: data };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
let page;
const logFile = path.join(local, "terminal-phase1.log");
const log = (message) => {
  fs.appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`);
  console.error(message);
};
const shot = async (name) => {
  const file = `${name}.png`;
  await page.screenshot({ path: path.join(local, file) });
  await page.screenshot({ path: path.join(artifacts, file) });
};
let failed = false;
try {
  page = await app.firstWindow();
  installStateWait(page);
  const errors = [];
  page.on("pageerror", (error) => { errors.push(error.message); log(`pageerror ${error.message}`); });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (text.includes("font-src")) return;
    log(`console ${text}`);
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.setViewportSize({ width: 1512, height: 1000 });
  await page.locator(".app").waitFor();
  log("app ready");
  await page.getByRole("button", { name: "Terminals", exact: true }).click();
  await page.getByRole("button", { name: "Shell", exact: true }).click();
  await page.locator(".terminal-pane .xterm").waitFor();
  await page.locator(".terminal-mount[data-input-ready='true']").waitFor();
  log("terminal ready");
  const session = await page.evaluate(async () => (await window.arke.call("state")).sessions.at(-1));
  const input = page.locator(".terminal-pane .xterm-helper-textarea");
  await input.focus();
  await page.keyboard.type("echo PHASE1_TYPED");
  await page.keyboard.press("Enter");
  await page.waitForFunction(async (id) => (await window.arke.call("terminal:buffer", { id })).includes("PHASE1_TYPED"), session.id, { timeout: 20000 });
  await input.focus();
  await page.keyboard.insertText("printf 'PHASE1 alpha beta alpha\\n'");
  await page.keyboard.press("Enter");
  await page.waitForFunction(async (id) => (await window.arke.call("terminal:buffer", { id })).includes("PHASE1 alpha beta alpha"), session.id);
  const row = page.locator(".terminal-pane .xterm-rows > div").filter({ hasText: "PHASE1 alpha beta alpha" }).last();
  await row.waitFor();
  const box = await row.boundingBox();
  assert.ok(box, "output row must be visible");
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + Math.min(box.width - 8, 280), box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  const selection = await page.locator(".terminal-pane .xterm-selection").evaluate((node) => [...node.querySelectorAll("div")].some((child) => child.getBoundingClientRect().width > 2));
  assert.equal(selection, true, "drag must select the output row");
  await page.keyboard.press("Control+C");
  await page.waitForTimeout(200);
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.match(copied, /PHASE1 alpha beta alpha/, `Ctrl+C with a selection copies instead of sending interrupt (${JSON.stringify(copied)})`);
  const occurrences = async () => page.evaluate(async (id) => (await window.arke.call("terminal:buffer", { id })).split("PHASE1 alpha beta alpha").length - 1, session.id);
  const beforePaste = await occurrences();
  await input.focus();
  await page.keyboard.press("Control+V");
  await page.waitForFunction(async ({ id, beforePaste }) => (await window.arke.call("terminal:buffer", { id })).split("PHASE1 alpha beta alpha").length - 1 > beforePaste, { id: session.id, beforePaste });
  await page.getByRole("button", { name: "Search output", exact: true }).click();
  await page.getByRole("textbox", { name: "Search output", exact: true }).fill("alpha");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.locator(".tw-search small").filter({ hasText: /^1\/\d+/ }).waitFor();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.locator(".tw-search small").filter({ hasText: /^2\/\d+/ }).waitFor();
  console.log("renderer", await page.locator(".terminal-mount").first().getAttribute("data-renderer"));
  await shot("terminal-phase1-search");
  await page.getByRole("button", { name: "Terminal view", exact: true }).click();
  await page.getByRole("button", { name: "Dracula", exact: true }).click();
  await page.locator('.terminal-pane[data-theme="dracula"]').waitFor();
  await page.waitForFunction(async () => (await window.arke.call("state")).preferences.terminal.theme === "dracula");
  const background = await page.locator(".terminal-pane .xterm-viewport").evaluate((node) => getComputedStyle(node).backgroundColor);
  assert.equal(background, "rgb(40, 42, 54)");
  await shot("terminal-phase1-theme");
  assert.deepEqual(errors, []);
  console.log("Terminal phase 1 smoke PASS");
} catch (error) {
  failed = true;
  log(String(error?.stack || error));
  if (page) {
    const diagnostics = await page.evaluate(async () => {
      const session = (await window.arke.call("state")).sessions.at(-1);
      const buffer = session ? await window.arke.call("terminal:buffer", { id: session.id }) : "";
      return { sessions: (await window.arke.call("state")).sessions.map((s) => s.id.slice(0, 6) + ":" + s.status), buffer: String(buffer).slice(-300), renderer: document.querySelector(".terminal-mount")?.dataset.renderer ?? null, status: document.querySelector(".tw-search small")?.textContent ?? "" };
    }).catch((diagError) => String(diagError));
    log(`diagnostics ${JSON.stringify(diagnostics)}`);
    await shot("terminal-phase1-error").catch((shotError) => log(`shot ${shotError}`));
  }
  throw error;
} finally {
  const closed = app.close().then(() => true, () => true);
  const finished = await Promise.race([closed, new Promise((resolve) => setTimeout(() => resolve(false), 8000))]);
  if (!finished || failed) process.exit(failed ? 1 : 0);
}
