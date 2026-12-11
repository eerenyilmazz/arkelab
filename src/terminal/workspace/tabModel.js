export const TAB_COLORS = ['#3b82f6', '#22a05a', '#e8650f', '#9b4dea', '#e0336e'];
export const TAB_ICONS = ['terminal', 'claude', 'claude-code', 'opencode', 'cursor', 'copilot', 'codex', 'gemini', 'agent'];
// Brand colours used until the user picks a tab colour; plain shells stay neutral.
export const PROVIDER_COLORS = { claude: '#d97757', codex: '#10a37f', gemini: '#4a8af4' };
export function tabColor(session) {
  return session?.color || PROVIDER_COLORS[session?.provider] || null;
}
const PROVIDER_ICONS = { shell: 'terminal', claude: 'claude', codex: 'codex', gemini: 'gemini' };
const PROVIDER_LABELS = { shell: 'Terminal', claude: 'Claude', codex: 'Codex', gemini: 'Gemini' };
export function tabTitle(session) {
  const name = typeof session?.name === 'string' ? session.name.trim() : '';
  return name || PROVIDER_LABELS[session?.provider] || session?.provider || 'Terminal';
}
export function tabIcon(session) {
  return TAB_ICONS.includes(session?.icon) ? session.icon : PROVIDER_ICONS[session?.provider] || 'terminal';
}
export function isLive(session) {
  return session?.status === 'running';
}
// Running terminals plus pinned ones that the last restart left behind.
export function visibleSessions(sessions, projectId) {
  return (sessions || []).filter((session) => session.projectId === projectId && (isLive(session) || session.pinned === true));
}
export function orderSessions(sessions) {
  return [...(sessions || [])].map((session, index) => ({ session, index })).sort((a, b) => {
    const left = Number.isInteger(a.session.tabOrder) ? a.session.tabOrder : Number.MAX_SAFE_INTEGER;
    const right = Number.isInteger(b.session.tabOrder) ? b.session.tabOrder : Number.MAX_SAFE_INTEGER;
    if (left !== right) return left - right;
    const started = String(a.session.startedAt || '').localeCompare(String(b.session.startedAt || ''));
    return started || a.index - b.index;
  }).map((entry) => entry.session);
}
export function moveId(ids, id, targetId, after = false) {
  if (id === targetId || !ids.includes(id) || !ids.includes(targetId)) return ids;
  const next = ids.filter((item) => item !== id);
  next.splice(next.indexOf(targetId) + (after ? 1 : 0), 0, id);
  return next;
}
export function replaceId(ids, oldId, newId) {
  const next = ids.filter((id) => id !== newId);
  const index = next.indexOf(oldId);
  if (index < 0) return [...next, newId];
  next[index] = newId;
  return next;
}
export function neighbourAfterClose(ids, id) {
  const index = ids.indexOf(id);
  if (index < 0) return ids[0] || null;
  return ids[index + 1] || ids[index - 1] || null;
}
export function shellLabel(session) {
  if (session?.provider && session.provider !== 'shell') return session.provider;
  return typeof session?.shell === 'string' && session.shell ? session.shell : 'shell';
}
// Split layout: a binary tree of { type: 'leaf', id } and { type: 'split', dir: 'row' | 'column', ratio, a, b }.
export function leaf(id) {
  return { type: 'leaf', id };
}
export function treeLeaves(node, found = []) {
  if (!node) return found;
  if (node.type === 'leaf') found.push(node.id);
  else if (node.type === 'split') {
    treeLeaves(node.a, found);
    treeLeaves(node.b, found);
  }
  return found;
}
export function removeLeaf(node, id) {
  if (!node) return null;
  if (node.type === 'leaf') return node.id === id ? null : node;
  const a = removeLeaf(node.a, id);
  const b = removeLeaf(node.b, id);
  if (!a) return b;
  if (!b) return a;
  return a === node.a && b === node.b ? node : { ...node, a, b };
}
export function replaceLeaf(node, id, nextId) {
  if (!node) return null;
  if (node.type === 'leaf') return node.id === id ? leaf(nextId) : node;
  const a = replaceLeaf(node.a, id, nextId);
  const b = replaceLeaf(node.b, id, nextId);
  return a === node.a && b === node.b ? node : { ...node, a, b };
}
// Puts `id` beside the `targetId` pane; side is left, right, top, bottom or center (swap into that pane).
export function placeInTree(node, id, targetId, side) {
  if (!node) return leaf(id);
  if (id === targetId) return node;
  const target = treeLeaves(node).includes(targetId) ? targetId : treeLeaves(node)[0];
  if (side === 'center') return replaceLeaf(removeLeaf(node, id) || leaf(target), target, id);
  const without = removeLeaf(node, id) || leaf(target);
  const dir = side === 'left' || side === 'right' ? 'row' : 'column';
  const first = side === 'left' || side === 'top';
  const split = (current) => {
    if (current.type === 'leaf') {
      if (current.id !== target) return current;
      return { type: 'split', dir, ratio: 0.5, a: first ? leaf(id) : current, b: first ? current : leaf(id) };
    }
    const a = split(current.a);
    const b = split(current.b);
    return a === current.a && b === current.b ? current : { ...current, a, b };
  };
  return split(without);
}
export function setTreeRatio(node, path, ratio) {
  if (!node || node.type !== 'split') return node;
  if (!path.length) return { ...node, ratio: Math.max(0.12, Math.min(0.88, ratio)) };
  const [step, ...rest] = path;
  return { ...node, [step]: setTreeRatio(node[step], rest, ratio) };
}
// Drops panes whose terminal disappeared and makes sure something is shown while terminals exist.
export function reconcileTree(node, liveIds, fallbackId) {
  let next = node;
  for (const id of treeLeaves(node)) if (!liveIds.includes(id)) next = removeLeaf(next, id);
  if (!next && fallbackId && liveIds.includes(fallbackId)) next = leaf(fallbackId);
  if (!next && liveIds.length) next = leaf(liveIds[0]);
  return next;
}
export function validTree(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'leaf') return typeof node.id === 'string';
  return node.type === 'split' && (node.dir === 'row' || node.dir === 'column') && Number.isFinite(node.ratio) && validTree(node.a) && validTree(node.b);
}
export function dropZone(x, y, width, height) {
  const fx = x / width;
  const fy = y / height;
  const edges = [['left', fx], ['right', 1 - fx], ['top', fy], ['bottom', 1 - fy]].sort((left, right) => left[1] - right[1]);
  return edges[0][1] < 0.28 ? edges[0][0] : 'center';
}
