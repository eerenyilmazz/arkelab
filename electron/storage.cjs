const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const types = [
  "logs",
  "cache",
  "usage",
  "runs",
  "sessions",
  "approvals",
  "recovery",
  "workflows",
];
const sha = (value) => createHash("sha256").update(value).digest("hex");
const key = (type, row) =>
  type === "usage" ? JSON.stringify([row.source, row.eventId]) : row.id;
function options(values) {
  if (
    !Number.isInteger(values.days) ||
    values.days < 1 ||
    values.days > 3650 ||
    !Array.isArray(values.types) ||
    !values.types.length ||
    values.types.some((t) => !types.includes(t))
  )
    throw Error(
      "Retention must be 1–3650 days and at least one valid data type",
    );
  return { days: values.days, types: [...new Set(values.types)] };
}
function privateFile(s, relative) {
  if (!/^(service-logs|agent-logs|indexes)\/[a-zA-Z0-9_.-]+$/.test(relative))
    throw Error("The private data file is out of scope");
  const root = fs.realpathSync(path.dirname(s.file)),
    file = path.join(root, ...relative.split("/")),
    stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink())
    throw Error("A link or non-regular data file is not deleted");
  const actual = fs.realpathSync(file),
    rel = path.relative(root, actual);
  if (rel.startsWith("..") || path.isAbsolute(rel))
    throw Error("Cannot go outside the private data folder");
  return { file, stat };
}
module.exports = {
  retentionSave(values) {
    if (typeof values.enabled !== "boolean")
      throw Error("Invalid automatic retention preference");
    this.data.preferences.retention = {
      enabled: values.enabled,
      ...options(values),
      lastRunAt: this.data.preferences.retention?.lastRunAt || null,
    };
    this.data.retentionError = null;
    return this.save();
  },
  storagePlan(values) {
    const policy = options(values),
      cutoff = Date.now() - policy.days * 86400000;
    const liveSessions = new Set([
      ...this.data.sessions
        .filter((r) => ["running", "disconnected"].includes(r.status))
        .map((r) => r.id),
      ...[...(this._agents?.clients.keys() || [])],
    ]);
    const liveServices = new Set(this._serviceChildren?.keys() || []);
    const older = (row) => {
      const date = Date.parse(
        row.finishedAt ||
          row.resolvedAt ||
          row.disconnectedAt ||
          row.at ||
          row.startedAt ||
          row.createdAt,
      );
      return Number.isFinite(date) && date < cutoff;
    };
    const collections = {
        usage: ["usage"],
        runs: ["runs", "modelRuns"],
        sessions: ["sessions", "agentSessions"],
        approvals: ["approvals"],
        recovery: ["fileTransactions", "templateUpdates"],
        workflows: ["workflows"],
      },
      records = [];
    for (const type of policy.types)
      for (const collection of collections[type] || []) {
        for (const row of this.data[collection] || []) {
          if (
            !older(row) ||
            liveSessions.has(row.id) ||
            liveSessions.has(row.sessionId) ||
            [
              "running",
              "starting",
              "waiting-approval",
              "pending",
              "responding",
              "applying",
            ].includes(row.status)
          )
            continue;
          if (
            (type === "recovery" && row.status === "interrupted") ||
            (type === "workflows" &&
              !["completed", "failed", "cancelled"].includes(row.status))
          )
            continue;
          if (collection === "agentSessions" && row.status !== "disconnected")
            continue;
          records.push({
            collection,
            type,
            key: key(type, row),
            hash: sha(JSON.stringify(row)),
          });
        }
      }
    const files = [],
      root = path.dirname(this.file),
      folders = [
        ...(policy.types.includes("logs")
          ? ["service-logs", "agent-logs"]
          : []),
        ...(policy.types.includes("cache") ? ["indexes"] : []),
      ];
    for (const folder of folders) {
      const full = path.join(root, folder);
      if (!fs.existsSync(full) || fs.lstatSync(full).isSymbolicLink()) continue;
      for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
        if (!entry.isFile() || entry.isSymbolicLink()) continue;
        const relative = folder + "/" + entry.name,
          { file, stat } = privateFile(this, relative),
          id = path.parse(entry.name).name;
        if (
          stat.mtimeMs >= cutoff ||
          liveServices.has(id) ||
          liveSessions.has(id) ||
          stat.size > 16 * 1024 * 1024
        )
          continue;
        files.push({
          path: relative,
          size: stat.size,
          hash: sha(fs.readFileSync(file)),
        });
      }
    }
    const plan = {
      id: randomUUID(),
      policy,
      createdAt: Date.now(),
      records,
      files,
      bytes: files.reduce((n, f) => n + f.size, 0),
    };
    plan.hash = sha(JSON.stringify(plan));
    this._storagePlans ||= new Map();
    if (this._storagePlans.size > 10) this._storagePlans.clear();
    this._storagePlans.set(plan.id, plan);
    return plan;
  },
  storageApply(id, fingerprint, automatic = false) {
    const plan = this._storagePlans?.get(id);
    if (
      !plan ||
      plan.hash !== fingerprint ||
      Date.now() - plan.createdAt > 10 * 60000
    )
      throw Error("Prepare the cleanup plan again");
    for (const r of plan.records) {
      const row = this.data[r.collection]?.find(
        (row) => key(r.type, row) === r.key,
      );
      if (!row || sha(JSON.stringify(row)) !== r.hash)
        throw Error("Records changed after the plan; nothing was deleted");
    }
    for (const f of plan.files)
      if (sha(fs.readFileSync(privateFile(this, f.path).file)) !== f.hash)
        throw Error("The private data file changed; nothing was deleted");
    // Live membership is rechecked even if a log happened to have identical contents.
    for (const f of plan.files) {
      const recordId = path.parse(f.path).name;
      if (
        this._serviceChildren?.has(recordId) ||
        this._agents?.clients.has(recordId) ||
        this.data.sessions.some(
          (s) => s.id === recordId && s.status === "running",
        )
      )
        throw Error("Live process data cannot be cleaned");
    }
    let deletedFiles = 0;
    try {
      for (const f of plan.files) {
        fs.unlinkSync(privateFile(this, f.path).file);
        deletedFiles++;
      }
    } catch (e) {
      throw Error(
        `Cleanup interrupted; ${deletedFiles} private files deleted, records kept: ${e.message}`,
      );
    }
    for (const collection of new Set(plan.records.map((r) => r.collection))) {
      const removals = plan.records.filter((r) => r.collection === collection);
      this.data[collection] = this.data[collection].filter(
        (row) => !removals.some((r) => key(r.type, row) === r.key),
      );
    }
    const completedAt = new Date().toISOString();
    this.data.storageHistory.push({
      id: randomUUID(),
      at: completedAt,
      records: plan.records.length,
      files: deletedFiles,
      bytes: plan.bytes,
      policy: plan.policy,
      automatic,
    });
    if (automatic) this.data.preferences.retention.lastRunAt = completedAt;
    this.data.storageHistory = this.data.storageHistory.slice(-100);
    this._storagePlans.delete(id);
    return this.save();
  },
  retentionSweep() {
    const policy = this.data.preferences.retention;
    if (
      !policy?.enabled ||
      Date.now() - (Date.parse(policy.lastRunAt) || 0) < 24 * 3600000
    )
      return false;
    try {
      const plan = this.storagePlan(policy);
      this.storageApply(plan.id, plan.hash, true);
      this.data.retentionError = null;
      return true;
    } catch (e) {
      this.data.retentionError = {
        at: new Date().toISOString(),
        message: e.message,
      };
      this.save();
      throw e;
    }
  },
};
