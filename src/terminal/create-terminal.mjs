import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebglAddon } from "@xterm/addon-webgl";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { ClipboardAddon, Base64 } from "@xterm/addon-clipboard";
import { createOsc52Provider, pasteTerminalText, quoteTerminalPath, readTerminalClipboard, readTerminalClipboardPath, writeTerminalClipboard } from "./clipboard.mjs";
import { handleTerminalKey, terminalPlatform } from "./terminal-keymap.mjs";
import { coerceMacShiftSelection, cursorMoveSequence } from "./mouse.mjs";
import { readTerminalSettings } from "./terminal-settings.mjs";
import { TERMINAL_FONT_FAMILY, TERMINAL_MINIMUM_CONTRAST_RATIO, searchDecorations, themeById } from "./themes.mjs";
import { MAX_WEBGL_TERMINALS, canUseWebglRenderer, claimWebglSlot, elementHasTransform, isSoftwareWebglRenderer, releaseWebglSlot, terminalSurfaceVisible } from "./webgl-budget.mjs";
const webglSlots = new Set();
const webglWaiters = new Set();
let webglSequence = 0;
let softwareWebgl;
function detectSoftwareWebgl() {
  if (softwareWebgl !== undefined) return softwareWebgl;
  softwareWebgl = false;
  const canvas = globalThis.document?.createElement?.("canvas");
  if (!canvas) return softwareWebgl;
  try {
    const gl = canvas.getContext("webgl", { failIfMajorPerformanceCaveat: true });
    if (!gl) {
      softwareWebgl = true;
      return softwareWebgl;
    }
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
    softwareWebgl = isSoftwareWebglRenderer(name);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    softwareWebgl = true;
  }
  return softwareWebgl;
}
function notifyWebglWaiters() {
  for (const waiter of [...webglWaiters]) waiter();
}
function mountWebgl(term, onLoss) {
  let addon;
  let disposed = false;
  try {
    addon = new WebglAddon(false);
    const subscription = addon.onContextLoss(() => {
      if (disposed) return;
      disposed = true;
      subscription.dispose();
      try { addon.dispose(); } catch { /* context already gone */ }
      onLoss();
    });
    term.loadAddon(addon);
    if (disposed) return null;
    return {
      dispose() {
        if (disposed) return;
        disposed = true;
        subscription.dispose();
        try { addon.dispose(); } catch { /* renderer already released */ }
      },
    };
  } catch {
    disposed = true;
    try { addon?.dispose(); } catch { /* already unusable */ }
    return null;
  }
}
export function createTerminal(options) {
  const settingsOf = () => readTerminalSettings(options.getSettings?.() ?? options.settings);
  const initial = settingsOf();
  const terminalTheme = (settings) => {
    const theme = themeById(settings.theme, options.accent);
    return options.provider === "codex" ? { ...theme, background: `${theme.background}00` } : theme;
  };
  const platform = options.platform ?? terminalPlatform();
  const reduceMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  const term = new Terminal({
    allowProposedApi: true,
    allowTransparency: options.provider === "codex",
    fontFamily: initial.fontFamily,
    fontSize: initial.fontSize,
    cursorBlink: !reduceMotion,
    scrollback: 3000,
    theme: terminalTheme(initial),
    minimumContrastRatio: initial.minimumContrastRatio,
    macOptionClickForcesSelection: true,
    macOptionIsMeta: initial.macOptionIsMeta,
    rightClickSelectsWord: true,
    altClickMovesCursor: true,
  });
  const fit = new FitAddon();
  const search = new SearchAddon();
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";
  term.loadAddon(fit);
  term.loadAddon(search);
  term.loadAddon(new WebLinksAddon((event, uri) => {
    event.preventDefault();
    void options.call?.("terminal:open-url", { url: uri });
  }));
  term.loadAddon(new ClipboardAddon(new Base64(), createOsc52Provider((text) => writeTerminalClipboard(options.call, text))));
  term.open(options.host);
  const slotId = `terminal-${++webglSequence}`;
  let webgl = null;
  let slotHeld = false;
  let contextLost = false;
  let activeQuery = "";
  let disposed = false;
  const releaseSlot = () => {
    if (!slotHeld) return;
    slotHeld = false;
    releaseWebglSlot(webglSlots, slotId);
    notifyWebglWaiters();
  };
  const detachWebgl = () => {
    webgl?.dispose();
    webgl = null;
    releaseSlot();
    if (options.host) options.host.dataset.renderer = "dom";
  };
  const syncRenderer = () => {
    if (disposed) return;
    const transformed = elementHasTransform(options.host, (node) => getComputedStyle(node).transform);
    const useWebgl = canUseWebglRenderer({ appearance: options.appearance, transformed, visible: options.host?.dataset.visible === "true", contextLost, software: detectSoftwareWebgl() });
    if (!useWebgl) {
      detachWebgl();
      return;
    }
    if (webgl) return;
    if (!claimWebglSlot(webglSlots, slotId, MAX_WEBGL_TERMINALS)) {
      if (options.host) options.host.dataset.renderer = "dom";
      return;
    }
    slotHeld = true;
    webgl = mountWebgl(term, () => {
      contextLost = true;
      webgl = null;
      releaseSlot();
      if (options.host) options.host.dataset.renderer = "dom";
    });
    if (!webgl) {
      releaseSlot();
      if (options.host) options.host.dataset.renderer = "dom";
      return;
    }
    if (options.host) options.host.dataset.renderer = "webgl";
  };
  webglWaiters.add(syncRenderer);
  let observedVisible = false;
  let panelVisible = true;
  const publishVisible = () => {
    if (!options.host || disposed) return;
    options.host.dataset.panelVisible = panelVisible ? "true" : "false";
    options.host.dataset.visible = terminalSurfaceVisible(observedVisible, panelVisible) ? "true" : "false";
    syncRenderer();
  };
  const setVisible = (visible) => {
    observedVisible = visible === true;
    publishVisible();
  };
  const setPanelVisible = (visible) => {
    panelVisible = visible !== false;
    publishVisible();
  };
  const observer = new IntersectionObserver((entries) => {
    setVisible(entries.some((entry) => entry.isIntersecting && entry.intersectionRatio > 0));
  }, { threshold: [0, 0.01] });
  observer.observe(options.host);
  setVisible(options.host.getBoundingClientRect().height > 1 && options.host.getBoundingClientRect().width > 1);
  let pressed = null;
  const onMouseDown = (event) => {
    pressed = event.button === 0 && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey ? { x: event.clientX, y: event.clientY } : null;
    coerceMacShiftSelection(event, platform);
  };
  // A plain click (no drag, no selection) on the prompt line moves the line editor cursor there.
  const onMouseUp = (event) => {
    const start = pressed;
    pressed = null;
    if (!start || event.button !== 0 || Math.abs(event.clientX - start.x) > 3 || Math.abs(event.clientY - start.y) > 3) return;
    if (term.hasSelection() || term.modes.mouseTrackingMode !== "none") return;
    const screen = options.host.querySelector(".xterm-screen");
    const box = screen?.getBoundingClientRect();
    if (!box || box.width < 2 || box.height < 2) return;
    const col = Math.floor(((event.clientX - box.left) / box.width) * term.cols);
    const row = Math.floor(((event.clientY - box.top) / box.height) * term.rows);
    if (col < 0 || row < 0 || col >= term.cols || row >= term.rows) return;
    const buffer = term.buffer.active;
    const sequence = cursorMoveSequence(buffer, { row: buffer.viewportY + row, col }, term.cols, term.modes.applicationCursorKeysMode);
    if (sequence) term.input(sequence, true);
  };
  options.host.addEventListener("mousedown", onMouseDown, true);
  options.host.addEventListener("mouseup", onMouseUp, true);
  const applySettings = (value) => {
    if (disposed) return;
    const settings = readTerminalSettings(value);
    const theme = terminalTheme(settings);
    term.options.fontFamily = settings.fontFamily;
    term.options.fontSize = settings.fontSize;
    term.options.theme = theme;
    const viewport = options.host?.querySelector?.(".xterm-viewport");
    if (viewport) viewport.style.backgroundColor = theme.background;
    term.options.minimumContrastRatio = settings.minimumContrastRatio;
    term.options.macOptionIsMeta = settings.macOptionIsMeta;
    term.options.macOptionClickForcesSelection = true;
    term.options.rightClickSelectsWord = true;
    term.options.altClickMovesCursor = true;
    runtime.refit?.();
  };
  const decorations = () => searchDecorations(themeById(settingsOf().theme, options.accent));
  const find = (direction, query) => {
    if (!query) {
      search.clearDecorations();
      activeQuery = "";
      return false;
    }
    if (query !== activeQuery) {
      search.clearDecorations();
      activeQuery = query;
    }
    const searchOptions = { caseSensitive: false, decorations: decorations() };
    return direction === "previous" ? search.findPrevious(query, searchOptions) : search.findNext(query, searchOptions);
  };
  const results = search.onDidChangeResults((event) => options.onSearchResults?.(event));
  const selection = term.onSelectionChange(() => {
    options.onSelectionChange?.(term.hasSelection());
    const settings = settingsOf();
    if (!settings.copyOnSelect || !term.hasSelection()) return;
    const text = term.getSelection();
    if (text) void writeTerminalClipboard(options.call, text);
  });
  term.attachCustomKeyEventHandler((event) => handleTerminalKey(event, {
    platform,
    hasSelection: term.hasSelection(),
    copy: () => { const text = term.getSelection(); if (text) void writeTerminalClipboard(options.call, text); },
    clearSelection: () => term.clearSelection(),
    paste: () => { void runtime.paste(); },
    selectAll: () => term.selectAll(),
  }));
  const runtime = {
    term,
    fit,
    search,
    refit: null,
    applySettings,
    setVisible,
    setPanelVisible,
    findNext: (query) => find("next", query),
    findPrevious: (query) => find("previous", query),
    clearSearch: () => { search.clearDecorations(); activeQuery = ""; },
    selectAll: () => term.selectAll(),
    clear: () => term.clear(),
    copySelection: () => {
      const text = term.getSelection();
      if (!text) return false;
      void writeTerminalClipboard(options.call, text);
      return true;
    },
    paste: async () => {
      const text = await readTerminalClipboard(options.call);
      if (!text) {
        const copied = await readTerminalClipboardPath(options.call);
        if (copied) {
          const windows = /win/i.test(globalThis.navigator?.platform ?? "");
          term.paste(quoteTerminalPath(copied.path, windows ? "windows" : "mac") + " ");
          return { pasted: true, reason: copied.kind, truncated: false };
        }
      }
      const result = await pasteTerminalText({
        term,
        text,
        provider: options.provider,
        settings: settingsOf(),
        confirm: options.confirmMultiline,
      });
      if (result.truncated) options.onNotice?.("truncated");
      return result;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      webglWaiters.delete(syncRenderer);
      observer.disconnect();
      options.host.removeEventListener("mousedown", onMouseDown, true);
      options.host.removeEventListener("mouseup", onMouseUp, true);
      detachWebgl();
      results.dispose();
      selection.dispose();
      term.dispose();
    },
  };
  applySettings(initial);
  return runtime;
}
