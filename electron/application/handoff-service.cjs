// @ts-check

const HANDOFF_ID_LENGTH = 8;

/**
 * Writes a handoff note for a task once no agent works on the project's source.
 * Agent activity is checked again after the content is prepared, because an agent may start meanwhile.
 */
class HandoffService {
  /**
   * @param {{
   *   store: import("./store.cjs").Store,
   *   projects: { get: (id: string) => object },
   *   tasks: { forProject: (taskId: string, projectId: string) => { id: string } },
   *   overlaps: (a: string, b: string) => boolean,
   *   agents: { pending: () => Array<{ provider: string, projectId: string }>, starting: () => Iterable<string>, clientProjects: () => Iterable<string> },
   *   content: (projectId: string, taskId: string) => Promise<string>,
   *   files: { write: (projectId: string, path: string, content: string, expectedHash: null) => unknown },
   *   newId: () => string,
   * }} deps
   */
  constructor(deps) {
    this.deps = deps;
  }

  /** @param {string} projectId @param {string} taskId */
  async write(projectId, taskId) {
    const { store, projects, tasks, overlaps, agents, content, files, newId } = this.deps;
    projects.get(projectId);
    const task = tasks.forProject(taskId, projectId);
    const data = store.state();
    /** @param {{ projectId: string, taskId?: string }} s */
    const related = (s) => overlaps(s.projectId, projectId) || s.taskId === taskId;
    if (data.sessions.some((/** @type {any} */ s) => related(s) && s.status === "running" && s.provider !== "shell"))
      throw Error("Stop the agent terminals in the project before the handoff");
    if (data.agentSessions.some((/** @type {any} */ s) => related(s) && s.status !== "disconnected"))
      throw Error("Close the programmatic agent connection before the handoff");
    const text = await content(projectId, taskId);
    const touches = (/** @type {string} */ id) => overlaps(id, projectId);
    if (
      agents.pending().some((s) => s.provider !== "shell" && touches(s.projectId)) ||
      [...agents.starting()].some(touches) ||
      data.sessions.some((/** @type {any} */ s) => s.provider !== "shell" && s.status === "running" && touches(s.projectId)) ||
      [...agents.clientProjects()].some(touches)
    )
      throw Error("An agent started during the handoff; stop it first and prepare again");
    const relative = "arkelab-handoff-" + task.id + "-" + newId().slice(0, HANDOFF_ID_LENGTH) + ".md";
    return files.write(projectId, relative, text, null);
  }
}

module.exports = { HandoffService };
