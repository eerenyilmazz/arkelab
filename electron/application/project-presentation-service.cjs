// @ts-check
const { buildPresentation } = require("../domain/project-presentation.cjs");

/** Saves the user-declared presentation of a project. */
class ProjectPresentationService {
  /**
   * @param {{
   *   store: import("./store.cjs").Store,
   *   projects: { get: (id: string) => Record<string, any> },
   *   columns: readonly string[],
   *   now?: () => string,
   * }} deps
   */
  constructor({ store, projects, columns, now = () => new Date().toISOString() }) {
    this.store = store;
    this.projects = projects;
    this.columns = columns;
    this.now = now;
  }

  /** @param {string} projectId @param {any} values */
  save(projectId, values) {
    const project = this.projects.get(projectId);
    project.presentation = buildPresentation(values, this.columns, this.now());
    return this.store.save();
  }
}

module.exports = { ProjectPresentationService };
