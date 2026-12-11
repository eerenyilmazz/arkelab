import { layoutTargetAllowed, terminalLayoutAction } from "../terminal-keymap.mjs";
export function panelIdsForJump(groups) {
  const ids = [];
  for (const group of groups || []) for (const panel of group?.panels || []) if (panel?.id) ids.push(panel.id);
  return ids;
}
export function isShortcutTargetAllowed(event) {
  return layoutTargetAllowed(event?.target);
}
export function terminalShortcut(event, platform) {
  return terminalLayoutAction(event, platform);
}
