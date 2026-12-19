// Opens the app from this folder and visits every navigation group, view tab and settings tab.
import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { installStateWait } from "./wait-state.mjs";
import { launchOptions } from "./smoke-helpers.mjs";

const artifacts = path.resolve(".test-artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const data = fs.mkdtempSync(path.join(artifacts, "app-navigation-"));
const env = { ...process.env, ARKELAB_DATA_DIR: data };
delete env.ELECTRON_RUN_AS_NODE;

// [navigation button, view tabs shown inside it]; titles come from src/main.jsx `pages`.
const GROUPS = [
  ["Overview", []],
  ["Terminals", []],
  ["Tasks", []],
  ["Git", []],
  ["Code", ["Files and commands", "IDE"]],
  ["Workflows & templates", ["Workflows", "Templates"]],
  ["AI", ["AI tools", "Local models"]],
];
const SETTINGS_TABS = ["Settings", "Account", "Connections", "Data and retention", "Project notes"];

const app = await electron.launch(launchOptions(env));
const errors = [];
try {
  const page = await app.firstWindow();
  installStateWait(page);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 960 });
  const nav = page.getByRole("navigation").first();
  // The breadcrumb title is the first <strong> in the top bar (the layout menu also has one).
  const title = page.locator(".topbar > div strong").first();
  await nav.getByRole("button", { name: "Terminals", exact: true }).waitFor();
  assert.equal((await title.textContent()).trim(), "Terminals", "the app opens on the terminal view");

  for (const [group, tabs] of GROUPS) {
    await nav.getByRole("button", { name: group, exact: true }).click();
    await page.waitForFunction((name) => document.querySelector(".classic-nav button.selected")?.getAttribute("aria-label") === name, group);
    for (const tab of tabs) {
      await page.locator(".view-tabs").getByRole("tab", { name: tab, exact: true }).click();
      await page.waitForFunction((name) => document.querySelector(".topbar > div strong")?.textContent.trim() === name, tab);
    }
  }
  await page.getByRole("heading", { level: 1 }).first().waitFor();

  await page.locator(".sidebar-bottom").getByRole("button").click();
  for (const tab of SETTINGS_TABS) {
    await page.locator(".view-tabs").getByRole("tab", { name: tab, exact: true }).click();
    await page.waitForFunction((name) => document.querySelector(".topbar > div strong")?.textContent.trim() === name, tab);
  }
  await page.screenshot({ path: path.join(artifacts, "app-navigation.png"), fullPage: true });
  assert.deepEqual(errors, [], "no renderer errors while navigating");
  console.log("PASS: every navigation group, view tab and settings tab opens without renderer errors");
} finally {
  try { app.process()?.kill("SIGKILL"); } catch {}
}
