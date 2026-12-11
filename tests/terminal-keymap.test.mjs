import test from "node:test";
import assert from "node:assert/strict";
import { decideTerminalKey, handleTerminalKey, shouldToggleSidebar, terminalKeymap, terminalLayoutAction, terminalPlatform } from "../src/terminal/terminal-keymap.mjs";
function key(code, modifiers = {}) {
  return {
    type: "keydown",
    code,
    ctrlKey: !!modifiers.ctrl,
    metaKey: !!modifiers.meta,
    shiftKey: !!modifiers.shift,
    altKey: !!modifiers.alt,
    isComposing: !!modifiers.composing,
    keyCode: modifiers.keyCode,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
  };
}
test("terminal keymap ids stay explicit", () => {
  assert.deepEqual(terminalKeymap.map((item) => item.id), ["copy", "paste", "select-all", "copy-or-interrupt"]);
  assert.equal(terminalPlatform("MacIntel"), "mac");
  assert.equal(terminalPlatform("Linux x86_64"), "other");
  assert.equal(terminalPlatform("Win32"), "other");
});
test("Ctrl+C copies a selection and otherwise sends SIGINT", () => {
  const copied = [];
  const cleared = [];
  const selected = key("KeyC", { ctrl: true });
  const copiedResult = handleTerminalKey(selected, {
    platform: "other",
    hasSelection: true,
    copy: () => copied.push("copy"),
    clearSelection: () => cleared.push("clear"),
    paste() {},
    selectAll() {},
  });
  assert.equal(copiedResult, false);
  assert.equal(selected.defaultPrevented, true);
  assert.deepEqual(copied, ["copy"]);
  assert.deepEqual(cleared, ["clear"]);
  assert.deepEqual(decideTerminalKey(key("KeyC", { ctrl: true }), { platform: "other", hasSelection: false }), { action: "interrupt", passToTerminal: true, clearSelection: false });
  const interrupt = key("KeyC", { ctrl: true });
  const passed = handleTerminalKey(interrupt, { platform: "other", hasSelection: false, copy() { throw new Error("copy"); }, clearSelection() { throw new Error("clear"); } });
  assert.equal(passed, true);
  assert.equal(interrupt.defaultPrevented, false);
});
test("macOS copy, paste, and select-all use Command and leave Ctrl+C as interrupt", () => {
  assert.equal(decideTerminalKey(key("KeyC", { ctrl: true }), { platform: "mac", hasSelection: true }).action, null);
  assert.equal(decideTerminalKey(key("KeyC", { meta: true }), { platform: "mac", hasSelection: true }).action, "copy");
  assert.equal(decideTerminalKey(key("KeyC", { meta: true }), { platform: "mac", hasSelection: true }).clearSelection, false);
  assert.equal(decideTerminalKey(key("KeyV", { meta: true }), { platform: "mac" }).action, "paste");
  assert.equal(decideTerminalKey(key("KeyA", { meta: true }), { platform: "mac" }).action, "selectAll");
  assert.equal(decideTerminalKey(key("KeyA", { ctrl: true }), { platform: "other" }).action, null);
  assert.equal(decideTerminalKey(key("KeyV", { ctrl: true }), { platform: "mac" }).action, null);
});
test("Ctrl+Shift+C copies and Ctrl+V plus Ctrl+Shift+V paste on Windows and Linux", () => {
  assert.equal(decideTerminalKey(key("KeyC", { ctrl: true, shift: true }), { platform: "other", hasSelection: false }).action, "copy");
  assert.equal(decideTerminalKey(key("KeyV", { ctrl: true }), { platform: "other" }).action, "paste");
  assert.equal(decideTerminalKey(key("KeyV", { ctrl: true, shift: true }), { platform: "other" }).action, "paste");
  assert.equal(decideTerminalKey(key("KeyV", { ctrl: true, shift: true }), { platform: "mac" }).action, "paste");
  assert.equal(decideTerminalKey(key("KeyC", { ctrl: true, alt: true }), { platform: "other", hasSelection: true }).action, null);
  assert.equal(decideTerminalKey({ ...key("KeyC", { ctrl: true }), type: "keyup" }, { platform: "other", hasSelection: true }).passToTerminal, true);
  assert.equal(decideTerminalKey(key("KeyC", { ctrl: true, composing: true }), { platform: "other", hasSelection: true }).passToTerminal, true);
});
test("layout chords and the sidebar toggle do not take copy or paste", () => {
  const xterm = { tagName: "TEXTAREA", closest: (selector) => String(selector).includes(".xterm") ? {} : null };
  const plain = { tagName: "DIV", closest: () => null };
  const field = { tagName: "INPUT", closest: (selector) => String(selector).includes("input") ? {} : null };
  assert.equal(terminalLayoutAction({ key: "t", metaKey: true, target: xterm }, "mac"), "new");
  assert.equal(terminalLayoutAction({ key: "T", code: "KeyT", ctrlKey: true, shiftKey: true, target: xterm }, "other"), "new");
  assert.equal(terminalLayoutAction({ key: "D", code: "KeyD", metaKey: true, shiftKey: true, target: xterm }, "mac"), "split-down");
  assert.equal(terminalLayoutAction({ key: "E", code: "KeyE", ctrlKey: true, shiftKey: true, target: xterm }, "other"), "split-down");
  for (const platform of ["mac", "other"]) for (const letter of ["d", "w", "t", "c", "v"])
    assert.equal(terminalLayoutAction({ key: letter, code: "Key" + letter.toUpperCase(), ctrlKey: true, target: xterm }, platform), null, "plain Ctrl+" + letter + " reaches the shell on " + platform);
  assert.equal(terminalLayoutAction({ key: "b", ctrlKey: true, target: xterm }), null);
  assert.equal(terminalLayoutAction({ key: "b", ctrlKey: true, target: plain }), null);
  assert.equal(shouldToggleSidebar({ key: "b", ctrlKey: true, target: xterm }), false);
  assert.equal(shouldToggleSidebar({ key: "b", ctrlKey: true, target: field }), false);
  assert.equal(shouldToggleSidebar({ key: "b", metaKey: true, target: plain }), true);
  assert.equal(shouldToggleSidebar({ key: "t", ctrlKey: true, target: plain }), false);
});
