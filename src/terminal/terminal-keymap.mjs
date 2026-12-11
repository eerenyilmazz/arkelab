const MODIFIERS = ["ctrl", "meta", "shift", "alt"];
function modifiersMatch(event, required) {
  return MODIFIERS.every((name) => !!event[`${name}Key`] === required.includes(name));
}
function isKeydown(event, code) {
  return !!event && event.type === "keydown" && event.code === code && !event.isComposing && event.keyCode !== 229;
}
export const terminalKeymap = [
  {
    id: "copy",
    action: "copy",
    match: (event, platform) => isKeydown(event, "KeyC") && ((platform === "mac" && modifiersMatch(event, ["meta"])) || modifiersMatch(event, ["ctrl", "shift"])),
  },
  {
    id: "paste",
    action: "paste",
    match: (event, platform) => isKeydown(event, "KeyV") && ((platform === "mac" && modifiersMatch(event, ["meta"])) || modifiersMatch(event, ["ctrl", "shift"]) || (platform !== "mac" && modifiersMatch(event, ["ctrl"]))),
  },
  {
    id: "select-all",
    action: "selectAll",
    match: (event, platform) => platform === "mac" && isKeydown(event, "KeyA") && modifiersMatch(event, ["meta"]),
  },
  {
    id: "copy-or-interrupt",
    action: "copyOrInterrupt",
    match: (event, platform) => platform !== "mac" && isKeydown(event, "KeyC") && modifiersMatch(event, ["ctrl"]),
  },
];
export function terminalPlatform(value = globalThis.navigator?.platform ?? "") {
  return /mac|iphone|ipad|ipod/i.test(String(value)) ? "mac" : "other";
}
export function decideTerminalKey(event, { platform = "other", hasSelection = false } = {}) {
  const binding = terminalKeymap.find((item) => item.match(event, platform));
  if (!binding) return { action: null, passToTerminal: true, clearSelection: false };
  if (binding.action === "copyOrInterrupt") {
    if (hasSelection) return { action: "copy", passToTerminal: false, clearSelection: true };
    return { action: "interrupt", passToTerminal: true, clearSelection: false };
  }
  return { action: binding.action, passToTerminal: false, clearSelection: false };
}
export function layoutTargetAllowed(target) {
  if (!target || typeof target !== "object") return true;
  if (typeof target.closest === "function" && target.closest(".xterm")) return true;
  const tag = target.tagName;
  return tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && target.isContentEditable !== true;
}
// Layout chords never steal plain Ctrl keys from the shell (Ctrl+D is EOF, Ctrl+W deletes a word, Ctrl+T transposes).
// macOS uses Cmd; Windows and Linux use Ctrl+Shift like Windows Terminal and VS Code.
export function terminalLayoutAction(event, platform = terminalPlatform()) {
  if (!event || event.altKey || !layoutTargetAllowed(event.target)) return null;
  if (event.key === "Tab" && event.ctrlKey && !event.metaKey) return event.shiftKey ? "cycle-previous" : "cycle-next";
  if (event.repeat) return null;
  const code = typeof event.code === "string" ? event.code : "";
  const letter = /^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : typeof event.key === "string" && event.key.length === 1 ? event.key.toLowerCase() : "";
  const digit = /^Digit[1-9]$/.test(code) ? Number(code.slice(5)) : /^[1-9]$/.test(event.key) ? Number(event.key) : 0;
  if (platform === "mac") {
    if (!event.metaKey || event.ctrlKey) return null;
    if (letter === "t" && !event.shiftKey) return "new";
    if (letter === "d") return event.shiftKey ? "split-down" : "split-right";
    if (letter === "w" && !event.shiftKey) return "close";
    if (digit && !event.shiftKey) return { type: "jump", index: digit - 1 };
    return null;
  }
  if (!event.ctrlKey || !event.shiftKey || event.metaKey) return null;
  if (letter === "t") return "new";
  if (letter === "d") return "split-right";
  if (letter === "e") return "split-down";
  if (letter === "w") return "close";
  if (digit) return { type: "jump", index: digit - 1 };
  return null;
}
export function layoutShortcutLabel(action, platform = terminalPlatform()) {
  const mac = { new: "⌘T", close: "⌘W", "split-right": "⌘D", "split-down": "⇧⌘D" };
  const other = { new: "Ctrl+Shift+T", close: "Ctrl+Shift+W", "split-right": "Ctrl+Shift+D", "split-down": "Ctrl+Shift+E" };
  return (platform === "mac" ? mac : other)[action] || "";
}
export function shouldToggleSidebar(event) {
  if (!event || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return false;
  if (String(event.key || "").toLowerCase() !== "b" || event.repeat) return false;
  const target = event.target;
  if (target && typeof target.closest === "function" && target.closest(".xterm, input, textarea, select, [contenteditable='true']")) return false;
  return true;
}
export function handleTerminalKey(event, context) {
  const decision = decideTerminalKey(event, context);
  if (decision.passToTerminal) return true;
  event.preventDefault?.();
  if (decision.action === "copy") {
    context.copy();
    if (decision.clearSelection) context.clearSelection();
  } else if (decision.action === "paste") context.paste();
  else if (decision.action === "selectAll") context.selectAll();
  return false;
}
