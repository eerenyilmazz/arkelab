const SESSION_ICONS = ["terminal", "claude", "claude-code", "opencode", "cursor", "copilot", "codex", "gemini", "agent"];
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
function applySessionAppearance(session, patch) {
  if (!session) throw Error("Session not found");
  if (!patch || typeof patch !== "object") throw Error("Invalid session view");
  if (patch.color !== undefined && patch.color !== null && (typeof patch.color !== "string" || !HEX_COLOR.test(patch.color)))
    throw Error("Invalid session color");
  if (patch.icon !== undefined && patch.icon !== null && !SESSION_ICONS.includes(patch.icon))
    throw Error("Invalid session icon");
  if (patch.pinned !== undefined && typeof patch.pinned !== "boolean")
    throw Error("Invalid pin value");
  if (patch.color === null) delete session.color;
  else if (patch.color !== undefined) session.color = patch.color.toLowerCase();
  if (patch.icon === null) delete session.icon;
  else if (patch.icon !== undefined) session.icon = patch.icon;
  if (patch.pinned === false) delete session.pinned;
  else if (patch.pinned === true) session.pinned = true;
  return session;
}
function applySessionOrder(sessions, ids) {
  if (!Array.isArray(ids) || ids.length > 64 || ids.some((id) => typeof id !== "string" || id.length > 100))
    throw Error("Invalid tab order");
  ids.forEach((id, index) => {
    const session = sessions.find((item) => item.id === id);
    if (session) session.tabOrder = index;
  });
  return sessions;
}
module.exports = { SESSION_ICONS, applySessionAppearance, applySessionOrder };
