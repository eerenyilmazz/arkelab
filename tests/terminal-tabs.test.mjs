import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { moveId, neighbourAfterClose, orderSessions, replaceId, shellLabel, tabIcon, tabTitle, visibleSessions } from "../src/terminal/workspace/tabModel.js";
const require = createRequire(import.meta.url);
const { applySessionAppearance, applySessionOrder } = require("../electron/session-appearance.cjs");

test("visible tabs keep running terminals and pinned ones left behind by a restart", () => {
  const sessions = [
    { id: "a", projectId: "p", status: "running" },
    { id: "b", projectId: "p", status: "interrupted", pinned: true },
    { id: "c", projectId: "p", status: "exited" },
    { id: "d", projectId: "other", status: "running" },
  ];
  assert.deepEqual(visibleSessions(sessions, "p").map((session) => session.id), ["a", "b"]);
});

test("tabs follow the saved order, then start time", () => {
  const ordered = orderSessions([
    { id: "late", startedAt: "2026-01-03" },
    { id: "second", tabOrder: 1, startedAt: "2026-01-01" },
    { id: "first", tabOrder: 0, startedAt: "2026-01-02" },
    { id: "early", startedAt: "2026-01-02" },
  ]);
  assert.deepEqual(ordered.map((session) => session.id), ["first", "second", "early", "late"]);
});

test("drag, restart and close keep a predictable tab position", () => {
  assert.deepEqual(moveId(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(moveId(["a", "b", "c"], "a", "c", true), ["b", "c", "a"]);
  assert.deepEqual(moveId(["a", "b"], "a", "missing"), ["a", "b"]);
  assert.deepEqual(replaceId(["a", "b", "n"], "b", "n"), ["a", "n"]);
  assert.deepEqual(replaceId(["a"], "gone", "n"), ["a", "n"]);
  assert.equal(neighbourAfterClose(["a", "b", "c"], "b"), "c");
  assert.equal(neighbourAfterClose(["a", "b", "c"], "c"), "b");
  assert.equal(neighbourAfterClose(["a"], "a"), null);
});

test("tab labels fall back to the provider and the shell name", () => {
  assert.equal(tabTitle({ provider: "claude" }), "Claude");
  assert.equal(tabTitle({ provider: "shell", name: "  Build " }), "Build");
  assert.equal(tabIcon({ provider: "codex" }), "codex");
  assert.equal(tabIcon({ provider: "shell", icon: "agent" }), "agent");
  assert.equal(tabIcon({ provider: "shell", icon: "nope" }), "terminal");
  assert.equal(shellLabel({ provider: "shell", shell: "zsh" }), "zsh");
  assert.equal(shellLabel({ provider: "codex", shell: "zsh" }), "codex");
});

test("session appearance validates colour, icon and pin and can clear them", () => {
  const session = { id: "s" };
  applySessionAppearance(session, { color: "#E8650F", icon: "claude", pinned: true });
  assert.deepEqual(session, { id: "s", color: "#e8650f", icon: "claude", pinned: true });
  applySessionAppearance(session, { color: null, icon: null, pinned: false });
  assert.deepEqual(session, { id: "s" });
  assert.throws(() => applySessionAppearance(session, { color: "red" }), /color/);
  assert.throws(() => applySessionAppearance(session, { icon: "<svg>" }), /icon/i);
  assert.throws(() => applySessionAppearance(session, { pinned: "yes" }), /pin/);
  assert.throws(() => applySessionAppearance(undefined, {}), /not found/);
  const sessions = [{ id: "a" }, { id: "b" }];
  applySessionOrder(sessions, ["b", "a", "ghost"]);
  assert.deepEqual(sessions, [{ id: "a", tabOrder: 1 }, { id: "b", tabOrder: 0 }]);
  assert.throws(() => applySessionOrder(sessions, "a"), /order/);
});

test("a click on the prompt line becomes arrow keys, other rows are ignored", async () => {
  const { cursorMoveSequence } = await import("../src/terminal/mouse.mjs");
  const lines = [
    { isWrapped: false, text: "old output" },
    { isWrapped: false, text: "$ git commit -m hello wor" },
    { isWrapped: true, text: "ld" },
  ];
  const buffer = { type: "normal", baseY: 0, cursorY: 2, cursorX: 2, getLine: (row) => lines[row] && { isWrapped: lines[row].isWrapped, translateToString: () => lines[row].text } };
  assert.equal(cursorMoveSequence(buffer, { row: 1, col: 2 }, 25), "\x1b[D".repeat(25));
  assert.equal(cursorMoveSequence(buffer, { row: 2, col: 0 }, 25, true), "\x1bOD".repeat(2));
  assert.equal(cursorMoveSequence(buffer, { row: 2, col: 20 }, 25), "", "clicking past the typed text keeps the cursor at the end");
  assert.equal(cursorMoveSequence(buffer, { row: 0, col: 3 }, 25), "");
  assert.equal(cursorMoveSequence({ ...buffer, type: "alternate" }, { row: 2, col: 0 }, 25), "");
});

test("dragging a tab onto a pane edge splits it, the centre swaps it, and closed panes collapse", async () => {
  const { leaf, placeInTree, reconcileTree, removeLeaf, setTreeRatio, treeLeaves, dropZone, validTree } = await import("../src/terminal/workspace/tabModel.js");
  let tree = placeInTree(leaf("a"), "b", "a", "right");
  assert.deepEqual(tree, { type: "split", dir: "row", ratio: 0.5, a: leaf("a"), b: leaf("b") });
  tree = placeInTree(tree, "c", "b", "top");
  assert.deepEqual(treeLeaves(tree), ["a", "c", "b"]);
  assert.equal(tree.b.dir, "column");
  tree = placeInTree(tree, "a", "b", "center");
  assert.deepEqual(treeLeaves(tree), ["c", "a"], "moving a visible terminal removes it from its old pane");
  assert.deepEqual(removeLeaf(tree, "c"), leaf("a"));
  assert.deepEqual(treeLeaves(reconcileTree(tree, ["a", "z"], "a")), ["a"]);
  assert.deepEqual(reconcileTree(null, ["z"], null), leaf("z"));
  assert.equal(setTreeRatio(placeInTree(leaf("a"), "b", "a", "left"), [], 0.99).ratio, 0.88);
  assert.equal(validTree({ type: "split", dir: "row", ratio: 0.5, a: leaf("a"), b: { type: "x" } }), false);
  assert.equal(dropZone(5, 50, 100, 100), "left");
  assert.equal(dropZone(50, 95, 100, 100), "bottom");
  assert.equal(dropZone(50, 50, 100, 100), "center");
});

test("pasted file paths are quoted for the shell of each platform", async () => {
  const { quoteTerminalPath } = await import("../src/terminal/clipboard.mjs");
  assert.equal(quoteTerminalPath("/tmp/paste-1.png", "mac"), "/tmp/paste-1.png");
  assert.equal(quoteTerminalPath("/Users/a b/it's.png", "mac"), "'/Users/a b/it'\\''s.png'");
  assert.equal(quoteTerminalPath("C:\\Users\\ayaz\\AppData\\Local\\Temp\\p.png", "windows"), "C:\\Users\\ayaz\\AppData\\Local\\Temp\\p.png");
  assert.equal(quoteTerminalPath("C:\\Users\\Ayaz Bey\\p.png", "windows"), '"C:\\Users\\Ayaz Bey\\p.png"');
});

test("the login shell PATH is merged ahead of launchd's short PATH without duplicates", () => {
  const { mergePath } = require("../electron/shell-path.cjs");
  assert.equal(mergePath("C:\\Windows;C:\\Tools", "C:\\Node;C:\\Windows", ";"), "C:\\Node;C:\\Windows;C:\\Tools");
  assert.equal(mergePath("/usr/bin:/bin", "/opt/homebrew/bin:/Users/a/.local/bin:/usr/bin", ":"), "/opt/homebrew/bin:/Users/a/.local/bin:/usr/bin:/bin");
});

test("tabs get the provider's brand colour until the user picks one, and agent session markers never reach terminals", async () => {
  const { tabColor, PROVIDER_COLORS } = await import("../src/terminal/workspace/tabModel.js");
  assert.equal(tabColor({ provider: "claude" }), PROVIDER_COLORS.claude);
  assert.equal(tabColor({ provider: "codex", color: "#123456" }), "#123456");
  assert.equal(tabColor({ provider: "shell" }), null);
  const { stripInheritedAgentSession } = require("../electron/agent-env.cjs");
  const env = {
    PATH: "/bin", HOME: "/h", CLAUDECODE: "1", CLAUDE_CODE_CHILD_SESSION: "1",
    CLAUDE_CODE_MESSAGING_TOKEN: "t", CLAUDE_CODE_USE_BEDROCK: "1", AI_AGENT: "claude",
    ARKELAB_TOKEN: "old-grant", ARKELAB_PROJECT_ID: "old-project", ARKELAB_DATA_DIR: "/data",
  };
  stripInheritedAgentSession(env);
  assert.deepEqual(env, { PATH: "/bin", HOME: "/h", CLAUDE_CODE_USE_BEDROCK: "1", ARKELAB_DATA_DIR: "/data" }, "user settings stay, session markers and tokens go");
  const { platformFonts, fontPlatform } = await import("../src/terminal/themes.mjs");
  assert.equal(fontPlatform("Win32"), "windows");
  assert.equal(fontPlatform("MacIntel"), "mac");
  assert.equal(platformFonts("windows").includes("menlo"), false);
  assert.deepEqual(platformFonts("windows", "menlo").at(-1), "menlo", "a saved font stays selectable");
});
