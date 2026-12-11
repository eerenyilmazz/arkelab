import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const artifacts = path.resolve(".test-artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const env = {
  ...process.env,
  ARKELAB_DATA_DIR: fs.mkdtempSync(path.join(artifacts, "shell-data-")),
};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
const shots = [];
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).waitFor();
  const resize = async (width, height = 900) => {
    await app.evaluate(({ BrowserWindow }, size) => {
      BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height);
    }, { width, height });
    await page.waitForFunction((target) => Math.abs(window.innerWidth - target) <= 8, width);
  };
  const overflow = async () => page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
    body: document.body.scrollWidth,
  }));
  const assertFits = async (label) => {
    const box = await overflow();
    assert.ok(box.scroll <= box.client + 1, label + " " + JSON.stringify(box));
    assert.ok(box.body <= box.client + 1, label + " " + JSON.stringify(box));
  };
  const tracks = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length);
  const shot = async (name) => {
    const file = path.join(artifacts, name + ".png");
    await page.screenshot({ path: file });
    shots.push(file);
  };
  await resize(1600, 980);
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".app")?.dataset.shellMode === "expanded");
  assert.equal(await page.locator(".app").getAttribute("data-sidebar"), "open");
  const wideBar = await page.locator(".sidebar").evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(wideBar > 200, "expanded sidebar " + wideBar);
  assert.equal(await tracks(".two-columns"), 2);
  assert.equal(await tracks(".metrics"), 4);
  await assertFits("1600");
  await shot("shell-1600");
  const studios = page.getByRole("region", { name: "Studios and projects" });
  const projectInTree = studios.locator(".tree-project");
  await studios.getByRole("button", { name: "Studios", exact: true }).click();
  await projectInTree.first().waitFor({ state: "hidden" });
  await studios.getByRole("button", { name: "Studios", exact: true }).click();
  await projectInTree.first().waitFor();
  assert.equal(await page.getByRole("button", { name: "Main menu", exact: true }).count(), 0);
  await page.getByRole("button", { name: "Overview", exact: true }).waitFor();
  assert.equal(await page.locator(".local-note").count(), 0);
  assert.equal(await page.locator(".sidebar-bottom .profile").count(), 0);
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".sidebar")?.getBoundingClientRect().width <= 64);
  const rail = await page.locator(".sidebar").evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(rail >= 56 && rail <= 64, "rail width " + rail);
  assert.equal(await page.locator(".app").getAttribute("data-sidebar"), "rail");
  assert.equal(await page.getByRole("button", { name: "Overview", exact: true }).getAttribute("title"), "Overview");
  await page.getByRole("button", { name: "New studio", exact: true }).waitFor();
  const saved = await page.evaluate(() => window.arke.call("state"));
  assert.equal(saved.preferences.sidebarCollapsed, true);
  assert.equal(saved.preferences.layouts?.development?.sidebarCollapsed, undefined);
  await assertFits("rail");
  await shot("shell-rail");
  await page.keyboard.press("Control+b");
  await page.waitForFunction(() => document.querySelector(".sidebar")?.getBoundingClientRect().width > 200);
  const reopened = await page.evaluate(() => window.arke.call("state"));
  assert.equal(reopened.preferences.sidebarCollapsed, false);
  await resize(1000, 900);
  await page.waitForFunction(() => document.querySelector(".app")?.dataset.shellMode === "rail");
  assert.equal(await page.locator(".app").getAttribute("data-sidebar"), "rail");
  assert.equal(await tracks(".metrics"), 2);
  assert.equal(await tracks(".two-columns"), 2);
  const stillOpen = await page.evaluate(() => window.arke.call("state"));
  assert.equal(stillOpen.preferences.sidebarCollapsed, false);
  await assertFits("1000");
  await shot("shell-1000");
  await resize(700, 900);
  await page.waitForFunction(() => document.querySelector(".app")?.dataset.shellMode === "drawer");
  assert.equal(await page.locator(".app").getAttribute("data-sidebar"), "drawer");
  await page.waitForFunction(() => document.querySelector(".sidebar").getBoundingClientRect().right <= 0);
  const parked = await page.locator(".sidebar").evaluate((el) => el.getBoundingClientRect().right);
  assert.ok(parked <= 0, "closed drawer " + parked);
  assert.equal(await tracks(".two-columns"), 1);
  await assertFits("700");
  await shot("shell-700");
  await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".sidebar")?.getBoundingClientRect().width > 200);
  assert.equal(await page.locator(".app").getAttribute("data-sidebar"), "open");
  await page.getByRole("button", { name: "Terminals", exact: true }).waitFor();
  await assertFits("drawer-open");
  await shot("shell-drawer");
  await page.getByRole("button", { name: "Close sidebar", exact: true }).click();
  await resize(1600, 980);
  await page.waitForFunction(() => document.querySelector(".app")?.dataset.shellMode === "expanded");
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".two-columns")).gridTemplateColumns.split(" ").length === 2);
  assert.equal(await tracks(".metrics"), 4);
  await assertFits("restored");
  await shot("shell-restored");
  const zoomOf = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor());
  const chord = (keyCode, modifiers) => app.evaluate(({ BrowserWindow }, payload) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents;
    contents.sendInputEvent({ type: "keyDown", keyCode: payload.keyCode, modifiers: payload.modifiers });
    contents.sendInputEvent({ type: "keyUp", keyCode: payload.keyCode, modifiers: payload.modifiers });
  }, { keyCode, modifiers });
  const ignored = await page.evaluate(() => {
    const send = (key, code) => {
      const event = new KeyboardEvent("keydown", { key, code, ctrlKey: true, bubbles: true, cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    return { plus: send("+", "Equal"), minus: send("-", "Minus"), toggle: send("b", "KeyB") };
  });
  assert.equal(ignored.plus, false);
  assert.equal(ignored.minus, false);
  assert.equal(ignored.toggle, true);
  const beforeZoom = await zoomOf();
  await chord("=", ["control", "shift"]);
  await page.waitForTimeout(250);
  const zoomed = await zoomOf();
  assert.ok(zoomed > beforeZoom + 0.05, "zoom in " + beforeZoom + " -> " + zoomed);
  await chord("-", ["control"]);
  await page.waitForTimeout(200);
  const reduced = await zoomOf();
  assert.ok(reduced < zoomed - 0.05, "zoom out " + zoomed + " -> " + reduced);
  await chord("0", ["control"]);
  await page.waitForTimeout(200);
  await assertFits("zoomed");
  assert.deepEqual(errors, []);
  console.log("Shell UI smoke PASS: 1600/1000/700, collapse, stack, zoom; screenshots " + shots.join(", "));
} finally {
  await app.close();
}
