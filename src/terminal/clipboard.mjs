export const PASTE_LIMIT = 65536;
export const CLIPBOARD_WRITE_LIMIT = 1048576;
export function preparePaste(input, limit = PASTE_LIMIT) {
  const raw = typeof input === "string" ? input : "";
  const normalized = raw.normalize("NFC").replaceAll("\u0000", "").replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const text = normalized.slice(0, limit);
  return {
    text,
    truncated: normalized.length > limit,
    multiline: text.includes("\n"),
    lineCount: text === "" ? 0 : text.split("\n").length,
  };
}
export function shouldWarnMultilinePaste(prepared, options = {}) {
  return options.warnMultilinePaste !== false && options.provider === "shell" && prepared.multiline === true;
}
export async function pasteTerminalText({ term, text, provider, settings, confirm }) {
  const prepared = preparePaste(text);
  if (!prepared.text) return { pasted: false, reason: "empty", ...prepared };
  if (shouldWarnMultilinePaste(prepared, { provider, warnMultilinePaste: settings?.warnMultilinePaste })) {
    const accepted = confirm ? await confirm(prepared) : false;
    if (!accepted) return { pasted: false, reason: "cancelled", ...prepared };
  }
  term.paste(prepared.text);
  return { pasted: true, reason: "pasted", ...prepared };
}
export function createOsc52Provider(writeText) {
  return {
    readText() {
      const denied = Promise.reject(new Error("OSC 52 clipboard read is disabled"));
      denied.catch(() => {});
      return denied;
    },
    writeText(selection, text) {
      if (selection !== "c" || typeof text !== "string" || text.length === 0) return undefined;
      return writeText(text.slice(0, CLIPBOARD_WRITE_LIMIT));
    },
  };
}
export function readTerminalClipboard(call) {
  return Promise.resolve(call("terminal:clipboard-read", {}, true)).then((text) => (typeof text === "string" ? text : ""));
}
export function writeTerminalClipboard(call, text) {
  const value = String(text ?? "").slice(0, CLIPBOARD_WRITE_LIMIT);
  return call("terminal:clipboard-write", { text: value }, true);
}
export function quoteTerminalPath(file, platform = "mac") {
  const value = String(file ?? "");
  if (!/[\s'"()&;$`\\!*?[\]{}<>|#]/.test(value) || (platform === "windows" && !/[\s"&()]/.test(value))) return value;
  if (platform === "windows") return '"' + value.replaceAll('"', "") + '"';
  return "'" + value.replaceAll("'", "'\\''") + "'";
}
export function readTerminalClipboardPath(call) {
  return Promise.resolve(call("terminal:clipboard-paste-path", {}, true)).then((result) => (result && typeof result.path === "string" ? result : null));
}
