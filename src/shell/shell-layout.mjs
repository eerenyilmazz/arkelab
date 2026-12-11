// Window breakpoints for the main ArkeLab shell. Nexus uses the same idea:
// measure the live viewport, then let the content area reflow on its own width.
export const SHELL_RAIL_BELOW = 1100;
export const SHELL_DRAWER_BELOW = 760;
export const SHELL_STACK_BELOW = 720;
export const SHELL_RAIL_WIDTH = 60;
export const SHELL_EXPANDED_WIDTH = 238;
export const SHELL_TOGGLE_KEY = "b";

export function shellMode(width) {
  const value = Number(width);
  if (!Number.isFinite(value)) return "expanded";
  if (value < SHELL_DRAWER_BELOW) return "drawer";
  if (value < SHELL_RAIL_BELOW) return "rail";
  return "expanded";
}

export function contentStacks(containerWidth) {
  const value = Number(containerWidth);
  if (!Number.isFinite(value) || value <= 0) return true;
  return value < SHELL_STACK_BELOW;
}

// preferenceCollapsed is the saved local preference. It applies on a wide window.
// Narrow windows collapse on their own and must not rewrite that preference.
// manual keeps a temporary open/closed choice until the breakpoint changes.
export function presentSidebar({
  width,
  preferenceCollapsed = false,
  manual = null,
} = {}) {
  const mode = shellMode(width);
  const remembered = preferenceCollapsed === true;
  const override = manual && manual.mode === mode ? manual.open === true : null;
  if (mode === "expanded") {
    const collapsed = override === null ? remembered : !override;
    return { mode, collapsed, overlay: false, rail: collapsed };
  }
  if (mode === "rail") {
    const collapsed = override === null ? true : !override;
    return { mode, collapsed, overlay: false, rail: collapsed };
  }
  const collapsed = override === null ? true : !override;
  return { mode, collapsed, overlay: true, rail: false };
}
