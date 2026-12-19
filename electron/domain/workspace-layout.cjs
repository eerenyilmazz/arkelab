// @ts-check
// Pure rules for the saved workspace layout. No Electron, file system or process access.

const SHARED_WORKSPACE_LAYOUT_KEYS = ["inspector", "dock", "width", "splitDirection", "splitRatio", "terminalSplit"];
const LOCAL_WORKSPACE_LAYOUT_KEYS = ["terminalLayout"];
const LEGACY_TERMINAL_LAYOUT_KEYS = ["splitRatio", "splitDirection", "terminalSplit"];
const DEFAULT_LAYOUT_KEY = "default";
const DOCK_POSITIONS = ["right", "bottom"];
const SPLIT_DIRECTIONS = ["horizontal", "vertical"];
const INSPECTOR_WIDTH = { min: 200, max: 380 };
const SPLIT_RATIO = { min: 30, max: 70 };
const TERMINAL_LAYOUT_LIMITS = { jsonLength: 200000, projects: 200, panels: 32, idLength: 100 };
const INVALID_LAYOUT = "Invalid workspace layout";

/** @param {string} key */
const forbiddenKey = (key) => key === "__proto__" || key === "constructor" || key === "prototype";

/** @param {unknown} value @returns {value is Record<string, any>} */
function isPlain(value) {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

/** @param {unknown} value @param {{ min: number, max: number }} range */
const integerIn = (value, range) => Number.isInteger(value) && /** @type {number} */ (value) >= range.min && /** @type {number} */ (value) <= range.max;

/** @param {unknown} value */
function assertTerminalLayout(value) {
  let json;
  try {
    json = JSON.stringify(value);
  } catch {
    throw Error(INVALID_LAYOUT);
  }
  if (!isPlain(value) || value.version !== 1 || !isPlain(value.projects) || json.length > TERMINAL_LAYOUT_LIMITS.jsonLength || Object.keys(value).some(forbiddenKey))
    throw Error(INVALID_LAYOUT);
  const projectIds = Object.keys(value.projects);
  if (projectIds.length > TERMINAL_LAYOUT_LIMITS.projects) throw Error(INVALID_LAYOUT);
  for (const projectId of projectIds) {
    if (forbiddenKey(projectId) || projectId.length > TERMINAL_LAYOUT_LIMITS.idLength) throw Error(INVALID_LAYOUT);
    const document = value.projects[projectId];
    if (!isPlain(document) || !isPlain(document.panels) || !isPlain(document.grid)) throw Error(INVALID_LAYOUT);
    const panelIds = Object.keys(document.panels);
    if (panelIds.length > TERMINAL_LAYOUT_LIMITS.panels) throw Error(INVALID_LAYOUT);
    for (const panelId of panelIds)
      if (forbiddenKey(panelId) || panelId.length > TERMINAL_LAYOUT_LIMITS.idLength || !isPlain(document.panels[panelId])) throw Error(INVALID_LAYOUT);
  }
}

/** @param {unknown} values */
function assertSharedWorkspaceValues(values) {
  if (!isPlain(values) || Object.keys(values).some((key) => !SHARED_WORKSPACE_LAYOUT_KEYS.includes(key))) throw Error("Invalid view layout fields");
}

/** @param {Record<string, any> | null | undefined} local @param {Record<string, any> | null | undefined} remote */
function preserveLocalTerminalLayout(local, remote) {
  const next = { ...(remote || {}) };
  delete next.terminalLayout;
  if (local && Object.prototype.hasOwnProperty.call(local, "terminalLayout")) next.terminalLayout = local.terminalLayout;
  return next;
}

/** Throws when the key or any value is not an accepted layout setting. @param {string} key @param {any} values */
function assertLayoutUpdate(key, values) {
  if (key !== DEFAULT_LAYOUT_KEY) throw Error("Invalid layout key");
  const allowed = [...SHARED_WORKSPACE_LAYOUT_KEYS, ...LOCAL_WORKSPACE_LAYOUT_KEYS];
  if (
    !values ||
    Object.keys(values).some((k) => !allowed.includes(k)) ||
    (values.inspector !== undefined && typeof values.inspector !== "boolean") ||
    (values.terminalSplit !== undefined && typeof values.terminalSplit !== "boolean") ||
    (values.dock !== undefined && !DOCK_POSITIONS.includes(values.dock)) ||
    (values.width !== undefined && !integerIn(values.width, INSPECTOR_WIDTH)) ||
    (values.splitDirection !== undefined && !SPLIT_DIRECTIONS.includes(values.splitDirection)) ||
    (values.splitRatio !== undefined && !integerIn(values.splitRatio, SPLIT_RATIO))
  )
    throw Error(INVALID_LAYOUT);
  if (values.terminalLayout !== undefined) assertTerminalLayout(values.terminalLayout);
}

/** The stored layout after an update; a terminal layout replaces the legacy split fields. @param {Record<string, any> | undefined} current @param {Record<string, any>} values */
function mergeLayout(current, values) {
  const stored = { ...(current || {}), ...values };
  if (stored.terminalLayout) for (const key of LEGACY_TERMINAL_LAYOUT_KEYS) delete stored[key];
  return stored;
}

module.exports = {
  SHARED_WORKSPACE_LAYOUT_KEYS,
  LOCAL_WORKSPACE_LAYOUT_KEYS,
  DEFAULT_LAYOUT_KEY,
  assertSharedWorkspaceValues,
  preserveLocalTerminalLayout,
  assertLayoutUpdate,
  mergeLayout,
};
