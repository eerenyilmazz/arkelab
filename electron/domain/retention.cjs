// @ts-check
// Pure rules for cleaning old personal records: which types exist, which rows are old enough and safe to remove.

const RETENTION_TYPES = ["logs", "cache", "usage", "runs", "sessions", "approvals", "recovery", "workflows"];
const RETENTION_DAYS = { min: 1, max: 3650 };
const DAY_MS = 86400000;
const COLLECTIONS = {
  usage: ["usage"],
  runs: ["runs", "modelRuns"],
  sessions: ["sessions", "agentSessions"],
  approvals: ["approvals"],
  recovery: ["fileTransactions", "templateUpdates"],
  workflows: ["workflows"],
};
const ACTIVE_STATUSES = ["running", "starting", "waiting-approval", "pending", "responding", "applying"];
const FINISHED_WORKFLOW_STATUSES = ["completed", "failed", "cancelled"];
const LIVE_SESSION_STATUSES = ["running", "disconnected"];

/** @param {any} values @returns {{ days: number, types: string[] }} */
function retentionOptions(values) {
  if (
    !Number.isInteger(values.days) ||
    values.days < RETENTION_DAYS.min ||
    values.days > RETENTION_DAYS.max ||
    !Array.isArray(values.types) ||
    !values.types.length ||
    values.types.some((/** @type {string} */ t) => !RETENTION_TYPES.includes(t))
  )
    throw Error("Retention must be 1–3650 days and at least one valid data type");
  return { days: values.days, types: [...new Set(/** @type {string[]} */ (values.types))] };
}

/** Usage rows are identified by source and event id, everything else by id. @param {string} type @param {any} row */
const recordKey = (type, row) => (type === "usage" ? JSON.stringify([row.source, row.eventId]) : row.id);

/** @param {number} days @param {number} now */
const cutoffFor = (days, now) => now - days * DAY_MS;

/** @param {any} row @param {number} cutoff */
function isOlderThan(row, cutoff) {
  const date = Date.parse(row.finishedAt || row.resolvedAt || row.disconnectedAt || row.at || row.startedAt || row.createdAt);
  return Number.isFinite(date) && date < cutoff;
}

/** Session ids that must be kept: running or disconnected sessions. @param {any[]} sessions */
const liveSessionIds = (sessions) => sessions.filter((r) => LIVE_SESSION_STATUSES.includes(r.status)).map((r) => r.id);

/**
 * Rows that may be removed, with the hash that must still match when the plan is applied.
 * @param {Record<string, any>} data @param {string[]} types @param {number} cutoff @param {Set<string>} liveSessions @param {(row: any) => string} hashRow
 */
function expiredRecords(data, types, cutoff, liveSessions, hashRow) {
  const records = [];
  for (const type of types)
    for (const collection of COLLECTIONS[/** @type {keyof typeof COLLECTIONS} */ (type)] || []) {
      for (const row of data[collection] || []) {
        if (!isOlderThan(row, cutoff) || liveSessions.has(row.id) || liveSessions.has(row.sessionId) || ACTIVE_STATUSES.includes(row.status)) continue;
        if ((type === "recovery" && row.status === "interrupted") || (type === "workflows" && !FINISHED_WORKFLOW_STATUSES.includes(row.status))) continue;
        if (collection === "agentSessions" && row.status !== "disconnected") continue;
        records.push({ collection, type, key: recordKey(type, row), hash: hashRow(row) });
      }
    }
  return records;
}

/** Private folders cleaned for the chosen types. @param {string[]} types */
const privateFolders = (types) => [...(types.includes("logs") ? ["service-logs", "agent-logs"] : []), ...(types.includes("cache") ? ["indexes"] : [])];

module.exports = { retentionOptions, recordKey, cutoffFor, liveSessionIds, expiredRecords, privateFolders };
