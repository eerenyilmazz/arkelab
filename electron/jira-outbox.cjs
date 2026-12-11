const { randomUUID } = require("node:crypto");
const now = () => new Date().toISOString();
const pending = new Set([
  "queued",
  "sending",
  "uncertain",
  "conflict",
  "blocked",
]);
module.exports = {
  jiraConnection(id) {
    const c = this.connection(id);
    if (c.type !== "jira" || !c.ui) throw Error("Jira UI access must be on");
    c.outbox ||= [];
    return c;
  },
  issueKey(c, key) {
    if (
      typeof key !== "string" ||
      !key.startsWith(c.projectKey + "-") ||
      !/^\w+-[1-9][0-9]*$/.test(key)
    )
      throw Error("The task does not belong to this Jira project");
    return encodeURIComponent(key);
  },
  async jiraReadIssue(c, key) {
    const issue = await this.request(
      c,
      `/rest/api/3/issue/${this.issueKey(c, key)}?fields=summary,status,updated,project,assignee,created,duedate`,
    ).catch(error => {
      if (error.status !== 404) throw error;
      const unavailable = Error(key + " was not found in Jira or access was removed.");
      unavailable.status = 404;
      throw unavailable;
    });
    if (
      issue.key !== key ||
      issue.fields?.project?.key !== c.projectKey ||
      !issue.fields?.updated ||
      !issue.fields?.status?.id
    )
      throw Error("Could not verify the remote task scope or version");
    return issue;
  },
  async jiraTransitions(id, key) {
    const c = this.jiraConnection(id),
      issue = await this.jiraReadIssue(c, key);
    const result = await this.request(
      c,
      `/rest/api/3/issue/${this.issueKey(c, key)}/transitions?expand=transitions.fields`,
    );
    const plan = {
      id: randomUUID(),
      key,
      createdAt: Date.now(),
      title: issue.fields.summary,
      expectedUpdated: issue.fields.updated,
      fromId: String(issue.fields.status.id),
      from: issue.fields.status.name,
      transitions: (result.transitions || [])
        .filter((t) => t.id && t.to?.id)
        .map((t) => ({
          id: String(t.id),
          name: t.name,
          toId: String(t.to.id),
          to: t.to.name,
          requiresFields: Object.values(t.fields || {}).some(
            (f) => f.required && !f.hasDefaultValue,
          ),
        })),
    };
    c.transitionPlans = [...(c.transitionPlans || []).slice(-19), plan];
    this.s.save();
    return plan;
  },
  jiraEnqueue(id, planId, transitionId) {
    const c = this.jiraConnection(id);
    const plan = c.transitionPlans?.find((p) => p.id === planId);
    if (!plan || Date.now() - plan.createdAt > 15 * 60000)
      throw Error(
        "Fetch the status options again to prepare a current plan",
      );
    const transition = plan.transitions.find((t) => t.id === transitionId);
    if (!transition || transition.requiresFields)
      throw Error("The transition needs extra fields; apply it in Jira");
    // Same immutable plan can only produce one operation, including after restart.
    const existing = c.outbox.find((o) => o.planId === planId);
    if (existing) return this.s.data;
    // A conflicted/blocked operation never reached Jira; a fresh plan re-read the remote state, so it supersedes them instead of locking the task forever.
    for (const o of c.outbox)
      if (o.key === plan.key && (o.status === "conflict" || o.status === "blocked")) {
        o.status = "cancelled";
        o.updatedAt = now();
        o.message = "Dropped because a new plan was prepared; no remote operation was done";
        o.events.push({ at: o.updatedAt, message: o.message });
      }
    if (c.outbox.some((o) => o.key === plan.key && pending.has(o.status)))
      throw Error("Resolve the pending operation for this task first");
    if (c.outbox.length >= 1000)
      throw Error("Queue history limit reached");
    c.outbox.push({
      id: randomUUID(),
      planId,
      key: plan.key,
      type: "transition",
      title: plan.title,
      expectedUpdated: plan.expectedUpdated,
      fromId: plan.fromId,
      from: plan.from,
      transitionId: transition.id,
      toId: transition.toId,
      to: transition.to,
      status: "queued",
      attempts: 0,
      createdAt: now(),
      events: [{ at: now(), message: "Queued by the user" }],
    });
    return this.s.save();
  },
  async jiraExecute(id, operationId) {
    if (
      this.connection(id).outbox?.find((o) => o.id === operationId)?.type ===
      "create"
    )
      return this.jiraCreateExecute(id, operationId);
    const c = this.jiraConnection(id),
      o = c.outbox.find((o) => o.id === operationId);
    if (!o) throw Error("Queue operation not found");
    this.s._jiraLocks ||= new Set();
    if (this.s._jiraLocks.has(id))
      throw Error("A queue operation is running on the connection");
    if (!["queued", "sending", "uncertain"].includes(o.status))
      throw Error("This operation cannot be sent; prepare a new plan");
    if (o.nextAttemptAt && Date.now() < o.nextAttemptAt)
      throw Error("The service wait time has not elapsed yet");
    this.s._jiraLocks.add(id);
    const record = (status, message) => {
      o.status = status;
      o.updatedAt = now();
      o.message = message;
      o.events.push({ at: o.updatedAt, message });
      this.s.save();
    };
    try {
      let issue;
      try {
        issue = await this.jiraReadIssue(c, o.key);
      } catch (e) {
        o.nextAttemptAt = Date.now() + (e.retryAfter || 30) * 1000;
        record(
          o.status === "queued"
            ? e.status === 401 || e.status === 403 || e.status === 404
              ? "blocked"
              : "queued"
            : "uncertain",
          "Not sent; could not read the remote status: " + e.message,
        );
        return this.s.data;
      }
      if (String(issue.fields.status.id) === o.toId) {
        o.observedUpdated = issue.fields.updated;
        record(
          "completed",
          "The target status was verified remotely; no rewrite was done",
        );
        return this.s.data;
      }
      if (o.status === "sending" || o.status === "uncertain") {
        record(
          "conflict",
          "The previous send's result is uncertain; the current status does not match the target. Review the Jira history and prepare a new plan",
        );
        return this.s.data;
      }
      // A comment or field edit bumps `updated` but leaves the status the plan was made from; only a status change is a real conflict.
      o.observedUpdated = issue.fields.updated;
      if (String(issue.fields.status.id) !== o.fromId) {
        record(
          "conflict",
          "The remote task's status changed after the plan; not sent",
        );
        return this.s.data;
      }
      if (o.attempts >= 5) {
        record("blocked", "Retry limit reached; a new plan is required");
        return this.s.data;
      }
      let options;
      try {
        options = await this.request(
          c,
          `/rest/api/3/issue/${this.issueKey(c, o.key)}/transitions?expand=transitions.fields`,
        );
      } catch (e) {
        record(
          "queued",
          "Not sent; could not read transitions: " + e.message,
        );
        return this.s.data;
      }
      const transition = options.transitions?.find(
        (t) => String(t.id) === o.transitionId && String(t.to?.id) === o.toId,
      );
      if (
        !transition ||
        Object.values(transition.fields || {}).some(
          (f) => f.required && !f.hasDefaultValue,
        )
      ) {
        record(
          "conflict",
          "The transition is no longer valid or needs extra fields; not sent",
        );
        return this.s.data;
      }
      if (!c.ui) {
        record("blocked", "UI access was turned off; not sent");
        return this.s.data;
      }
      o.attempts++;
      o.nextAttemptAt = null;
      // Persist BEFORE network write. A crash leaves sending, which is reconciled read-only.
      record(
        "sending",
        "Sending started; if interrupted, the remote status will be read first",
      );
      try {
        await this.request(
          c,
          `/rest/api/3/issue/${this.issueKey(c, o.key)}/transitions`,
          { method: "POST", body: { transition: { id: o.transitionId } } },
        );
        const task = this.s.data.tasks.find(item => item.remoteId === c.id + ":" + o.key);
        if (task) {
          const board = require("./task-board.cjs");
          const category = transition.to.statusCategory?.key;
          task.remoteStatusId = o.toId;
          task.remoteStatus = transition.to.name || o.to;
          task.jiraAcceptedFromUpdated = issue.fields.updated;
          task.status = board.migrateStatus(board.columnForJiraStatus(task.remoteStatus) ||
            c.statusMapping?.[category] || (category === "done" ? "done" : category === "indeterminate" ? "in_progress" : "todo"));
        }
        record("completed", "Jira accepted the transition");
      } catch (e) {
        if (e.status === 429) {
          o.nextAttemptAt = Date.now() + (e.retryAfter || 60) * 1000;
          record(
            "queued",
            "Service limit; retry manually after waiting",
          );
        } else if (e.status >= 400 && e.status < 500)
          record("blocked", "Jira rejected the operation: " + e.message);
        else
          record(
            "uncertain",
            "The send result is uncertain; the next check will only read the remote status",
          );
      }
      return this.s.data;
    } finally {
      this.s._jiraLocks.delete(id);
    }
  },
  jiraCancel(id, operationId) {
    const c = this.jiraConnection(id),
      o = c.outbox.find((o) => o.id === operationId);
    if (
      !o ||
      this.s._jiraLocks?.has(id) ||
      ["sending", "uncertain", "completed"].includes(o.status)
    )
      throw Error("Check the remote status of the uncertain operation first");
    o.status = "cancelled";
    o.updatedAt = now();
    o.message = "Cancelled by the user; the remote operation was not undone";
    o.events.push({ at: o.updatedAt, message: o.message });
    return this.s.save();
  },
};
