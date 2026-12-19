// @ts-check
const { assertDecisionInput, buildDecision, decisionMarkdown } = require("../domain/decision.cjs");

/** Records a project decision as a Markdown file plus a personal record. */
class DecisionService {
  /**
   * @param {{
   *   store: import("./store.cjs").Store,
   *   projects: { get: (id: string) => Record<string, any> },
   *   files: { read: (projectId: string, path: string) => { path: string, hash: string }, write: (projectId: string, path: string, content: string, expectedHash: string | null) => unknown },
   *   newId: () => string,
   *   now?: () => string,
   * }} deps
   */
  constructor({ store, projects, files, newId, now = () => new Date().toISOString() }) {
    this.store = store;
    this.projects = projects;
    this.files = files;
    this.newId = newId;
    this.now = now;
  }

  /** @param {string} projectId @param {any} values */
  save(projectId, values) {
    this.projects.get(projectId);
    assertDecisionInput(values);
    const data = this.store.state();
    let source = null;
    if (values.sourcePath) {
      const file = this.files.read(projectId, values.sourcePath);
      source = { type: "file", path: file.path, hash: file.hash };
    }
    if (values.taskId) {
      const task = data.tasks.find((/** @type {any} */ t) => t.id === values.taskId && t.projectId === projectId);
      if (!task) throw Error("The source task does not belong to this project");
      source = { type: "task", id: task.id, title: task.title };
    }
    const record = buildDecision({ id: this.newId(), projectId, title: values.title, source, verified: !!values.verified, createdAt: this.now() });
    this.files.write(projectId, record.file, decisionMarkdown(record, values.content), null);
    data.decisions.push(record);
    return this.store.save();
  }
}

module.exports = { DecisionService };
