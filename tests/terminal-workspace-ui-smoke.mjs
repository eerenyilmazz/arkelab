import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const artifacts = path.resolve(".test-artifacts");
const shots = path.join(process.env.CURSOR_ARTIFACTS_DIR || "/opt/cursor/artifacts", "screenshots");
fs.mkdirSync(artifacts, { recursive: true });
fs.mkdirSync(shots, { recursive: true });
const data = fs.mkdtempSync(path.join(artifacts, "terminal-workspace-"));
const env = {
  ...process.env,
  ARKELAB_DATA_DIR: data,
  SHELL: "/bin/bash",
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.ARKELAB_CHANNEL;

function launch() {
  return electron.launch({
    ...(process.env.ARKE_PACKAGED_EXE
      ? { executablePath: path.resolve(process.env.ARKE_PACKAGED_EXE) }
      : { args: ["."] }),
    env,
  });
}

function closeApp(application) {
  try { application.process()?.kill("SIGKILL"); } catch {}
}
async function shot(page, name) {
  const file = path.join(artifacts, name + ".png");
  await page.screenshot({ path: file, fullPage: true });
  fs.copyFileSync(file, path.join(shots, name + ".png"));
}

const app = await launch();
let currentPage;
try {
  const page = await app.firstWindow();
  currentPage = page;
  installStateWait(page);
  page.on("pageerror", (error) => console.error("Renderer:", error.message));
  await page.locator(".app").waitFor();
  await page.setViewportSize({ width: 1512, height: 1000 });
  await page.locator(".terminal-workspace").waitFor();
  const projectId = await page.evaluate(
    async () => (await window.arke.call("state")).projects[0].id,
  );
  await page.getByRole("button", { name: "Shell", exact: true }).click();
  await page.locator(".terminal-tab").first().waitFor();
  for (const count of [2, 3]) {
    await page.getByRole("button", { name: "New terminal", exact: true }).click();
    await page.getByRole("menuitem", { name: "Shell", exact: true }).click();
    await page.waitForFunction((n) => document.querySelectorAll(".terminal-tab").length >= n, count);
  }
  const sessions = await page.evaluate(async () =>
    (await window.arke.call("state")).sessions.filter((session) => session.status === "running"),
  );
  assert.equal(sessions.length, 3);
  assert.equal(sessions[0].shell, "bash");
  await page.locator(".tw-location", { hasText: "bash · " + sessions[0].sourcePath }).waitFor();
  const activeId = sessions.at(-1).id;
  const marker =
    "printf 'READY_MARKER\\n'; i=1; while [ $i -le 80 ]; do printf 'LINE_%s\\n' \"$i\"; i=$((i+1)); done\n";
  await page.evaluate(
    ({ id, data }) => window.arke.call("terminal:write", { id, data }),
    { id: activeId, data: marker },
  );
  await page.waitForFunction(
    async ({ id }) => (await window.arke.call("terminal:buffer", { id })).includes("LINE_80"),
    { id: activeId },
    { timeout: 20000 },
  );
  const probe = await page.evaluate((id) => {
    const call = window.arke.call.bind(window.arke);
    let wrapped = false;
    window.__terminalSnapshots = 0;
    try {
      window.arke.call = (action, args, background) => {
        if (action === "terminal:snapshot") window.__terminalSnapshots += 1;
        return call(action, args, background);
      };
      wrapped = true;
    } catch (error) {
      wrapped = false;
    }
    const host = document.querySelector(`.terminal-cache-host[data-session-id="${id}"]`);
    if (!host) return { ok: false, wrapped };
    host.dataset.cacheMark = "keep-" + id;
    return { ok: true, wrapped, snapshots: window.__terminalSnapshots };
  }, activeId);
  assert.equal(probe.ok, true, "active terminal host must be mounted");
  await page.locator(`.terminal-tab:not([data-session-id="${activeId}"])`).first().click();
  assert.equal(await page.locator(".terminal-cache-host").count(), 1, "only the active terminal is attached");
  await page.locator(`.terminal-tab[data-session-id="${activeId}"]`).click();
  await page.waitForTimeout(400);
  const after = await page.evaluate((id) => {
    const host = document.querySelector(`.terminal-cache-host[data-session-id="${id}"]`);
    return {
      mark: host?.dataset.cacheMark || "",
      xterm: !!host?.querySelector(".xterm-screen"),
      height: host?.querySelector(".xterm-screen")?.getBoundingClientRect().height || 0,
      snapshots: window.__terminalSnapshots ?? null,
    };
  }, activeId);
  assert.equal(after.mark, "keep-" + activeId, "switching tabs must reuse the cached xterm host");
  assert.equal(after.xterm, true);
  assert.ok(after.height >= 40);
  if (probe.wrapped) assert.equal(after.snapshots, probe.snapshots);
  const tab = page.locator(`.terminal-tab[data-session-id="${activeId}"]`);
  await tab.dblclick();
  const rename = tab.locator("input");
  await rename.fill("Alpha");
  await rename.press("Enter");
  await page.waitForFunction(
    async () => (await window.arke.call("state")).sessions.some((session) => session.name === "Alpha"),
    undefined,
    { timeout: 10000 },
  );
  await tab.click({ button: "right" });
  const tabMenu = page.getByRole("menu", { name: "Terminal tab" });
  await tabMenu.waitFor();
  await tabMenu.getByRole("button", { name: "Color #e8650f", exact: true }).click();
  await tabMenu.getByRole("button", { name: "Codex", exact: true }).click();
  await page.getByRole("menuitem", { name: "Pin terminal (kept on restart)" }).click();
  await page.waitForFunction(
    async (id) => {
      const session = (await window.arke.call("state")).sessions.find((item) => item.id === id);
      return session?.pinned === true && session.color === "#e8650f" && session.icon === "codex";
    },
    activeId,
    { timeout: 10000 },
  );
  await tab.dragTo(page.locator(".terminal-tab").first(), { targetPosition: { x: 4, y: 10 } });
  await page.waitForFunction(
    (id) => document.querySelector(".terminal-tab")?.dataset.sessionId === id,
    activeId,
    { timeout: 10000 },
  );
  await shot(page, "terminal-workspace-tabs");
  await page.evaluate(() => window.arke.call("preferences", { keepTerminalsOnClose: true }));
  await closeApp(app);
  const restored = await launch();
  try {
    const page2 = await restored.firstWindow();
    currentPage = page2;
    installStateWait(page2);
    page2.on("pageerror", (error) => console.error("Renderer:", error.message));
    await page2.locator(".app").waitFor({ timeout: 20000 });
    await page2.setViewportSize({ width: 1512, height: 1000 });
    await page2.waitForFunction(
      () => document.querySelectorAll(".terminal-tab").length >= 3,
      undefined,
      { timeout: 20000 },
    );
    const first = page2.locator(".terminal-tab").first();
    assert.equal(await first.getAttribute("data-session-id"), activeId);
    assert.equal((await first.locator(".tw-tab-title").innerText()).trim(), "Alpha");
    assert.match(await first.getAttribute("class"), /has-color/);
    const running = await page2.evaluate(async () =>
      (await window.arke.call("state")).sessions.filter((session) => session.status === "running").length,
    );
    assert.equal(running, 3);
    await page2.getByRole("button", { name: "Close terminal: Alpha", exact: true }).click();
    await page2.waitForFunction(
      async (id) => (await window.arke.call("state")).sessions.find((item) => item.id === id)?.status !== "running",
      activeId,
      { timeout: 10000 },
    );
    await page2.waitForFunction(() => document.querySelectorAll(".terminal-tab").length === 2, undefined, { timeout: 10000 });
    await shot(page2, "terminal-workspace-restored");
    console.log("PASS: workspace tabs, cached terminal content, appearance, order and restore");
  } finally {
    await closeApp(restored);
  }
} catch (error) {
  console.error(error);
  await currentPage
    ?.screenshot({ path: path.join(artifacts, "terminal-workspace-error.png"), fullPage: true })
    .catch(() => {});
  closeApp(app);
  process.exit(1);
} finally {
  closeApp(app);
}
process.exit(0);
