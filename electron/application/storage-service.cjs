// @ts-check
const { createHash } = require("node:crypto");
const { retentionOptions, recordKey, cutoffFor, liveSessionIds, expiredRecords, privateFolders } = require("../domain/retention.cjs");

const MAX_FILE_BYTES = 16 * 1024 * 1024;
const PLAN_TTL_MS = 10 * 60000;
const KEPT_PLANS = 10;
const SWEEP_INTERVAL_MS = 24 * 3600000;
const KEPT_HISTORY = 100;

/** @param {string | Buffer} value */
const sha = (value) => createHash("sha256").update(value).digest("hex");

/** Plans and applies the cleanup of old personal records and private log/cache files. */
class StorageService {
  /**
   * @param {{
   *   store: import("./store.cjs").Store,
   *   files: { list: (folder: string) => Array<{ relative: string, id: string, size: number, mtimeMs: number }>, read: (relative: string) => Buffer, remove: (relative: string) => void, recordId: (relative: string) => string },
   *   live: { agentIds: () => Iterable<string>, serviceIds: () => Iterable<string>, hasService: (id: string) => boolean, hasAgent: (id: string) => boolean },
   *   newId: () => string,
   *   clock?: { now: () => number, iso: () => string },
   * }} deps
   */
  constructor({ store, files, live, newId, clock = { now: Date.now, iso: () => new Date().toISOString() } }) {
    this.store = store;
    this.files = files;
    this.live = live;
    this.newId = newId;
    this.clock = clock;
    /** @type {Map<string, any>} */
    this.plans = new Map();
  }

  /** @param {any} values */
  saveRetention(values) {
    if (typeof values.enabled !== "boolean") throw Error("Invalid automatic retention preference");
    const data = this.store.state();
    data.preferences.retention = { enabled: values.enabled, ...retentionOptions(values), lastRunAt: data.preferences.retention?.lastRunAt || null };
    data.retentionError = null;
    return this.store.save();
  }

  /** A read-only cleanup plan; nothing is deleted. @param {any} values */
  plan(values) {
    const data = this.store.state();
    const policy = retentionOptions(values);
    const cutoff = cutoffFor(policy.days, this.clock.now());
    const liveSessions = new Set([...liveSessionIds(data.sessions), ...this.live.agentIds()]);
    const liveServices = new Set(this.live.serviceIds());
    const records = expiredRecords(data, policy.types, cutoff, liveSessions, (row) => sha(JSON.stringify(row)));
    const files = [];
    for (const folder of privateFolders(policy.types))
      for (const entry of this.files.list(folder)) {
        if (entry.mtimeMs >= cutoff || liveServices.has(entry.id) || liveSessions.has(entry.id) || entry.size > MAX_FILE_BYTES) continue;
        files.push({ path: entry.relative, size: entry.size, hash: sha(this.files.read(entry.relative)) });
      }
    /** @type {any} */
    const plan = { id: this.newId(), policy, createdAt: this.clock.now(), records, files, bytes: files.reduce((n, f) => n + f.size, 0) };
    plan.hash = sha(JSON.stringify(plan));
    if (this.plans.size > KEPT_PLANS) this.plans.clear();
    this.plans.set(plan.id, plan);
    return plan;
  }

  /** Deletes exactly what the plan listed, only if nothing changed and no live process owns it. @param {string} id @param {string} fingerprint @param {boolean} [automatic] */
  apply(id, fingerprint, automatic = false) {
    const data = this.store.state();
    const plan = this.plans.get(id);
    if (!plan || plan.hash !== fingerprint || this.clock.now() - plan.createdAt > PLAN_TTL_MS) throw Error("Prepare the cleanup plan again");
    for (const r of plan.records) {
      const row = data[r.collection]?.find((/** @type {any} */ row) => recordKey(r.type, row) === r.key);
      if (!row || sha(JSON.stringify(row)) !== r.hash) throw Error("Records changed after the plan; nothing was deleted");
    }
    for (const f of plan.files) if (sha(this.files.read(f.path)) !== f.hash) throw Error("The private data file changed; nothing was deleted");
    // Live membership is rechecked even if a log happened to have identical contents.
    for (const f of plan.files) {
      const recordId = this.files.recordId(f.path);
      if (this.live.hasService(recordId) || this.live.hasAgent(recordId) || data.sessions.some((/** @type {any} */ s) => s.id === recordId && s.status === "running"))
        throw Error("Live process data cannot be cleaned");
    }
    let deletedFiles = 0;
    try {
      for (const f of plan.files) {
        this.files.remove(f.path);
        deletedFiles++;
      }
    } catch (e) {
      throw Error(`Cleanup interrupted; ${deletedFiles} private files deleted, records kept: ${/** @type {Error} */ (e).message}`);
    }
    for (const collection of new Set(plan.records.map((/** @type {any} */ r) => r.collection))) {
      const removals = plan.records.filter((/** @type {any} */ r) => r.collection === collection);
      data[collection] = data[collection].filter((/** @type {any} */ row) => !removals.some((/** @type {any} */ r) => recordKey(r.type, row) === r.key));
    }
    const completedAt = this.clock.iso();
    data.storageHistory.push({ id: this.newId(), at: completedAt, records: plan.records.length, files: deletedFiles, bytes: plan.bytes, policy: plan.policy, automatic });
    if (automatic) data.preferences.retention.lastRunAt = completedAt;
    data.storageHistory = data.storageHistory.slice(-KEPT_HISTORY);
    this.plans.delete(id);
    return this.store.save();
  }

  /** Runs the automatic retention at most once a day; returns whether it ran. */
  sweep() {
    const data = this.store.state();
    const policy = data.preferences.retention;
    if (!policy?.enabled || this.clock.now() - (Date.parse(policy.lastRunAt) || 0) < SWEEP_INTERVAL_MS) return false;
    try {
      const plan = this.plan(policy);
      this.apply(plan.id, plan.hash, true);
      data.retentionError = null;
      return true;
    } catch (e) {
      data.retentionError = { at: this.clock.iso(), message: /** @type {Error} */ (e).message };
      this.store.save();
      throw e;
    }
  }
}

module.exports = { StorageService };
