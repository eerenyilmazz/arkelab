const syncs = new WeakMap();

function syncJiraBoard(owner, jira, connection, live = false) {
  if (!syncs.has(owner)) syncs.set(owner, new Map());
  const entries = syncs.get(owner);
  const entry = entries.get(connection.id) || {};
  entries.set(connection.id, entry);
  if (entry.pending) return entry.pending;
  if (live && Date.now() < (entry.nextAt || 0)) return connection;
  const partial = live && Date.now() - (entry.fullAt || 0) < 240000;
  entry.pending = jira.sync(connection.id, { partial }).then(result => {
    if (!partial && !result.error) entry.fullAt = Date.now();
    entry.nextAt = Date.now() + (result.error
      ? Math.max(60000, (result.error.retryAfter || 0) * 1000)
      : 4000);
    return result;
  }).finally(() => { entry.pending = null; });
  return entry.pending;
}

function transitionChoices(plan, ids) {
  return plan.transitions.filter(transition => ids.includes(transition.toId) && !transition.requiresFields);
}

module.exports = { syncJiraBoard, transitionChoices };
