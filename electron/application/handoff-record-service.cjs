// @ts-check
const { renderHandoffRecord, decisionLine } = require("../domain/handoff-record.cjs");

const RECENT_DECISIONS = 20;
const RECENT_RUNS = 30;

/** Gathers the facts for a task's handoff record; no model is called. */
class HandoffRecordService {
  /**
   * @param {{
   *   store: import("./store.cjs").Store,
   *   projects: { get: (id: string) => Record<string, any> },
   *   tasks: { forProject: (taskId: string, projectId: string) => Record<string, any> },
   *   gitStatus: (projectId: string) => Promise<string>,
   *   sourceIndex: (projectId: string) => Promise<any>,
   *   fileHash: (projectId: string, path: string) => string,
   *   now?: () => string,
   * }} deps
   */
  constructor(deps) {
    this.deps = deps;
  }

  /** @param {string} projectId @param {string} taskId @param {{ threadId?: string, turnId?: string }} [detail] */
  async content(projectId, taskId, detail = {}) {
    const { store, projects, tasks, gitStatus, sourceIndex, fileHash, now = () => new Date().toISOString() } = this.deps;
    const p = projects.get(projectId);
    const task = tasks.forProject(taskId, projectId);
    let git, index;
    try {
      git = await gitStatus(projectId);
    } catch {
      git = "Could not verify the Git status";
    }
    try {
      index = await sourceIndex(projectId);
    } catch {
      index = null;
    }
    const data = store.state();
    const decisions = data.decisions
      .filter((/** @type {any} */ d) => d.projectId === projectId)
      .slice(-RECENT_DECISIONS)
      .map((/** @type {any} */ d) => {
        let current;
        try {
          current = fileHash(projectId, d.file);
        } catch {
          current = "not verified";
        }
        return decisionLine(d, current);
      });
    const runs = data.runs.filter((/** @type {any} */ r) => r.taskId === task.id).slice(-RECENT_RUNS);
    const integration = data.integrations.find((/** @type {any} */ i) => i.id === task.integrationId);
    return renderHandoffRecord({ now: now(), p, task, detail, git, index, runs, decisions, integration });
  }
}

module.exports = { HandoffRecordService };
