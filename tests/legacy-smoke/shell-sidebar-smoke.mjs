import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const artifacts = path.resolve(".test-artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const env = {
  ...process.env,
  ARKELAB_DATA_DIR: fs.mkdtempSync(path.join(artifacts, "shell-sidebar-")),
};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
const shots = [];
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).waitFor();
  const resize = async (width, height) => {
    await app.evaluate(({ BrowserWindow }, size) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.setContentSize(size.width, size.height);
    }, { width, height });
    await page.waitForFunction(
      (size) => Math.abs(window.innerWidth - size.width) <= 8 && Math.abs(window.innerHeight - size.height) <= 8,
      { width, height },
    );
  };
  const shot = async (name) => {
    const file = path.join(artifacts, name + ".png");
    await page.locator(".sidebar").screenshot({ path: file });
    shots.push(file);
  };
  const measure = () => page.evaluate(() => {
    const box = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        height: rect.height,
        scroll: el.scrollHeight,
        client: el.clientHeight,
        overflowY: style.overflowY,
      };
    };
    const header = document.querySelector(".project-list > header");
    const chevron = header?.querySelector(".tree-section svg");
    const label = header?.querySelector(".tree-section span");
    const icons = header?.querySelector(":scope > div");
    const mid = (el) => {
      const rect = el.getBoundingClientRect();
      return (rect.top + rect.bottom) / 2;
    };
    const nav = document.querySelector(".classic-nav");
    const last = nav?.querySelector("button:last-child");
    return {
      brand: box(".brand"),
      profile: box(".scope"),
      search: box(".command"),
      header: box(".project-list > header"),
      nav: box(".classic-nav"),
      settings: box(".sidebar-bottom > button"),
      sidebar: box(".sidebar"),
      lastNav: last ? last.getBoundingClientRect().toJSON() : null,
      aligned: header && chevron && label && icons
        ? Math.max(
          Math.abs(mid(chevron) - mid(label)),
          Math.abs(mid(label) - mid(icons)),
          Math.abs(mid(chevron) - mid(icons)),
        )
        : null,
      headerHeight: header ? header.getBoundingClientRect().height : null,
    };
  });
  await resize(1400, 800);
  await page.waitForFunction(() => document.querySelector(".app")?.dataset.shellMode === "expanded");
  const at800 = await measure();
  const gap = at800.header.top - at800.search.bottom;
  assert.ok(gap >= 0 && gap <= 16, "search to studios gap " + gap + " " + JSON.stringify(at800));
  assert.ok(at800.profile.top >= at800.brand.bottom - 1, "profile under logo");
  assert.ok(at800.profile.top - at800.brand.bottom <= 12, "profile gap " + (at800.profile.top - at800.brand.bottom));
  assert.ok(at800.aligned < 4, "studios header alignment " + at800.aligned);
  assert.ok(at800.headerHeight <= 36, "studios header height " + at800.headerHeight);
  assert.ok(at800.nav.scroll <= at800.nav.client + 1, "nav scrollbar " + JSON.stringify(at800.nav));
  assert.ok(!["auto", "scroll"].includes(at800.nav.overflowY), "nav overflow " + at800.nav.overflowY);
  assert.ok(at800.lastNav.bottom <= at800.sidebar.bottom + 1, "nav clipped " + JSON.stringify(at800.lastNav));
  assert.ok(at800.settings.bottom <= at800.sidebar.bottom + 1, "settings clipped");
  assert.ok(at800.settings.top >= at800.lastNav.bottom - 1, "settings below nav");
  assert.equal(await page.locator(".local-note").count(), 0);
  assert.equal(await page.locator(".sidebar-bottom .profile").count(), 0);
  assert.equal(await page.getByText("Local first.", { exact: true }).count(), 0);
  assert.equal(await page.getByText("Your knowledge, under your control.", { exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Main menu", exact: true }).count(), 0);
  await page.getByRole("button", { name: "Overview", exact: true }).waitFor();
  await page.getByRole("button", { name: "Environment settings", exact: true }).waitFor();
  await page.getByRole("button", { name: "My account and preferences", exact: true }).click();
  await page.getByRole("menuitem", { name: "My account and preferences", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".canvas")?.dataset.view === "profiles");
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await shot("shell-sidebar-800");

  await resize(1400, 1000);
  const at1000 = await measure();
  assert.ok(at1000.nav.scroll <= at1000.nav.client + 1, "nav scrollbar 1000");
  assert.ok(at1000.header.top - at1000.search.bottom <= 16, "gap 1000");
  assert.ok(at1000.aligned < 4, "alignment 1000");
  await shot("shell-sidebar-1000");

  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".sidebar")?.getBoundingClientRect().width <= 64);
  const rail = await page.locator(".sidebar").evaluate((el) => {
    const visible = (selector) => {
      const node = el.querySelector(selector);
      if (!node) return false;
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    return {
      width: el.getBoundingClientRect().width,
      mark: visible(".mark"),
      avatar: visible(".scope .avatar"),
      add: visible("button"),
      settings: visible(".sidebar-bottom > button"),
      nav: el.querySelectorAll(".classic-nav button").length,
    };
  });
  assert.ok(rail.width >= 56 && rail.width <= 64, "rail " + rail.width);
  assert.equal(rail.mark, true);
  assert.equal(rail.avatar, true);
  assert.ok(rail.nav >= 8, "rail nav " + rail.nav);
  await page.getByRole("button", { name: "New studio", exact: true }).waitFor();
  await page.getByRole("button", { name: "Environment settings", exact: true }).waitFor();
  const railOrder = await page.locator(".sidebar").evaluate((el) => {
    const top = (selector) => el.querySelector(selector).getBoundingClientRect().top;
    return {
      mark: top(".mark"),
      avatar: top(".scope .avatar"),
      add: top("button[aria-label='New studio']"),
      settings: top(".sidebar-bottom > button"),
      nav: top(".classic-nav"),
    };
  });
  assert.ok(railOrder.mark < railOrder.avatar, "logo above avatar");
  assert.ok(railOrder.avatar < railOrder.add && railOrder.add < railOrder.nav, "studio add between avatar and nav");
  assert.ok(railOrder.nav < railOrder.settings, "nav above settings");
  await shot("shell-sidebar-rail");
  assert.deepEqual(errors, []);
  console.log("Sidebar smoke PASS " + JSON.stringify({ at800: { gap, aligned: at800.aligned, nav: at800.nav }, rail }) + " screenshots " + shots.join(", "));
} finally {
  await app.close();
}
