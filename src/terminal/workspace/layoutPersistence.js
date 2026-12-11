export const TERMINAL_LAYOUT_VERSION = 1;
export const MAX_TERMINALS = 32;
export const LOCAL_LAYOUT_KEY = 'terminalLayout';
export const LEGACY_TERMINAL_LAYOUT_KEYS = ['splitRatio', 'splitDirection', 'terminalSplit'];
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
export function sessionTitle(session) {
  const name = typeof session?.name === 'string' ? session.name.trim() : '';
  return name || session?.provider || 'terminal';
}
function isPlain(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function projectLayoutDocument(saved, projectId) {
  if (!isPlain(saved) || !projectId) return undefined;
  if (saved.version === TERMINAL_LAYOUT_VERSION && isPlain(saved.projects)) {
    if (!Object.prototype.hasOwnProperty.call(saved.projects, projectId)) return undefined;
    return saved.projects[projectId];
  }
  if (isPlain(saved.grid) && isPlain(saved.panels)) return saved;
  return undefined;
}
export function mergeProjectLayout(saved, projectId, document) {
  const projects = saved?.version === TERMINAL_LAYOUT_VERSION && isPlain(saved.projects) ? { ...saved.projects } : {};
  projects[projectId] = document;
  return { version: TERMINAL_LAYOUT_VERSION, projects };
}
function referencedIds(node, ids) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'leaf' && Array.isArray(node.data?.views)) for (const id of node.data.views) ids.add(id);
  else if (node.type === 'branch' && Array.isArray(node.data)) for (const child of node.data) referencedIds(child, ids);
}
function groupIds(node, ids) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'leaf' && node.data?.id) ids.add(node.data.id);
  else if (node.type === 'branch' && Array.isArray(node.data)) for (const child of node.data) groupIds(child, ids);
}
function pruneNode(node, live) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'leaf') {
    const data = node.data;
    if (!data || !Array.isArray(data.views)) return null;
    const views = data.views.filter((id) => live.has(id));
    if (!views.length) return null;
    return { ...node, data: { ...data, views, activeView: views.includes(data.activeView) ? data.activeView : views[0] } };
  }
  if (node.type !== 'branch' || !Array.isArray(node.data)) return null;
  const children = node.data.map((child) => pruneNode(child, live)).filter(Boolean);
  if (!children.length) return null;
  if (children.length === 1) return children[0];
  return { ...node, data: children };
}
export function mapLayoutToSessions(document, liveSessionIds) {
  if (!isPlain(document) || !isPlain(document.grid) || !isPlain(document.panels) || !document.grid.root) return null;
  const live = liveSessionIds instanceof Set ? liveSessionIds : new Set(liveSessionIds || []);
  const known = new Set(Object.keys(document.panels).filter((id) => live.has(id) && !forbidden.has(id) && isPlain(document.panels[id])));
  const root = pruneNode(structuredClone(document.grid.root), known);
  if (!root) return null;
  const used = new Set();
  referencedIds(root, used);
  const panels = {};
  for (const id of used) {
    const panel = document.panels[id];
    if (!known.has(id)) continue;
    panels[id] = { ...panel, id, contentComponent: 'terminal', tabComponent: panel.tabComponent || 'terminalTab', renderer: 'always' };
  }
  if (!Object.keys(panels).length) return null;
  const groups = new Set();
  groupIds(root, groups);
  return {
    grid: {
      root,
      width: Number.isFinite(document.grid.width) ? document.grid.width : 800,
      height: Number.isFinite(document.grid.height) ? document.grid.height : 600,
      orientation: document.grid.orientation === 'VERTICAL' ? 'VERTICAL' : 'HORIZONTAL',
    },
    panels,
    activeGroup: groups.has(document.activeGroup) ? document.activeGroup : [...groups][0],
  };
}
export function stripLegacyTerminalLayout(layout) {
  if (!isPlain(layout)) return layout;
  const next = { ...layout };
  if (!Object.prototype.hasOwnProperty.call(next, LOCAL_LAYOUT_KEY)) return next;
  for (const key of LEGACY_TERMINAL_LAYOUT_KEYS) delete next[key];
  return next;
}
