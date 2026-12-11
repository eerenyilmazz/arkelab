import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import {
  MAX_TERMINALS,
  mapLayoutToSessions,
  mergeProjectLayout,
  projectLayoutDocument,
  stripLegacyTerminalLayout,
} from "../src/terminal/workspace/layoutPersistence.js";
import { createTerminalCache } from "../src/terminal/workspace/terminalCache.js";
import {
  createResizeDebouncedCall,
  shouldFit,
} from "../src/terminal/workspace/resizeDebounce.js";
import {
  panelIdsForJump,
  terminalShortcut,
} from "../src/terminal/workspace/terminalShortcuts.js";

const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const {
  assertSharedWorkspaceValues,
  preserveLocalTerminalLayout,
} = require("../electron/layouts.cjs");
const limits = require("../electron/terminal-limits.cjs");

function host() {
  return {
    className: "",
    dataset: {},
    parentElement: null,
    style: {},
    appendChild(child) {
      if (child.parentElement && child.parentElement !== this)
        child.parentElement.removeChild(child);
      child.parentElement = this;
    },
    removeChild(child) {
      if (child.parentElement === this) child.parentElement = null;
    },
    remove() {
      this.parentElement?.removeChild(this);
    },
  };
}

function layoutDocument() {
  return {
    grid: {
      root: {
        type: "branch",
        data: [
          {
            type: "leaf",
            data: { id: "g1", views: ["a", "dead"], activeView: "dead" },
          },
          {
            type: "branch",
            data: [
              { type: "leaf", data: { id: "g2", views: ["b"], activeView: "b" } },
              {
                type: "leaf",
                data: { id: "gone", views: ["missing"], activeView: "missing" },
              },
            ],
          },
        ],
      },
      width: 1000,
      height: 700,
      orientation: "HORIZONTAL",
    },
    panels: {
      a: { id: "a", contentComponent: "old", title: "A" },
      b: { id: "b", title: "B", tabComponent: "terminalTab" },
      dead: { id: "dead", title: "D" },
      missing: { id: "missing", title: "M" },
    },
    activeGroup: "gone",
  };
}

function savedTerminalLayout(panelCount = 1) {
  const panels = {};
  for (let index = 0; index < panelCount; index += 1)
    panels["s" + index] = { id: "s" + index, title: "T" + index };
  return {
    version: 1,
    projects: {
      p1: {
        grid: { root: { type: "leaf", data: { id: "g", views: ["s0"] } } },
        panels,
      },
    },
  };
}

test("layout mapping drops closed sessions, repairs the grid and forces the live renderer", () => {
  const mapped = mapLayoutToSessions(layoutDocument(), ["a", "b", "extra"]);
  assert.deepEqual(Object.keys(mapped.panels).sort(), ["a", "b"]);
  assert.equal(mapped.panels.a.contentComponent, "terminal");
  assert.equal(mapped.panels.a.renderer, "always");
  assert.equal(mapped.panels.a.tabComponent, "terminalTab");
  assert.equal(mapped.panels.b.tabComponent, "terminalTab");
  assert.equal(mapped.grid.root.type, "branch");
  assert.equal(mapped.grid.root.data.length, 2);
  assert.equal(mapped.grid.root.data[0].data.activeView, "a");
  assert.deepEqual(mapped.grid.root.data[0].data.views, ["a"]);
  assert.equal(mapped.grid.root.data[1].type, "leaf");
  assert.equal(mapped.grid.root.data[1].data.id, "g2");
  assert.equal(mapped.activeGroup, "g1");
  assert.equal(mapLayoutToSessions(layoutDocument(), ["extra"]), null);
  assert.equal(mapLayoutToSessions({ panels: {} }, ["a"]), null);
});

test("project layout documents stay isolated and legacy split keys leave only with a terminal layout", () => {
  const stored = mergeProjectLayout(
    { version: 1, projects: { other: { grid: {}, panels: { z: {} } } } },
    "p1",
    { grid: { root: {} }, panels: { a: {} } },
  );
  assert.equal(stored.version, 1);
  assert.ok(stored.projects.other.panels.z);
  assert.deepEqual(projectLayoutDocument(stored, "p1").panels, { a: {} });
  assert.equal(projectLayoutDocument(stored, "missing"), undefined);
  const raw = { grid: { root: {} }, panels: { a: { id: "a" } } };
  assert.equal(projectLayoutDocument(raw, "any"), raw);
  const legacy = stripLegacyTerminalLayout({
    terminalLayout: stored,
    splitRatio: 60,
    splitDirection: "horizontal",
    terminalSplit: true,
    dock: "right",
  });
  assert.equal(legacy.splitRatio, undefined);
  assert.equal(legacy.splitDirection, undefined);
  assert.equal(legacy.terminalSplit, undefined);
  assert.equal(legacy.dock, "right");
  assert.equal(
    stripLegacyTerminalLayout({ splitRatio: 60, dock: "bottom" }).splitRatio,
    60,
  );
});

test("terminal cache creates an instance once and reparents it", () => {
  const cache = createTerminalCache({ createHost: host });
  const first = host();
  const second = host();
  let created = 0;
  const disposed = [];
  const open = (container) =>
    cache.attach({
      sessionId: "s1",
      container,
      createTerminal: (_id, element) => {
        created += 1;
        element.dataset.ready = "yes";
        return { dispose: () => disposed.push("s1") };
      },
    });
  const attached = open(first);
  assert.equal(created, 1);
  assert.equal(attached.created, true);
  assert.equal(cache.has("s1"), true);
  const moved = open(second);
  assert.equal(created, 1);
  assert.equal(moved.created, false);
  attached.release();
  assert.equal(cache.has("s1"), true);
  moved.release();
  assert.equal(cache.has("s1"), true);
  cache.retain(["s1", "other"]);
  assert.equal(cache.size(), 1);
  cache.retain([]);
  assert.equal(cache.size(), 0);
  assert.deepEqual(disposed, ["s1"]);
});

test("dock visibility is forwarded to the cached terminal", () => {
  const cache = createTerminalCache({ createHost: host });
  const container = host();
  const seen = [];
  let element;
  cache.attach({
    sessionId: "s1",
    container,
    createTerminal: (_id, created) => {
      element = created;
      created.__arkeSetPanelVisible = (visible) => seen.push(visible);
      return {};
    },
  });
  assert.equal(cache.setVisible("s1", false), true);
  assert.equal(cache.setVisible("missing", true), false);
  assert.equal(element.dataset.panelVisible, "false");
  assert.deepEqual(seen, [false]);
  cache.setVisible("s1", true);
  assert.equal(element.dataset.panelVisible, "true");
  assert.deepEqual(seen, [false, true]);
});

test("pty resize is coalesced after a frame and a short delay", () => {
  assert.equal(shouldFit(2, 2), true);
  assert.equal(shouldFit(1, 40), false);
  assert.equal(shouldFit(Number.NaN, 10), false);
  const frames = [];
  const timers = [];
  const calls = [];
  const wrapped = createResizeDebouncedCall(
    (action, args, background) => {
      calls.push({ action, args, background });
      return "sent";
    },
    {
      delayMs: 50,
      requestFrame: (fn) => {
        frames.push(fn);
        return frames.length;
      },
      cancelFrame() {},
      schedule: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      clear() {},
    },
  );
  assert.equal(wrapped("terminal:write", { id: "s1", data: "a" }), "sent");
  wrapped("terminal:resize", { id: "s1", cols: 20, rows: 5 });
  wrapped("terminal:resize", { id: "s1", cols: 80, rows: 24 }, true);
  wrapped("terminal:resize", { id: "s2", cols: 40, rows: 10 });
  assert.equal(calls.length, 1);
  assert.equal(frames.length, 2);
  frames[0]();
  frames[1]();
  assert.equal(timers.length, 2);
  timers[0]();
  timers[1]();
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1].args, { id: "s1", cols: 80, rows: 24 });
  assert.equal(calls[1].background, true);
  assert.deepEqual(calls[2].args, { id: "s2", cols: 40, rows: 10 });
  wrapped("terminal:resize", { id: "s3", cols: 3, rows: 3 });
  wrapped.cancel();
  assert.equal(wrapped.pendingCount(), 0);
});

test("workspace shortcuts stay on the terminal chord and ignore everything else", () => {
  const xterm = {
    tagName: "TEXTAREA",
    closest: (selector) => (selector === ".xterm" ? {} : null),
  };
  const field = { tagName: "INPUT", closest: () => null };
  const mac = (event) => terminalShortcut({ target: xterm, ...event }, "mac");
  const other = (event) => terminalShortcut({ target: xterm, ...event }, "other");
  assert.equal(mac({ key: "t", metaKey: true }), "new");
  assert.equal(other({ key: "T", code: "KeyT", ctrlKey: true, shiftKey: true }), "new");
  assert.equal(mac({ key: "d", metaKey: true }), "split-right");
  assert.equal(mac({ key: "D", metaKey: true, shiftKey: true }), "split-down");
  assert.equal(other({ key: "D", code: "KeyD", ctrlKey: true, shiftKey: true }), "split-right");
  assert.equal(other({ key: "E", code: "KeyE", ctrlKey: true, shiftKey: true }), "split-down");
  assert.equal(mac({ key: "w", metaKey: true }), "close");
  assert.equal(other({ key: "W", code: "KeyW", ctrlKey: true, shiftKey: true }), "close");
  assert.equal(mac({ key: "t", ctrlKey: true }), null, "Ctrl+T transposes in the shell on macOS");
  assert.equal(other({ key: "d", code: "KeyD", ctrlKey: true }), null, "Ctrl+D is EOF on Windows and Linux");
  assert.equal(other({ key: "w", code: "KeyW", ctrlKey: true }), null);
  assert.equal(mac({ key: "Tab", ctrlKey: true }), "cycle-next");
  assert.equal(other({ key: "Tab", ctrlKey: true, shiftKey: true, repeat: true }), "cycle-previous");
  assert.equal(mac({ key: "Tab", metaKey: true }), null);
  assert.equal(mac({ key: "t", metaKey: true, repeat: true }), null);
  assert.equal(mac({ key: "t", metaKey: true, altKey: true }), null);
  assert.equal(mac({ key: "t", ctrlKey: true, metaKey: true }), null);
  assert.equal(terminalShortcut({ key: "t", metaKey: true, target: field }, "mac"), null);
  assert.deepEqual(mac({ key: "3", code: "Digit3", metaKey: true }), { type: "jump", index: 2 });
  assert.deepEqual(other({ key: "#", code: "Digit3", ctrlKey: true, shiftKey: true }), { type: "jump", index: 2 });
  assert.deepEqual(
    panelIdsForJump([
      { panels: [{ id: "a" }, { id: "b" }] },
      { panels: [{}, { id: "c" }] },
    ]),
    ["a", "b", "c"],
  );
});

test("terminal layout is a local workspace preference and stays out of profile sync", (t) => {
  assert.equal(MAX_TERMINALS, limits.MAX_TERMINALS);
  assert.equal(MAX_TERMINALS, 32);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-terminal-layout-"));
  const services = new Services(path.join(root, "state.json"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const terminalLayout = savedTerminalLayout(2);
  services.layoutSave("default", {
    dock: "bottom",
    width: 300,
    splitRatio: 60,
    splitDirection: "vertical",
    terminalSplit: true,
    terminalLayout,
  });
  const stored = new Services(services.file).data.preferences.layouts.default;
  assert.deepEqual(stored.terminalLayout, terminalLayout);
  assert.equal(stored.splitRatio, undefined);
  assert.equal(stored.splitDirection, undefined);
  assert.equal(stored.terminalSplit, undefined);
  assert.equal(stored.dock, "bottom");
  services.layoutSave("default", { splitRatio: 55 });
  assert.equal(
    new Services(services.file).data.preferences.layouts.default.splitRatio,
    undefined,
  );
  const fresh = new Services(path.join(root, "legacy.json"));
  fresh.layoutSave("default", { splitRatio: 60 });
  assert.equal(
    new Services(fresh.file).data.preferences.layouts.default.splitRatio,
    60,
  );
  assert.throws(() => services.layoutSave("missing", { dock: "right" }));
  assert.throws(() => services.layoutSave("default", { width: 999 }));
  assert.throws(() =>
    services.layoutSave("default", {
      terminalLayout: { version: 2, projects: {} },
    }),
  );
  assert.throws(() =>
    services.layoutSave("default", { terminalLayout: savedTerminalLayout(33) }),
  );
  assert.throws(
    () => assertSharedWorkspaceValues({ dock: "right", terminalLayout }),
    /Invalid view layout/,
  );
  const kept = preserveLocalTerminalLayout(
    { dock: "right", terminalLayout, splitRatio: 40 },
    { dock: "bottom", width: 280, terminalLayout: savedTerminalLayout(1) },
  );
  assert.equal(kept.dock, "bottom");
  assert.equal(kept.width, 280);
  assert.equal(kept.terminalLayout, terminalLayout);
  assert.equal(
    preserveLocalTerminalLayout({ dock: "right" }, { terminalLayout, dock: "bottom" })
      .terminalLayout,
    undefined,
  );
  const main = fs.readFileSync(
    path.join(process.cwd(), "electron/main.cjs"),
    "utf8",
  );
  assert.match(main, /programmatic agent is open/);
  assert.doesNotMatch(main, /agent is already open/, "interactive agent terminals may share a folder");
  assert.match(main, /terminal-limits\.cjs/);
});
