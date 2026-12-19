// @ts-check
const { createHash } = require("node:crypto");
const { render, assertUpdatable, TO_VERSION } = require("../domain/landing-template.cjs");

const MANIFEST = "arkelab.project.json";
const PLAN_TTL_MS = 15 * 60000;
const KEPT_PLANS = 20;
const MAX_FILE_BYTES = 256 * 1024;
const CONFLICT_MARKER = /^(<<<<<<<|\|\|\|\|\|\|\||=======|>>>>>>>)/m;
const UNDOABLE = ["applied", "interrupted", "applying"];

/** @param {string} s */
const digest = (s) => createHash("sha256").update(s).digest("hex");

/** Plans, applies and rolls back the built-in template update with a private recovery journal. */
class TemplateUpdateService {
  /**
   * @param {{
   *   store: import("./store.cjs").Store,
   *   projects: { get: (id: string) => object },
   *   files: { read: (projectId: string, path: string) => { content: string, hash: string }, write: (projectId: string, path: string, content: string, expectedHash: string) => unknown },
   *   merge: (local: string, base: string, incoming: string) => Promise<{ merged: string, conflict: boolean }>,
   *   newId: () => string,
   *   clock?: { now: () => number, iso: () => string },
   * }} deps
   */
  constructor({ store, projects, files, merge, newId, clock = { now: Date.now, iso: () => new Date().toISOString() } }) {
    this.store = store;
    this.projects = projects;
    this.files = files;
    this.merge = merge;
    this.newId = newId;
    this.clock = clock;
    /** @type {Map<string, any>} */
    this.updatePlans = new Map();
    /** @type {Map<string, any>} */
    this.rollbackPlans = new Map();
  }

  /** @param {string} projectId */
  async plan(projectId) {
    this.projects.get(projectId);
    const manifest = this.files.read(projectId, MANIFEST);
    const metadata = JSON.parse(manifest.content);
    assertUpdatable(metadata);
    const base = render(metadata.parameters?.name, metadata.version);
    const incoming = render(metadata.parameters?.name, TO_VERSION);
    const files = [];
    for (const name of Object.keys(base)) {
      const file = this.files.read(projectId, name);
      if (file.content.includes("\0")) throw Error("A binary file cannot be merged");
      files.push({ path: name, base: base[name], local: file.content, incoming: incoming[name], expectedHash: file.hash, ...(await this.merge(file.content, base[name], incoming[name])) });
    }
    /** @type {any} */
    const plan = {
      id: this.newId(),
      projectId,
      from: metadata.version,
      to: TO_VERSION,
      createdAt: this.clock.now(),
      files,
      manifestHash: manifest.hash,
      manifestBefore: manifest.content,
      manifestAfter: JSON.stringify({ ...metadata, version: TO_VERSION }, null, 2),
    };
    plan.hash = digest(JSON.stringify(plan));
    if (this.updatePlans.size > KEPT_PLANS) this.updatePlans.clear();
    this.updatePlans.set(plan.id, plan);
    return plan;
  }

  /** @param {string} id @param {string} hash @param {Record<string, any>} [resolutions] */
  apply(id, hash, resolutions = {}) {
    const plan = this.updatePlans.get(id);
    if (!plan || plan.hash !== hash || this.clock.now() - plan.createdAt > PLAN_TTL_MS) throw Error("Prepare the update plan again");
    const changes = plan.files.map((/** @type {any} */ f) => {
      let after = f.merged;
      if (f.conflict) {
        const choice = resolutions[f.path];
        if (choice?.mode === "local") after = f.local;
        else if (choice?.mode === "incoming") after = f.incoming;
        else if (choice?.mode === "manual" && typeof choice.content === "string" && !CONFLICT_MARKER.test(choice.content)) after = choice.content;
        else throw Error(f.path + " resolve the conflict explicitly");
      }
      if (Buffer.byteLength(after) > MAX_FILE_BYTES) throw Error("The resolution exceeds the file limit");
      return { path: f.path, before: f.local, after, expectedHash: f.expectedHash };
    });
    changes.push({ path: MANIFEST, before: plan.manifestBefore, after: plan.manifestAfter, expectedHash: plan.manifestHash });
    const record = this.transaction(plan.projectId, changes, { from: plan.from, to: plan.to, type: "update" });
    this.updatePlans.delete(id);
    return record;
  }

  /** Writes the changes behind a journal record that survives a crash. @param {string} projectId @param {any[]} changes @param {object} values */
  transaction(projectId, changes, values) {
    for (const c of changes) if (this.files.read(projectId, c.path).hash !== c.expectedHash) throw Error(c.path + " changed after the plan; no update was made");
    const data = this.store.state();
    data.templateUpdates ||= [];
    /** @type {any} */
    const record = { id: this.newId(), projectId, ...values, status: "applying", createdAt: this.clock.iso(), changes };
    data.templateUpdates.push(record);
    this.store.save(); // Private recovery journal survives process failure; never exported as team catalog.
    try {
      for (const c of changes) if (c.before !== c.after) this.files.write(projectId, c.path, c.after, c.expectedHash);
      record.status = "applied";
    } catch (e) {
      record.status = "interrupted";
      record.error = /** @type {Error} */ (e).message;
      this.store.save();
      throw Error("The update was interrupted; the private recovery record was kept. Review the rollback plan: " + /** @type {Error} */ (e).message);
    }
    return this.store.save();
  }

  /** @param {string} projectId @param {string} updateId */
  rollbackPlan(projectId, updateId) {
    const record = this.store.state().templateUpdates?.find((/** @type {any} */ r) => r.id === updateId && r.projectId === projectId);
    if (!record || !UNDOABLE.includes(record.status) || record.type === "rollback") throw Error("No undoable update found");
    const changes = record.changes.map((/** @type {any} */ c) => {
      const current = this.files.read(projectId, c.path);
      if (current.content !== c.after && current.content !== c.before) throw Error(c.path + " was edited after the update; cannot be undone automatically");
      return { path: c.path, before: current.content, after: c.before, expectedHash: current.hash };
    });
    /** @type {any} */
    const plan = { id: this.newId(), projectId, updateId, type: "rollback", changes, createdAt: this.clock.now() };
    plan.hash = digest(JSON.stringify(plan));
    this.rollbackPlans.set(plan.id, plan);
    return plan;
  }

  /** @param {string} id @param {string} hash */
  rollbackApply(id, hash) {
    const plan = this.rollbackPlans.get(id);
    if (!plan || plan.hash !== hash || this.clock.now() - plan.createdAt > PLAN_TTL_MS) throw Error("Prepare the rollback plan again");
    this.transaction(plan.projectId, plan.changes, { type: "rollback", updateId: plan.updateId });
    this.store.state().templateUpdates.find((/** @type {any} */ r) => r.id === plan.updateId).status = "rolled-back";
    this.rollbackPlans.delete(id);
    return this.store.save();
  }
}

module.exports = { TemplateUpdateService };
