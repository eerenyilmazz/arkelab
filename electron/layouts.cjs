const SHARED_WORKSPACE_LAYOUT_KEYS = [
  "inspector",
  "dock",
  "width",
  "splitDirection",
  "splitRatio",
  "terminalSplit",
];
const LOCAL_WORKSPACE_LAYOUT_KEYS = ["terminalLayout"];
const LEGACY_TERMINAL_LAYOUT_KEYS = ["splitRatio", "splitDirection", "terminalSplit"];
const forbiddenKey = (key) =>
  key === "__proto__" || key === "constructor" || key === "prototype";
function isPlain(value) {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
function assertTerminalLayout(value) {
  let json;
  try {
    json = JSON.stringify(value);
  } catch {
    throw Error("Invalid workspace layout");
  }
  if (
    !isPlain(value) ||
    value.version !== 1 ||
    !isPlain(value.projects) ||
    json.length > 200000 ||
    Object.keys(value).some(forbiddenKey)
  )
    throw Error("Invalid workspace layout");
  const projectIds = Object.keys(value.projects);
  if (projectIds.length > 200) throw Error("Invalid workspace layout");
  for (const projectId of projectIds) {
    if (forbiddenKey(projectId) || projectId.length > 100)
      throw Error("Invalid workspace layout");
    const document = value.projects[projectId];
    if (!isPlain(document) || !isPlain(document.panels) || !isPlain(document.grid))
      throw Error("Invalid workspace layout");
    const panelIds = Object.keys(document.panels);
    if (panelIds.length > 32) throw Error("Invalid workspace layout");
    for (const panelId of panelIds)
      if (
        forbiddenKey(panelId) ||
        panelId.length > 100 ||
        !isPlain(document.panels[panelId])
      )
        throw Error("Invalid workspace layout");
  }
}
function assertSharedWorkspaceValues(values) {
  if (
    !isPlain(values) ||
    Object.keys(values).some((key) => !SHARED_WORKSPACE_LAYOUT_KEYS.includes(key))
  )
    throw Error("Invalid view layout fields");
}
function preserveLocalTerminalLayout(local, remote) {
  const next = { ...(remote || {}) };
  delete next.terminalLayout;
  if (local && Object.prototype.hasOwnProperty.call(local, "terminalLayout"))
    next.terminalLayout = local.terminalLayout;
  return next;
}
module.exports = {
  SHARED_WORKSPACE_LAYOUT_KEYS,
  LOCAL_WORKSPACE_LAYOUT_KEYS,
  assertSharedWorkspaceValues,
  preserveLocalTerminalLayout,
  // The layout is a single record ("default"); studios and workspaces were removed.
  layoutSave(key, values) {
    if (key !== "default") throw Error("Invalid layout key");
    const allowed = [
      ...SHARED_WORKSPACE_LAYOUT_KEYS,
      ...LOCAL_WORKSPACE_LAYOUT_KEYS,
    ];
    if (
      !values ||
      Object.keys(values).some((k) => !allowed.includes(k)) ||
      (values.inspector !== undefined &&
        typeof values.inspector !== "boolean") ||
      (values.terminalSplit !== undefined &&
        typeof values.terminalSplit !== "boolean") ||
      (values.dock !== undefined &&
        !["right", "bottom"].includes(values.dock)) ||
      (values.width !== undefined &&
        (!Number.isInteger(values.width) ||
          values.width < 200 ||
          values.width > 380)) ||
      (values.splitDirection !== undefined &&
        !["horizontal", "vertical"].includes(values.splitDirection)) ||
      (values.splitRatio !== undefined &&
        (!Number.isInteger(values.splitRatio) ||
          values.splitRatio < 30 ||
          values.splitRatio > 70))
    )
      throw Error("Invalid workspace layout");
    if (values.terminalLayout !== undefined)
      assertTerminalLayout(values.terminalLayout);
    this.data.preferences.layouts ||= {};
    const stored = {
      ...(this.data.preferences.layouts[key] || {}),
      ...values,
    };
    if (stored.terminalLayout)
      for (const key of LEGACY_TERMINAL_LAYOUT_KEYS) delete stored[key];
    Object.defineProperty(this.data.preferences.layouts, key, {
      value: stored,
      enumerable: true,
      configurable: true,
      writable: true,
    });
    return this.save();
  },
};
