import { normalizeTerminalPreferences, sanitizeTerminalSettings, DEFAULT_TERMINAL_SETTINGS } from "../../electron/terminal-settings.cjs";
import { TERMINAL_FONT_FAMILY, TERMINAL_MINIMUM_CONTRAST_RATIO, fontStack } from "./themes.mjs";
export const terminalSettings = {
  ...DEFAULT_TERMINAL_SETTINGS,
  fontFamily: TERMINAL_FONT_FAMILY,
  minimumContrastRatio: TERMINAL_MINIMUM_CONTRAST_RATIO,
  macOptionClickForcesSelection: true,
  rightClickSelectsWord: true,
  altClickMovesCursor: true,
};
const listeners = new Set();
let published = null;
let inflight = null;
export function readTerminalSettings(value) {
  const stored = sanitizeTerminalSettings(value);
  return {
    ...terminalSettings,
    ...stored,
    fontFamily: fontStack(stored.font),
    minimumContrastRatio: stored.fixContrast ? TERMINAL_MINIMUM_CONTRAST_RATIO : 1,
  };
}
export function normalizeTerminalSettings(value, current) {
  const stored = normalizeTerminalPreferences(value && typeof value === "object" ? value : {}, current);
  return { ...terminalSettings, ...stored, fontFamily: fontStack(stored.font), minimumContrastRatio: stored.fixContrast ? TERMINAL_MINIMUM_CONTRAST_RATIO : 1 };
}
export function currentTerminalSettings() {
  return published;
}
export function publishTerminalSettings(value) {
  published = readTerminalSettings(value);
  for (const listener of listeners) listener(published);
  return published;
}
export function subscribeTerminalSettings(listener) {
  listeners.add(listener);
  if (published) listener(published);
  return () => listeners.delete(listener);
}
export function loadTerminalPreferences(call) {
  if (inflight) return inflight;
  inflight = Promise.resolve()
    .then(() => call("state", undefined, true))
    .then((state) => {
      if (currentTerminalSettings()) return currentTerminalSettings();
      if (!state) return null;
      return publishTerminalSettings(state.preferences?.terminal);
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
export function saveTerminalPreferences(call, patch) {
  const previous = currentTerminalSettings();
  const next = normalizeTerminalSettings({ ...(previous ?? readTerminalSettings(undefined)), ...patch });
  publishTerminalSettings(next);
  return Promise.resolve(call("preferences", { terminal: next })).then((saved) => {
    if (!saved) {
      publishTerminalSettings(previous ?? undefined);
      return null;
    }
    return publishTerminalSettings(saved.preferences?.terminal ?? next);
  });
}
