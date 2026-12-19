// @ts-check
const { createHash } = require("node:crypto");
const { FEATURE_VERSION, EDITORCONFIG, withEnglishLang } = require("../domain/feature-packages.cjs");

const PLAN_TTL_MS = 15 * 60000;
const KEPT_PLANS = 20;
const PROJECT_JSON_FILES = ["package.json", "arkelab.project.json"];

/** Built-in feature packages (plan → apply) and the model-free project JSON check; both are recorded as runs. */
class FeaturePackageService {
  /**
   * @param {{
   *   store: import("./store.cjs").Store,
   *   projects: { get: (id: string) => object },
   *   files: {
   *     exists: (projectId: string, path: string) => boolean,
   *     createNew: (projectId: string, path: string, content: string) => void,
   *     read: (projectId: string, path: string) => { content: string, hash: string },
   *     write: (projectId: string, path: string, content: string, expectedHash: string | null) => unknown,
   *   },
   *   newId: () => string,
   *   clock?: { now: () => number, iso: () => string },
   * }} deps
   */
  constructor({ store, projects, files, newId, clock = { now: Date.now, iso: () => new Date().toISOString() } }) {
    this.store = store;
    this.projects = projects;
    this.files = files;
    this.newId = newId;
    this.clock = clock;
    /** @type {Map<string, any>} */
    this.plans = new Map();
  }

  /** @param {string} projectId @param {string} type */
  plan(projectId, type) {
    this.projects.get(projectId);
    /** @type {any} */
    let plan;
    if (type === "editorconfig") {
      if (this.files.exists(projectId, ".editorconfig")) throw Error(".editorconfig already exists; the existing file is not overwritten");
      plan = { projectId, type, path: ".editorconfig", before: null, after: EDITORCONFIG, expectedHash: null, idempotent: false };
    } else if (type === "html-lang-en") {
      const file = this.files.read(projectId, "index.html");
      plan = { projectId, type, path: "index.html", before: file.content, after: withEnglishLang(file.content), expectedHash: file.hash, idempotent: true };
    } else throw Error("Unsupported feature or transform package");
    plan.id = this.newId();
    plan.version = FEATURE_VERSION;
    plan.createdAt = this.clock.now();
    plan.hash = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
    if (this.plans.size > KEPT_PLANS) this.plans.clear();
    this.plans.set(plan.id, plan);
    return plan;
  }

  /** @param {string} id @param {string} hash */
  apply(id, hash) {
    const plan = this.plans.get(id);
    if (!plan || plan.hash !== hash || this.clock.now() - plan.createdAt > PLAN_TTL_MS) throw Error("The package plan is invalid or expired");
    if (plan.type === "editorconfig") this.files.createNew(plan.projectId, ".editorconfig", plan.after);
    else if (plan.before !== plan.after) this.files.write(plan.projectId, plan.path, plan.after, plan.expectedHash);
    else if (this.files.read(plan.projectId, plan.path).hash !== plan.expectedHash) throw Error("The file changed; prepare the plan again");
    this.plans.delete(id);
    this.store.state().runs.push({
      id: this.newId(),
      projectId: plan.projectId,
      type: "package",
      name: plan.type,
      version: plan.version,
      status: "passed",
      model: false,
      startedAt: new Date(plan.createdAt).toISOString(),
      finishedAt: this.clock.iso(),
      output: plan.before === plan.after ? "No change needed" : plan.path + " the reviewed plan was applied to the file",
    });
    return this.store.save();
  }

  /** @param {string} projectId */
  check(projectId) {
    this.projects.get(projectId);
    const checks = [];
    for (const name of PROJECT_JSON_FILES) {
      if (!this.files.exists(projectId, name)) {
        checks.push({ file: name, status: "not-applicable", detail: "File missing; not treated as required" });
        continue;
      }
      try {
        JSON.parse(this.files.read(projectId, name).content);
        checks.push({ file: name, status: "passed", detail: "JSON syntax is valid" });
      } catch (e) {
        checks.push({ file: name, status: "failed", detail: /** @type {Error} */ (e).message });
      }
    }
    this.store.state().runs.push({
      id: this.newId(),
      projectId,
      type: "control",
      name: "Project JSON syntax check",
      version: FEATURE_VERSION,
      model: false,
      status: checks.some((c) => c.status === "failed") ? "failed" : "passed",
      startedAt: this.clock.iso(),
      finishedAt: this.clock.iso(),
      output: JSON.stringify(checks, null, 2),
    });
    return this.store.save();
  }
}

module.exports = { FeaturePackageService };
