// @ts-check
const { assertSearchInput, MAX_PROJECTS, MAX_RESULTS } = require("../domain/scope-search.cjs");

/** Searches the local text index of one project or of every saved project; no model is used. */
class ScopeSearchService {
  /**
   * @param {{
   *   projects: { get: (id: string) => { id: string, name?: string }, all: () => Array<{ id: string, name?: string }> },
   *   search: (projectId: string, query: string) => { results: any[], truncated?: boolean },
   * }} deps
   */
  constructor({ projects, search }) {
    this.projects = projects;
    this.search = search;
  }

  /** @param {{ type: string, id: string }} scope @param {string} query */
  run(scope, query) {
    assertSearchInput(query, scope);
    const allowed = scope.type === "project" ? [this.projects.get(scope.id)] : this.projects.all();
    const searched = allowed.slice(0, MAX_PROJECTS);
    /** @type {any[]} */ const results = [];
    /** @type {Array<{ projectId: string, message: string }>} */ const errors = [];
    let truncated = allowed.length > MAX_PROJECTS;
    for (const p of searched) {
      try {
        const value = this.search(p.id, query);
        truncated ||= /** @type {boolean} */ (value.truncated);
        for (const r of value.results)
          if (results.length < MAX_RESULTS) results.push({ ...r, projectId: p.id, projectName: p.name });
          else truncated = true;
      } catch (error) {
        errors.push({ projectId: p.id, message: /** @type {Error} */ (error).message });
      }
    }
    return { scope, results, errors, truncated, searchedProjects: searched.map((p) => p.id), source: "Local text index with the scope filter applied; no model" };
  }
}

module.exports = { ScopeSearchService };
