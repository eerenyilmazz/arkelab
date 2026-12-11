export function orderedTemplates(templates = []) {
  const byId = new Map(templates.map(item => [item.id, item]));
  const ancestry = item => {
    const names = [], seen = new Set();
    for (let current = item; current && !seen.has(current.id); current = byId.get(current.parentId)) {
      seen.add(current.id);
      names.unshift(current.name);
    }
    return names;
  };
  return templates.map(item => { const names = ancestry(item); return { ...item, depth: names.length - 1, order: names.join('/') }; }).sort((a, b) => a.order.localeCompare(b.order, 'tr'));
}

export function templateForest(templates = []) {
  const ids = new Set(templates.map(item => item.id));
  const children = new Map();
  for (const item of templates) {
    const parent = item.parentId && ids.has(item.parentId) && item.parentId !== item.id ? item.parentId : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(item);
  }
  const visited = new Set();
  const build = (item) => {
    if (visited.has(item.id)) return null;
    visited.add(item.id);
    return { item, children: (children.get(item.id) || []).map(build).filter(Boolean) };
  };
  const roots = (children.get(null) || []).map(build).filter(Boolean);
  return [...roots, ...templates.filter(item => !visited.has(item.id)).map(build).filter(Boolean)];
}
