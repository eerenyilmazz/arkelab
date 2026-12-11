import presets from "./themes.json" with { type: "json" };
export const TERMINAL_FONT_FAMILY = '"SF Mono", Menlo, Monaco, Consolas, "Cascadia Mono", monospace';
export const TERMINAL_MINIMUM_CONTRAST_RATIO = 4.5;
export const TERMINAL_FONTS = {
  system: { name: "System mono", stack: TERMINAL_FONT_FAMILY },
  menlo: { name: "Menlo", stack: 'Menlo, Monaco, Consolas, monospace' },
  monaco: { name: "Monaco", stack: 'Monaco, Menlo, Consolas, monospace' },
  "pt-mono": { name: "PT Mono", stack: '"PT Mono", Menlo, Consolas, monospace' },
  "cascadia-mono": { name: "Cascadia Mono", stack: '"Cascadia Mono", "Cascadia Code", Consolas, monospace' },
  consolas: { name: "Consolas", stack: 'Consolas, "Cascadia Mono", "Courier New", monospace' },
  "courier-new": { name: "Courier New", stack: '"Courier New", Courier, monospace' },
};
// Fonts that ship with each OS, so the picker never offers one that silently falls back.
const PLATFORM_FONTS = {
  mac: ["system", "menlo", "monaco", "pt-mono", "courier-new"],
  windows: ["system", "cascadia-mono", "consolas", "courier-new"],
  linux: ["system", "courier-new"],
};
export function fontPlatform(value = globalThis.navigator?.platform ?? "") {
  const name = String(value);
  if (/mac|iphone|ipad|ipod/i.test(name)) return "mac";
  if (/win/i.test(name)) return "windows";
  return "linux";
}
export function platformFonts(platform = fontPlatform(), current) {
  const ids = PLATFORM_FONTS[platform] || PLATFORM_FONTS.linux;
  return current && !ids.includes(current) && Object.hasOwn(TERMINAL_FONTS, current) ? [...ids, current] : ids;
}
export function fontStack(id) {
  return (Object.hasOwn(TERMINAL_FONTS, id) ? TERMINAL_FONTS[id] : TERMINAL_FONTS.system).stack;
}
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
export const themes = presets;
export function themeById(id, accent) {
  const entry = Object.hasOwn(themes, id) ? themes[id] : themes["arkelab-dark"];
  return withAccent(entry.theme, accent);
}
export function withAccent(theme, accent) {
  const next = { ...theme };
  if (accent === undefined || accent === null || accent === "") return next;
  if (typeof accent !== "string" || !HEX_COLOR.test(accent)) throw new Error("Invalid terminal accent");
  next.cursor = accent.toLowerCase();
  return next;
}
export function searchDecorations(theme) {
  return {
    matchBackground: "#5c5346",
    matchOverviewRuler: theme.cursor,
    activeMatchBackground: "#6f5b4c",
    activeMatchColorOverviewRuler: theme.foreground,
  };
}
