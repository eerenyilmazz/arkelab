// @ts-check
const { createHash } = require("node:crypto");
const { assertEffectCount, assertContent, assertPlanSize, resolvedContent, assertJsonChanges, planKey } = require("../domain/file-plan.cjs");

const PLAN_TTL_MS = 15 * 60000;
const KEPT_PLANS = 30;
const MANIFEST = "arkelab.project.json";
const TASK_SOURCES = ["local", "jira", "mixed"];
const UNDOABLE = ["applied", "applying", "interrupted"];

/** @param {unknown} value */
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Reviewed, journaled file changes: plan → explicit apply with the plan's fingerprint → rollback. */
class FileTransactionService {
  /**
   * @param {{
   *   store: import("./store.cjs").Store,
   *   projects: { get: (id: string) => Record<string, any> },
   *   files: {
   *     readOptional: (projectId: string, path: string) => { path: string, content: string | null, hash: string | null },
   *     remove: (projectId: string, path: string, expectedHash: string) => void,
   *     write: (projectId: string, path: string, content: string, expectedHash: string | null) => void,
   *   },
   *   newId: () => string,
   *   platform?: string,
   *   clock?: { now: () => number, iso: () => string },
   * }} deps
   */
  constructor({ store, projects, files, newId, platform = process.platform, clock = { now: Date.now, iso: () => new Date().toISOString() } }) {
    this.store = store;
    this.projects = projects;
    this.files = files;
    this.newId = newId;
    this.platform = platform;
    this.clock = clock;
    /** @type {Map<string, any>} */
    this.plans = new Map();
  }

  /** @param {string} projectId @param {string} relative */
  readOptional(projectId, relative) {
    return this.files.readOptional(projectId, relative);
  }

  /** @param {string} id */
  pending(id) {
    return this.plans.get(id);
  }

  /** @param {string} projectId @param {any[]} effects @param {any} source */
  plan(projectId, effects, source) {
    this.projects.get(projectId);
    assertEffectCount(effects);
    const seen = new Set();
    let size = 0;
    const files = effects.map((e) => {
      const file = this.files.readOptional(projectId, e.path);
      const key = planKey(e.path, this.platform);
      if (seen.has(key)) throw Error("The same file cannot be planned twice");
      seen.add(key);
      assertContent(e.after, "File content must be within the 256KB limit");
      if (Object.hasOwn(e, "expectedHash") && e.expectedHash !== file.hash) throw Error("The file changed while the plan was prepared; review it again");
      size += Buffer.byteLength(e.after || "") + Buffer.byteLength(file.content || "");
      return { path: e.path, before: file.content, after: e.after, expectedHash: file.hash, ...(e.conflict ? { conflict: true, incoming: e.incoming, base: e.base } : {}) };
    });
    assertPlanSize(size);
    /** @type {any} */
    const plan = { id: this.newId(), projectId, source, files, createdAt: this.clock.now() };
    plan.hash = digest(plan);
    if (this.plans.size > KEPT_PLANS) this.plans.clear();
    this.plans.set(plan.id, plan);
    return plan;
  }

  /** @param {string} id @param {string} fingerprint @param {Record<string, any>} [resolutions] */
  apply(id, fingerprint, resolutions = {}) {
    const plan = this.plans.get(id);
    if (!plan || plan.hash !== fingerprint || this.clock.now() - plan.createdAt > PLAN_TTL_MS) throw Error("Prepare the file plan again");
    const changes = plan.files.map((/** @type {any} */ f) => {
      const after = resolvedContent(f, resolutions);
      assertContent(after, "The resolution exceeds the file size limit");
      return { path: f.path, before: f.before, after, expectedHash: f.expectedHash };
    });
    assertJsonChanges(changes, plan.source);
    for (const c of changes) if (this.files.readOptional(plan.projectId, c.path).hash !== c.expectedHash) throw Error(c.path + " changed after the plan; no file was written");
    const data = this.store.state();
    /** @type {any} */
    const journal = { id: this.newId(), projectId: plan.projectId, source: plan.source, status: "applying", createdAt: this.clock.iso(), changes };
    data.fileTransactions.push(journal);
    this.store.save();
    try {
      for (const c of changes) {
        if (c.before === c.after) continue;
        if (c.after === null) this.files.remove(plan.projectId, c.path, c.expectedHash);
        else this.files.write(plan.projectId, c.path, c.after, c.expectedHash);
      }
      journal.status = "applied";
      journal.finishedAt = this.clock.iso();
      const manifest = changes.find((/** @type {any} */ c) => c.path === MANIFEST);
      if (manifest) {
        const taskSource = manifest.after ? JSON.parse(manifest.after).taskSource : null;
        this.projects.get(plan.projectId).taskSource = TASK_SOURCES.includes(taskSource) ? taskSource : "mixed";
      }
      if (plan.source?.rollbackOf) {
        const original = data.fileTransactions.find((/** @type {any} */ r) => r.id === plan.source.rollbackOf);
        if (original) original.status = "rolled-back";
      }
      this.plans.delete(id);
      return this.store.save();
    } catch (e) {
      journal.status = "interrupted";
      journal.error = /** @type {Error} */ (e).message;
      this.store.save();
      throw Error("The file operation was interrupted; the recovery record was kept: " + /** @type {Error} */ (e).message);
    }
  }

  /** @param {string} projectId @param {string} transactionId */
  rollbackPlan(projectId, transactionId) {
    this.projects.get(projectId);
    const record = this.store.state().fileTransactions.find((/** @type {any} */ r) => r.id === transactionId && r.projectId === projectId);
    if (!record || !UNDOABLE.includes(record.status) || record.source?.rollbackOf) throw Error("No undoable record found");
    const effects = record.changes.map((/** @type {any} */ c) => {
      const current = this.files.readOptional(projectId, c.path);
      if (current.content !== c.before && current.content !== c.after) throw Error(c.path + " changed afterwards; cannot be undone automatically");
      return { path: c.path, after: c.before, expectedHash: current.hash };
    });
    return this.plan(projectId, effects, { kind: "rollback", rollbackOf: record.id });
  }
}

module.exports = { FileTransactionService };
