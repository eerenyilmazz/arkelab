const { createHash } = require("node:crypto");
module.exports = {
  async handoffContent(projectId, taskId, detail = {}) {
    const p = this.project(projectId),
      task = this.taskForProject(taskId, projectId);
    let git, index;
    try {
      git = await this.git(projectId, "status");
    } catch {
      git = "Could not verify the Git status";
    }
    try {
      index = await this.contextIndexAsync(projectId, true);
    } catch {
      index = null;
    }
    const digest = (value) =>
      createHash("sha256").update(JSON.stringify(value)).digest("hex");
    const decisions = this.data.decisions
      .filter((d) => d.projectId === projectId)
      .slice(-20)
      .map((d) => {
        let current;
        try {
          current = this.fileRead(projectId, d.file).hash;
        } catch {
          current = "not verified";
        }
        return `${d.title} · ${d.file} · ${d.verification} · document hash: ${current} · saved source: ${JSON.stringify(d.source)}`;
      });
    const runs = this.data.runs.filter((r) => r.taskId === task.id).slice(-30);
    const integration = this.data.integrations.find(
      (i) => i.id === task.integrationId,
    );
    return [
      "# Model-free handoff record",
      `Date: ${new Date().toISOString()}`,
      "Record format: 1",
      `Project: ${p.name} (${p.id})`,
      `Task: ${task.title} (${task.id})`,
      `Task hash: ${digest(task)}`,
      detail.threadId
        ? `Previous native thread / turn: ${detail.threadId} / ${detail.turnId}`
        : "Previous native thread: not guaranteed by the record",
      "",
      "## Purpose and acceptance",
      task.description || "Purpose details not given",
      task.acceptance || "Acceptance criteria not given",
      "",
      "## Done / remaining work",
      `Task status: ${task.status}`,
      `Agent finished: ${!!task.agentFinished}; user test statement: ${!!task.testsPassed}; human review: ${!!task.humanReviewed}; merge: ${!!task.merged}`,
      `Next step: ${task.nextStep || p.presentation?.nextStep || "Not specified"}`,
      `Blockers (user statement): ${p.presentation?.blockers || "Not specified"}`,
      "",
      "## Branch / worktree and current changes",
      p.branch || "No saved worktree branch info; verify the Git output",
      git,
      "",
      "## Source freshness",
      index
        ? `${index.indexedAt} · ${index.indexedCount} files · index ${index.truncated ? "incomplete/limited" : "within the allowed scope"} · hash ${digest(
            Object.entries(index.entries)
              .map(([f, e]) => [f, e.hash])
              .sort(),
          )}`
        : "Could not verify the source index",
      "",
      "## Tests, checks and failed attempts",
      ...(runs.length
        ? runs.map(
            (r) =>
              `${r.id} · ${r.name} · ${r.status} · ${r.finishedAt || "end unknown"}`,
          )
        : ["No related run record; tests are not assumed to have passed"]),
      "",
      "## Decisions and evidence references",
      ...(decisions.length ? decisions : ["No saved decisions"]),
      "",
      "## Pinned knowledge packages",
      ...Object.entries(p.pins || {}).map(
        ([id, pin]) => `${id}@${pin.version} · ${pin.hash}`,
      ),
      "",
      "## Resource links",
      task.remoteId && integration?.type === "jira"
        ? `${integration.site}/browse/${task.remoteId.split(":").at(-1)}`
        : "No linked remote task or it could not be verified",
      "",
      "## Verification order for the new agent",
      "First verify the current files, Git status, the sources of related decisions and test results. Don't start new writes if the previous agent is working on the same source. Don't skip pending human approvals. Check the remote result before repeating an uncertain push, Jira creation or other external side effect.",
      "",
      "## Unknowns and cost",
      "This record is not a native session transfer or an AI summary. No model was called; the new agent's reading cost may be extra. Raw terminal/agent output and credentials were not added. User statements, real test results and unknowns do not replace one another.",
    ].join("\n");
  },
};
