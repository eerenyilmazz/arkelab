// A Jira board can put several workflow status IDs in one visual column.
function boardColumns(board) {
  return (board?.columnConfig?.columns || []).flatMap(({ name, statuses }, index) => {
    if (typeof name !== "string" || !name.trim() || !Array.isArray(statuses)) return [];
    const ids = [...new Set(statuses.map(status => String(status?.id ?? "")).filter(id => /^\d+$/.test(id)))];
    return [{ key: `board-${index}`, label: name.trim(), ids }];
  });
}

function projectColumns(types) {
  const statuses = new Map();
  for (const type of Array.isArray(types) ? types : []) {
    for (const status of type.statuses || []) {
      const id = String(status?.id ?? "");
      if (/^\d+$/.test(id) && typeof status.name === "string" && status.name.trim())
        statuses.set(id, { key: `status-${id}`, label: status.name.trim(), ids: [id], category: status.statusCategory?.key });
    }
  }
  const order = ["new", "indeterminate", "done"];
  return [...statuses.values()].sort((a, b) => {
    const rank = status => order.includes(status.category) ? order.indexOf(status.category) : order.length;
    return rank(a) - rank(b);
  });
}

async function readJiraColumns(request, connection, configuredBoard) {
  if (configuredBoard) {
    const columns = boardColumns(configuredBoard);
    if (columns.length) return columns;
  } else {
    try {
      const list = await request(connection, `/rest/agile/1.0/board?projectKeyOrId=${encodeURIComponent(connection.projectKey)}&maxResults=2`);
      if (list?.values?.length === 1 && list.isLast !== false && Number(list.total || 1) === 1) {
        const id = Number(list.values[0].id);
        if (Number.isSafeInteger(id) && id > 0) {
          const cols = boardColumns(await request(connection, `/rest/agile/1.0/board/${id}/configuration`));
          if (cols.length) return cols;
        }
      }
    } catch { /* Jira Software boards may be unavailable to this connection. */ }
  }
  try {
    const types = await request(connection, `/rest/api/3/project/${encodeURIComponent(connection.projectKey)}/statuses`);
    return projectColumns(types);
  } catch { return null; }
}

module.exports = { readJiraColumns };
