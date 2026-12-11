export const MAX_WEBGL_TERMINALS = 12;
export function isSoftwareWebglRenderer(name) {
  return /llvmpipe|softpipe|swiftshader|software|virgl/i.test(String(name ?? ""));
}
export function terminalSurfaceVisible(observed, panelVisible) {
  return observed === true && panelVisible !== false;
}
export function canUseWebglRenderer({ appearance, transformed, visible, contextLost, software }) {
  return appearance !== "nexus" && transformed !== true && visible === true && contextLost !== true && software !== true;
}
export function claimWebglSlot(slots, id, limit = MAX_WEBGL_TERMINALS) {
  if (slots.has(id)) return true;
  if (slots.size >= limit) return false;
  slots.add(id);
  return true;
}
export function releaseWebglSlot(slots, id) {
  return slots.delete(id);
}
export function elementHasTransform(element, readTransform) {
  let node = element;
  while (node) {
    const value = readTransform(node);
    if (value && value !== "none") return true;
    node = node.parentElement ?? null;
  }
  return false;
}
