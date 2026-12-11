module.exports = {
  async handoff(projectId, taskId) {
    const p = this.project(projectId),
      task = this.taskForProject(taskId, projectId);
    const sessions = this.data.sessions.filter(
      (s) =>
        (require("./source-ownership.cjs").overlaps(
          this,
          s.projectId,
          projectId,
        ) ||
          s.taskId === taskId) &&
        s.status === "running",
    );
    if (sessions.some((s) => s.provider !== "shell"))
      throw Error("Stop the agent terminals in the project before the handoff");
    if (
      this.data.agentSessions.some(
        (s) =>
          (require("./source-ownership.cjs").overlaps(
            this,
            s.projectId,
            projectId,
          ) ||
            s.taskId === taskId) &&
          s.status !== "disconnected",
      )
    )
      throw Error("Close the programmatic agent connection before the handoff");
    const content = await this.handoffContent(projectId, taskId);
    if (
      (this._agentPending?.() || []).some(s => s.provider !== "shell" && require("./source-ownership.cjs").overlaps(this, s.projectId, projectId)) ||
      [...(this._agents?.starting || [])].some(id => require("./source-ownership.cjs").overlaps(this, id, projectId)) ||
      this.data.sessions.some(
        (s) =>
          s.provider !== "shell" &&
          s.status === "running" &&
          require("./source-ownership.cjs").overlaps(
            this,
            s.projectId,
            projectId,
          ),
      ) ||
      [...(this._agents?.clients.values() || [])].some((c) =>
        require("./source-ownership.cjs").overlaps(
          this,
          c.record.projectId,
          projectId,
        ),
      )
    )
      throw Error(
        "An agent started during the handoff; stop it first and prepare again",
      );
    const relative =
      "arkelab-handoff-" +
      task.id +
      "-" +
      require("node:crypto").randomUUID().slice(0, 8) +
      ".md";
    return this.fileWrite(projectId, relative, content, null);
  },
};
