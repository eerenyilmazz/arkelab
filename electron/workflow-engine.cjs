const { randomUUID, createHash } = require("node:crypto");
const stamp = () => new Date().toISOString();
module.exports = {
  async workflowSignature(projectId) {
    const index = await this.contextIndexAsync(projectId, true);
    if (index.truncated)
      throw Error("The source index must be complete for the review");
    return createHash("sha256")
      .update(
        JSON.stringify(
          Object.entries(index.entries)
            .map(([p, f]) => [p, f.hash])
            .sort(),
        ),
      )
      .digest("hex");
  },
  workflowCreate(name, projectId, steps, options = {}) {
    this.project(projectId);
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 80 ||
      !Array.isArray(steps) ||
      !steps.length ||
      steps.length > 20
    )
      throw Error("A workflow name and 1–20 steps are required");
    if (options.taskId) this.taskForProject(options.taskId, projectId);
    const normalized = steps.map((s) => {
      if (s.type === "review") return { type: s.type };
      if (s.type === "recipe" && /^[a-zA-Z0-9:_-]{1,80}$/.test(s.script || ""))
        return { type: s.type, script: s.script };
      if (
        s.type === "wait" &&
        Number.isInteger(s.seconds) &&
        s.seconds >= 1 &&
        s.seconds <= 86400
      )
        return { type: s.type, seconds: s.seconds };
      if (
        s.type === "condition" &&
        ["last-run-passed", "git-clean"].includes(s.condition)
      )
        return { type: s.type, condition: s.condition };
      if (
        s.type === "agent" &&
        options.allowModel === true &&
        typeof s.prompt === "string" &&
        s.prompt.trim() &&
        s.prompt.length <= 16000 &&
        this.data.agentSessions.some(
          (a) => a.id === s.sessionId && a.projectId === projectId,
        )
      )
        return {
          type: s.type,
          sessionId: s.sessionId,
          prompt: s.prompt.trim(),
        };
      throw Error(
        "Invalid step; an agent step needs explicit model permission and a connection belonging to this project",
      );
    });
    this.data.workflows.push({
      id: randomUUID(),
      name: name.trim(),
      projectId,
      taskId: options.taskId || null,
      steps: normalized,
      automatic: options.automatic === true,
      allowModel: options.allowModel === true,
      status: "idle",
      cursor: 0,
      events: [],
      createdAt: stamp(),
    });
    return this.save();
  },
  async workflowNext(id, approvalToken) {
    if (this._indexClosing)
      throw Error("The app is closing; the workflow step was not started");
    this._workflowLocks ||= new Set();
    if (this._workflowLocks.has(id))
      throw Error("The workflow step is already being processed");
    const w = this.data.workflows.find((w) => w.id === id);
    if (
      !w ||
      ["running", "completed", "failed", "cancelled"].includes(w.status)
    )
      throw Error("The workflow cannot advance; review the event log");
    this._workflowLocks.add(id);
    const event = (type, more = {}) =>
      w.events.push({ at: stamp(), type, step: w.cursor, ...more });
    try {
      const s = w.steps[w.cursor];
      if (!s) throw Error("Step not found");
      if (s.type === "review") {
        const signature = await this.workflowSignature(w.projectId);
        if (w.status === "cancelled") return this.data;
        if (w.status !== "waiting" || !w.reviewToken) {
          w.status = "waiting";
          w.reviewToken = randomUUID();
          w.reviewSignature = signature;
          event("human-review-required");
          return this.save();
        }
        if (signature !== w.reviewSignature) {
          w.reviewToken = randomUUID();
          w.reviewSignature = signature;
          event("review-source-changed");
          this.save();
          throw Error(
            "Source files changed; review the current state again",
          );
        }
        if (!approvalToken || approvalToken !== w.reviewToken)
          throw Error("Current human review approval is required");
        event("human-approved");
        delete w.reviewToken;
      } else if (s.type === "wait") {
        if (!w.waitUntil) {
          w.waitUntil = Date.now() + s.seconds * 1000;
          w.status = "waiting-time";
          event("wait-started", { until: w.waitUntil });
          return this.save();
        }
        if (Date.now() < w.waitUntil) return this.data;
        delete w.waitUntil;
        event("wait-completed");
      } else if (s.type === "condition") {
        const passed =
          s.condition === "git-clean"
            ? !(await this.git(w.projectId, "status"))
                .split(/\r?\n/)
                .filter((line) => line.trim() && !line.startsWith("## ")).length
            : [...this.data.runs]
                .reverse()
                .find(
                  (r) =>
                    r.projectId === w.projectId &&
                    (!w.taskId || r.taskId === w.taskId),
                )?.status === "passed";
        if (w.status === "cancelled") return this.data;
        event("condition", { condition: s.condition, passed });
        if (!passed) {
          w.status = "blocked";
          return this.save();
        }
      } else if (s.type === "agent") {
        if (!w.allowModel) throw Error("No permission to run models");
        if (w.status === "waiting-agent") {
          const r = this.data.agentSessions.find((a) => a.id === s.sessionId);
          if (this._agents?.clients.get(s.sessionId)?.turnId === w.activeTurnId)
            return this.data;
          if (
            r?.lastCompletedTurnId !== w.activeTurnId ||
            r?.turns.find((t) => t.id === w.activeTurnId)?.status !==
              "completed"
          )
            throw Error(
              "Could not verify the agent result; no automatic retry",
            );
          event("agent-completed", { turnId: w.activeTurnId });
          delete w.activeTurnId;
        } else {
          if (w.agentDispatchStarted)
            throw Error(
              "The previous agent send's result is uncertain; not resent",
            );
          if (!this._agents) throw Error("No programmatic agent connected");
          w.agentDispatchStarted = true;
          w.status = "running";
          event("agent-dispatch-started");
          this.save();
          await this._agents.send(s.sessionId, s.prompt, "workflow");
          const client = this._agents.client(s.sessionId);
          w.activeTurnId = client.turnId;
          if (w.status === "cancelled") {
            if (client.turnId) await this._agents.interrupt(s.sessionId);
            return this.data;
          }
          if (!w.activeTurnId)
            throw Error("Could not verify the agent turn ID; not resent");
          w.status = "waiting-agent";
          event("agent-started", { turnId: w.activeTurnId });
          return this.save();
        }
        delete w.agentDispatchStarted;
      } else {
        w.status = "running";
        this.save();
        const r = await this.recipeRun(
          w.projectId,
          s.script,
          w.taskId,
          (record) => {
            record.workflowId = w.id;
            w.activeRunId = record.id;
            this.save();
          },
        );
        event("recipe", { runId: r.id, result: r.status });
        delete w.activeRunId;
        if (w.status === "cancelled") return this.save();
        if (r.status !== "passed") {
          w.status = "failed";
          return this.save();
        }
      }
      w.cursor++;
      w.status = w.cursor === w.steps.length ? "completed" : "idle";
      return this.save();
    } catch (error) {
      if (w.status === "running" || w.status === "waiting-agent") {
        w.status = "failed";
        event("step-rejected", { message: error.message });
        this.save();
      }
      throw error;
    } finally {
      this._workflowLocks.delete(id);
    }
  },
  async workflowCancel(id) {
    const w = this.data.workflows.find((w) => w.id === id);
    if (!w || ["completed", "cancelled"].includes(w.status))
      throw Error("The workflow cannot be cancelled");
    w.status = "cancelled";
    w.automatic = false;
    delete w.reviewToken;
    w.events.push({ at: stamp(), type: "cancelled" });
    this.save();
    if (w.activeRunId && this._children?.has(w.activeRunId))
      await this.cancelRun(w.activeRunId);
    const step = w.steps[w.cursor],
      client = this._agents?.clients.get(step?.sessionId);
    if (client?.turnId && client.turnId === w.activeTurnId)
      await this._agents.interrupt(step.sessionId);
    return this.data;
  },
  async workflowTick() {
    if (this._workflowTick) return false;
    this._workflowTick = true;
    let changed = false;
    try {
      for (const w of this.data.workflows) {
        if (
          !w.automatic ||
          !["idle", "waiting-time", "waiting-agent"].includes(w.status) ||
          this._workflowLocks?.has(w.id)
        )
          continue;
        if (w.status === "waiting-time" && w.waitUntil > Date.now()) continue;
        if (
          w.status === "waiting-agent" &&
          this._agents?.clients.get(w.steps[w.cursor]?.sessionId)?.turnId ===
            w.activeTurnId
        )
          continue;
        try {
          await this.workflowNext(w.id);
        } catch (e) {
          w.status = "failed";
          w.events.push({
            at: stamp(),
            type: "automatic-stopped",
            message: e.message,
          });
          this.save();
        }
        changed = true;
      }
    } finally {
      this._workflowTick = false;
    }
    return changed;
  },
};
