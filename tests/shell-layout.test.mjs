import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import {
  SHELL_DRAWER_BELOW,
  SHELL_RAIL_BELOW,
  SHELL_RAIL_WIDTH,
  SHELL_STACK_BELOW,
  SHELL_TOGGLE_KEY,
  contentStacks,
  presentSidebar,
  shellMode,
} from "../src/shell/shell-layout.mjs";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");

test("shell width crosses the rail and drawer breakpoints", () => {
  assert.equal(SHELL_RAIL_BELOW, 1100);
  assert.equal(SHELL_DRAWER_BELOW, 760);
  assert.equal(SHELL_RAIL_WIDTH, 60);
  assert.equal(SHELL_TOGGLE_KEY, "b");
  assert.equal(shellMode(1600), "expanded");
  assert.equal(shellMode(1100), "expanded");
  assert.equal(shellMode(1099), "rail");
  assert.equal(shellMode(760), "rail");
  assert.equal(shellMode(759), "drawer");
  assert.equal(shellMode(700), "drawer");
  assert.equal(shellMode(Number.NaN), "expanded");
});

test("wide windows keep the saved collapse and narrow windows collapse without rewriting it", () => {
  assert.deepEqual(presentSidebar({ width: 1600, preferenceCollapsed: false }), {
    mode: "expanded",
    collapsed: false,
    overlay: false,
    rail: false,
  });
  assert.equal(presentSidebar({ width: 1600, preferenceCollapsed: true }).collapsed, true);
  assert.equal(presentSidebar({ width: 1600, preferenceCollapsed: true }).rail, true);
  const rail = presentSidebar({ width: 1000, preferenceCollapsed: false });
  assert.equal(rail.mode, "rail");
  assert.equal(rail.collapsed, true);
  assert.equal(rail.overlay, false);
  const opened = presentSidebar({
    width: 1000,
    preferenceCollapsed: false,
    manual: { mode: "rail", open: true },
  });
  assert.equal(opened.collapsed, false);
  assert.equal(presentSidebar({ width: 1600, preferenceCollapsed: false, manual: { mode: "rail", open: true } }).collapsed, false);
  const drawer = presentSidebar({ width: 700, preferenceCollapsed: false });
  assert.equal(drawer.mode, "drawer");
  assert.equal(drawer.overlay, true);
  assert.equal(drawer.collapsed, true);
  assert.equal(drawer.rail, false);
  const shown = presentSidebar({
    width: 700,
    preferenceCollapsed: true,
    manual: { mode: "drawer", open: true },
  });
  assert.equal(shown.collapsed, false);
  assert.equal(shown.overlay, true);
});

test("content columns stack from the content width, not only the window width", () => {
  assert.equal(SHELL_STACK_BELOW, 720);
  assert.equal(contentStacks(719), true);
  assert.equal(contentStacks(720), false);
  assert.equal(contentStacks(1200), false);
  assert.equal(contentStacks(0), true);
});

test("sidebar collapse is a local preference and stays out of signed workspace layouts", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-shell-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-shell-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const file = path.join(root, "state.json");
  const services = new Services(file);
  const workspaceId = "default";
  services.preferences({ sidebarCollapsed: true });
  assert.equal(services.data.preferences.sidebarCollapsed, true);
  assert.equal(services.data.preferences.inspector, false);
  const reloaded = new Services(file);
  assert.equal(reloaded.data.preferences.sidebarCollapsed, true);
  reloaded.preferences({ sidebarCollapsed: false });
  assert.equal(new Services(file).data.preferences.sidebarCollapsed, false);
  assert.throws(() => services.preferences({ sidebarCollapsed: "yes" }), /sidebar/i);
  assert.equal(new Services(file).data.preferences.sidebarCollapsed, false);
  assert.throws(() => services.layoutSave(workspaceId, { sidebarCollapsed: true }), /layout/);
  services.data.preferences.layouts = {
    [workspaceId]: { inspector: false, dock: "right", sidebarCollapsed: true },
  };
});

test("zoom chords follow Ctrl on Linux and Cmd on macOS without taking terminal copy", () => {
  const { zoomCommand } = require("../electron/application-menu.cjs");
  assert.equal(zoomCommand({ type: "keyDown", key: "=", code: "Equal", control: true, shift: true }, "linux"), "in");
  assert.equal(zoomCommand({ type: "keyDown", key: "-", code: "Minus", control: true }, "linux"), "out");
  assert.equal(zoomCommand({ type: "keyDown", key: "0", code: "Digit0", control: true }, "linux"), "reset");
  assert.equal(zoomCommand({ type: "keyDown", key: "=", code: "Equal", meta: true, shift: true }, "darwin"), "in");
  assert.equal(zoomCommand({ type: "keyDown", key: "=", code: "Equal", control: true, shift: true }, "darwin"), null);
  assert.equal(zoomCommand({ type: "keyDown", key: "c", code: "KeyC", control: true }, "linux"), null);
  assert.equal(zoomCommand({ type: "keyDown", key: "b", code: "KeyB", control: true }, "linux"), null);
  assert.equal(zoomCommand({ type: "keyDown", key: "=", code: "Equal", control: true, alt: true }, "linux"), null);
});
