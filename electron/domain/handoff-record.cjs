// @ts-check
// Renders the model-free handoff record from facts gathered by the application layer.
const { createHash } = require("node:crypto");

/** @param {unknown} value */
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/**
 * @param {{
 *   now: string,
 *   p: Record<string, any>,
 *   task: Record<string, any>,
 *   detail: { threadId?: string, turnId?: string },
 *   git: string,
 *   index: { indexedAt: string, indexedCount: number, truncated: boolean, entries: Record<string, { hash: string }> } | null,
 *   runs: Array<Record<string, any>>,
 *   decisions: string[],
 *   integration: Record<string, any> | undefined,
 * }} facts
 * @returns {string}
 */
function renderHandoffRecord({ now, p, task, detail, git, index, runs, decisions, integration }) {
    return [
      "# Model-free handoff record",
      `Date: ${now}`,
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
}

/** One line per saved decision; `currentHash` is the document's hash now or "not verified". @param {Record<string, any>} d @param {string} currentHash */
const decisionLine = (d, currentHash) => `${d.title} · ${d.file} · ${d.verification} · document hash: ${currentHash} · saved source: ${JSON.stringify(d.source)}`;

module.exports = { renderHandoffRecord, decisionLine };
