const TERMINAL_THEME_IDS = ["arkelab-dark", "arkelab-light", "solarized-dark", "dracula", "one-dark"];
const FONT_SIZE_MIN = 8;
const FONT_SIZE_MAX = 32;
const TERMINAL_FONT_IDS = ["system", "menlo", "monaco", "pt-mono", "cascadia-mono", "consolas", "courier-new"];
const BOOLEAN_KEYS = ["copyOnSelect", "rightClickPastes", "warnMultilinePaste", "macOptionIsMeta", "fixContrast"];
const DEFAULT_TERMINAL_SETTINGS = {
  theme: "arkelab-dark",
  fontSize: 14,
  font: "system",
  fixContrast: true,
  copyOnSelect: false,
  rightClickPastes: false,
  warnMultilinePaste: true,
  macOptionIsMeta: false,
};
function sanitizeTerminalSettings(value) {
  const next = { ...DEFAULT_TERMINAL_SETTINGS };
  if (!value || typeof value !== "object" || Array.isArray(value)) return next;
  if (TERMINAL_THEME_IDS.includes(value.theme)) next.theme = value.theme;
  if (Number.isInteger(value.fontSize) && value.fontSize >= FONT_SIZE_MIN && value.fontSize <= FONT_SIZE_MAX) next.fontSize = value.fontSize;
  if (TERMINAL_FONT_IDS.includes(value.font)) next.font = value.font;
  for (const key of BOOLEAN_KEYS) if (typeof value[key] === "boolean") next[key] = value[key];
  return next;
}
function normalizeTerminalPreferences(value, current) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid terminal setting");
  const next = sanitizeTerminalSettings(current);
  if (value.theme !== undefined) {
    if (!TERMINAL_THEME_IDS.includes(value.theme)) throw Error("Invalid terminal theme");
    next.theme = value.theme;
  }
  if (value.fontSize !== undefined) {
    if (!Number.isInteger(value.fontSize) || value.fontSize < FONT_SIZE_MIN || value.fontSize > FONT_SIZE_MAX) throw Error("Invalid terminal font size");
    next.fontSize = value.fontSize;
  }
  if (value.font !== undefined) {
    if (!TERMINAL_FONT_IDS.includes(value.font)) throw Error("Invalid terminal font");
    next.font = value.font;
  }
  for (const key of BOOLEAN_KEYS) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== "boolean") throw Error("Invalid terminal setting");
    next[key] = value[key];
  }
  return next;
}
module.exports = {
  BOOLEAN_KEYS,
  DEFAULT_TERMINAL_SETTINGS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  TERMINAL_FONT_IDS,
  TERMINAL_THEME_IDS,
  normalizeTerminalPreferences,
  sanitizeTerminalSettings,
};
