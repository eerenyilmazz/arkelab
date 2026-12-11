export function jiraBoardTasks(connections, tasks) {
  const byId = new Map(connections.filter(connection => connection.ui).map(connection => [connection.id, connection]));
  const cachedKeys = new Map(connections
    .filter(connection => connection.lastSync && Array.isArray(connection.cache?.issues) && !connection.cache.incomplete)
    .map(connection => [connection.id, new Set(connection.cache.issues.map(issue => issue.key))]));
  return tasks.filter(task => {
    if (task.source !== "jira") return true;
    const [legacyId, legacyKey] = (task.remoteId || "").split(":");
    const id = task.integrationId || legacyId;
    if (!byId.has(id) || task.jiraUnavailable) return false;
    const keys = cachedKeys.get(id);
    return !keys || keys.has(task.key || legacyKey) || Date.now() - Date.parse(task.linkedAt) < 60000;
  });
}

export function jiraBoardColumns(connections, tasks) {
  const columns = [];
  const visibleTasks = jiraBoardTasks(connections, tasks);
  for (const connection of connections) {
    const remoteTasks = visibleTasks.filter(task => task.source === "jira" &&
      (task.integrationId === connection.id || task.remoteId?.startsWith(connection.id + ":")));
    const idsByKey = new Map((connection.cache?.issues || []).map(issue => [issue.key, issue.statusId]));
    const mapped = new Map();
    const fallback = new Map();
    const statusIdsByName = new Map();
    for (const issue of connection.cache?.issues || []) {
      if (!issue.statusId || !issue.status) continue;
      const set = statusIdsByName.get(issue.status) || new Set();
      set.add(String(issue.statusId));
      statusIdsByName.set(issue.status, set);
    }
    for (const column of connection.jiraColumns || []) {
      const entry = { key: `${connection.id}:${column.key}`, label: column.label, connectionId: connection.id, columnKey: column.key, ids: (column.ids || []).map(String), tasks: [] };
      for (const id of column.ids || []) {
        if (!mapped.has(String(id))) mapped.set(String(id), entry);
      }
      columns.push(entry);
    }
    for (const task of remoteTasks) {
      const key = task.key || task.remoteId?.slice(connection.id.length + 1);
      const names = statusIdsByName.get(task.remoteStatus);
      const statusId = task.remoteStatusId || idsByKey.get(key) || (names?.size === 1 ? [...names][0] : null);
      let column = mapped.get(String(statusId));
      if (!column) {
        const label = task.remoteStatus || task.status;
        const identity = statusId || label;
        if (!fallback.has(identity)) fallback.set(identity, { key: `${connection.id}:observed:${identity}`, label, connectionId: connection.id, ids: statusId ? [String(statusId)] : [], tasks: [] });
        column = fallback.get(identity);
      }
      column.tasks.push(task);
    }
    columns.push(...fallback.values());
  }
  return columns;
}
