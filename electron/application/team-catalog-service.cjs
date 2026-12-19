// @ts-check
const { createHash } = require("node:crypto");

const BRANCH = /^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,100}$/;
/** @param {string} text */
const hash = (text) => createHash("sha256").update(text).digest("hex");

/** Shares the catalog through a team Git repository: download only proposes, writing only touches the catalog file (no commit, push or hooks). */
class TeamCatalogService {
  /**
   * @param {{
   *   store: import("./store.cjs").Store,
   *   repo: ReturnType<typeof import("../infrastructure/team-repository.cjs").teamRepository>,
   *   catalog: { preview: (raw: any) => unknown, exportCatalog: () => unknown },
   *   now?: () => string,
   * }} deps
   */
  constructor({ store, repo, catalog, now = () => new Date().toISOString() }) {
    this.store = store;
    this.repo = repo;
    this.catalog = catalog;
    this.now = now;
    /** @type {{ hash: string, previousHash: string | null, target: string, content: string } | undefined} */
    this.pendingPlan = undefined;
  }

  /** @param {string[]} args */
  git(args) {
    const folder = this.store.state().team?.path;
    if (!folder) return Promise.reject(Error("Link the team Git repository first"));
    return this.repo.git(folder, args);
  }

  /** @param {string} folder @param {string} [branch] */
  async connect(folder, branch = "main") {
    if (typeof branch !== "string" || !BRANCH.test(branch) || branch.includes("..")) throw Error("Invalid remote branch");
    const top = await this.repo.topLevel(folder);
    this.store.state().team = { path: top, branch, lastFetched: null, remoteCommit: null };
    return this.store.save();
  }

  async download() {
    await this.git(["fetch", "origin"]);
    const data = this.store.state();
    const ref = "origin/" + data.team.branch;
    const content = await this.git(["show", ref + ":" + this.repo.CATALOG_FILE]);
    if (Buffer.byteLength(content) > this.repo.MAX_CATALOG_BYTES) throw Error("The catalog exceeds the 2MB limit");
    this.catalog.preview(JSON.parse(content));
    data.team.lastFetched = this.now();
    data.team.remoteCommit = (await this.git(["rev-parse", ref])).trim();
    return this.store.save();
  }

  plan() {
    const data = this.store.state();
    if (!data.team) throw Error("No team repository linked");
    const target = this.repo.catalogPath(data.team.path);
    const previous = this.repo.readCatalog(target, "The catalog path or size is not safe");
    const content = JSON.stringify(this.catalog.exportCatalog(), null, 2);
    this.pendingPlan = { hash: hash(content), previousHash: previous === null ? null : hash(previous), target, content };
    return {
      file: this.repo.CATALOG_FILE,
      previous,
      content,
      hash: this.pendingPlan.hash,
      effects: [
        "Only the catalog file is written",
        "No commit/push and no hooks run",
        "Personal project mappings, task/usage/log and credential stores are not added; review the selected package contents separately",
      ],
    };
  }

  /** @param {string} planHash */
  write(planHash) {
    const plan = this.pendingPlan;
    if (!plan || plan.hash !== planHash || hash(JSON.stringify(this.catalog.exportCatalog(), null, 2)) !== plan.hash) throw Error("The catalog plan changed; review it again");
    const text = this.repo.readCatalog(plan.target, "The catalog path or size changed");
    const current = text === null ? null : hash(text);
    if (current !== plan.previousHash) throw Error("The team catalog file changed; compare again");
    this.repo.writeCatalog(plan.target, this.store.state().team.path, plan.content, current === null);
    this.pendingPlan = undefined;
    return this.store.save();
  }
}

module.exports = { TeamCatalogService };
