const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { CodexRpc } = require("./codex-rpc.cjs");
const { overlaps } = require("./source-ownership.cjs");
const hash = (value) =>
  createHash("sha256")
    .update(JSON.stringify(value ?? null))
    .digest("hex");
const busy = (r) =>
  [
    "starting",
    "running",
    "waiting-approval",
    "interrupting",
    "uncertain",
  ].includes(r.status);
const at = () => new Date().toISOString();
class Agents {
  constructor(
    services,
    factory = (cwd) => new CodexRpc(cwd),
    changed = () => {},
  ) {
    this.s = services;
    this.factory = factory;
    this.changed = changed;
    this.clients = new Map();
    this.starting = new Set();
    this.closing = false;
  }
  async connect(projectId, taskId, resumeId, sandbox = "read-only") {
    const s = this.s,
      project = s.project(projectId);
    if (!["read-only", "workspace-write"].includes(sandbox))
      throw Error("Unsupported agent access mode");
    if (taskId) s.taskForProject(taskId, projectId);
    if (this.closing) throw Error("The app is closing");
    const external = [
      ...s.data.sessions.filter(
        (r) => r.provider !== "shell" && r.status === "running",
      ),
      ...(s._agentPending?.() || []).filter((r) => r.provider !== "shell"),
    ];
    if (this.clients.size + external.length >= s.executionLimit("maxAgents"))
      throw Error("Concurrent agent limit reached");
    if (
      [...this.starting].some((id) => overlaps(s, id, projectId)) ||
      [...this.clients.values()].some((c) =>
        overlaps(s, c.record.projectId, projectId),
      ) ||
      external.some((r) => overlaps(s, r.projectId, projectId))
    )
      throw Error(
        "An agent is already open in this project or a nested source folder; use a separate worktree or stop the existing agent",
      );
    if (
      taskId &&
      (s.data.sessions.some(
        (r) =>
          r.taskId === taskId &&
          r.provider !== "shell" &&
          r.status === "running",
      ) ||
        [...this.clients.values()].some((c) => c.record.taskId === taskId))
    )
      throw Error("The task has another live agent");
    let record = resumeId
      ? s.data.agentSessions.find(
          (r) => r.id === resumeId && r.projectId === projectId,
        )
      : null;
    if (resumeId && (!record || !record.threadId))
      throw Error("No continue record found for this project");
    this.starting.add(projectId);
    let client;
    try {
      record ||= {
        id: randomUUID(),
        projectId,
        taskId: taskId || null,
        provider: "codex-appserver",
        type: "programmatic-agent",
        createdAt: at(),
        turns: [],
      };
      if (!s.data.agentSessions.some((r) => r.id === record.id))
        s.data.agentSessions.push(record);
      record.status = "connecting";
      record.sandbox = sandbox;
      record.error = null;
      s.save();
      const rpc = this.factory(project.path);
      client = {
        rpc,
        record,
        items: new Map(),
        pending: new Map(),
        output: "",
        turnId: null,
        sequence: 0,
      };
      this.clients.set(record.id, client);
      rpc.on("message", (message) => {
        try {
          this.message(client, message);
        } catch (e) {
          record.error = e.message;
          rpc.close();
        }
      });
      rpc.on("fault", (error) => {
        if (record.status !== "disconnected") record.error = error.message;
      });
      rpc.on("closed", () => this.disconnected(client));
      const metadata = await rpc.initialize();
      record.server = { userAgent: metadata?.userAgent || null };
      if (this.closing) throw Error("The app is closing");
      if (
        this.clients.size +
          s.data.sessions.filter(
            (r) => r.provider !== "shell" && r.status === "running",
          ).length +
          (s._agentPending?.() || []).filter((r) => r.provider !== "shell")
            .length >
        s.executionLimit("maxAgents")
      )
        throw Error("The agent limit changed; try again");
      const common = {
        cwd: project.path,
        sandbox,
        approvalPolicy: "on-request",
      };
      const response = record.threadId
        ? await rpc.call("thread/resume", {
            ...common,
            threadId: record.threadId,
            excludeTurns: true,
          })
        : await rpc.call("thread/start", common);
      if (!response?.thread?.id)
        throw Error("The app-server gave no thread ID");
      if (response.thread.status?.type === "active")
        throw Error("The native session is still active; no new turn was started");
      if (
        response.thread.cwd &&
        path.resolve(response.thread.cwd).toLowerCase() !==
          path.resolve(project.path).toLowerCase()
      )
        throw Error("The native session's working directory does not match the project");
      record.threadId = response.thread.id;
      record.model = response.model || null;
      record.instructionSources = response.instructionSources || [];
      record.status = "idle";
      record.connectedAt = at();
      s.save();
      return s.data;
    } catch (e) {
      if (client) {
        await client.rpc.close();
        this.disconnected(client);
      }
      if (record) {
        record.status = "disconnected";
        record.error = e.message;
        s.save();
      }
      throw e;
    } finally {
      this.starting.delete(projectId);
    }
  }
  client(id) {
    const c = this.clients.get(id);
    if (!c)
      throw Error(
        "The agent connection is not live; reconnect from the saved session",
      );
    this.s.project(c.record.projectId);
    return c;
  }
  append(c, text) {
    c.output = (c.output + text).slice(-200000);
  }
  async send(id, text, kind = "manual", attachmentIds = []) {
    const c = this.client(id);
    if (
      !["idle", "failed", "limit-waiting"].includes(c.record.status) ||
      busy(c.record) ||
      c.pending.size
    )
      throw Error("Resolve the active job or approval first");
    if (
      typeof text !== "string" ||
      !text.trim() ||
      Buffer.byteLength(text) > 32000
    )
      throw Error("Agent input must be 1–32000 bytes");
    if (kind === "manual" && c.record.limitWait)
      c.record.limitWait.state = "cancelled";
    c.requestKind = kind;
    const attachedInputs = this.attachmentInputs(id, attachmentIds);
    c.record.status = "starting";
    c.record.error = null;
    this.s.save();
    try {
      const result = await c.rpc.call("turn/start", {
        threadId: c.record.threadId,
        input: [{ type: "text", text }, ...attachedInputs],
      });
      if (!result?.turn?.id) throw Error("Could not get the turn ID");
      if (
        !c.record.turns.some(
          (t) => t.id === result.turn.id && t.status !== "running",
        )
      )
        c.turnId ||= result.turn.id;
      if (c.record.status === "starting") c.record.status = "running";
      this.s.save();
      return this.s.data;
    } catch (e) {
      c.record.status = "uncertain";
      c.record.error = e.message;
      this.s.save();
      throw e;
    }
  }
  approval(c, message) {
    const p = message.params || {},
      supported = [
        "item/commandExecution/requestApproval",
        "item/fileChange/requestApproval",
        "item/tool/requestUserInput",
      ].includes(message.method);
    if (
      !supported ||
      p.threadId !== c.record.threadId ||
      !c.turnId ||
      p.turnId !== c.turnId ||
      Buffer.byteLength(JSON.stringify(p)) > 256000
    ) {
      c.rpc.write({
        id: message.id,
        error: {
          code: -32601,
          message:
            "ArkeLab does not support this request type or context; no automatic permission given",
        },
      });
      this.append(
        c,
        "\nUnsupported provider request: " + message.method + "\n",
      );
      return;
    }
    if (c.pending.has(String(message.id))) return;
    const payload = {
      method: message.method,
      params: p,
      item: c.items.get(p.itemId) || null,
    };
    if (this.s.data.approvals.length >= 500)
      this.s.data.approvals = this.s.data.approvals
        .filter((a) => ["pending", "responding"].includes(a.status))
        .slice(-400);
    const a = {
      id: randomUUID(),
      sessionId: c.record.id,
      projectId: c.record.projectId,
      taskId: c.record.taskId,
      threadId: p.threadId,
      turnId: p.turnId,
      itemId: p.itemId,
      wireId: message.id,
      payload,
      hash: hash(payload),
      status: "pending",
      createdAt: at(),
    };
    c.pending.set(String(message.id), a);
    this.s.data.approvals.push(a);
    c.record.status = "waiting-approval";
    this.s.save();
    this.changed();
  }
  invalidate(c, reason, wireId) {
    for (const [key, a] of c.pending)
      if (wireId === undefined || String(wireId) === key) {
        a.status = reason;
        a.resolvedAt = at();
        c.pending.delete(key);
      }
  }
  message(c, m) {
    if (m.id !== undefined && m.method) return this.approval(c, m);
    const p = m.params || {},
      r = c.record;
    if (m.method === "account/rateLimits/updated") {
      r.quota = { ...p, observedAt: at(), source: "codex-appserver" };
      this.s.save();
      this.changed();
      return;
    }
    if (p.threadId !== r.threadId) return;
    if (m.method === "turn/started") {
      c.turnId = p.turn.id;
      r.status = "running";
      if (!r.turns.some((t) => t.id === c.turnId)) {
        r.turns.push({
          id: c.turnId,
          status: "running",
          kind: c.requestKind || "native",
          startedAt: at(),
        });
        r.turns = r.turns.slice(-1000);
      }
    } else if (m.method === "item/started" || m.method === "item/completed") {
      const duplicate =
        p.item?.id && hash(c.items.get(p.item.id)) === hash(p.item);
      if (p.item?.id) c.items.set(p.item.id, p.item);
      if (
        !duplicate &&
        m.method === "item/completed" &&
        p.item?.type === "agentMessage"
      )
        this.append(c, "\n" + (p.item.text || "") + "\n");
    } else if (m.method === "item/agentMessage/delta") {
      // Final item text is authoritative; do not count or concatenate streamed deltas twice.
      c.preview = String(p.delta || "").slice(-8000);
    } else if (m.method === "thread/tokenUsage/updated") this.usage(c, p);
    else if (m.method === "serverRequest/resolved") {
      this.invalidate(c, "resolved", p.requestId);
      if (!c.pending.size && r.status === "waiting-approval" && c.turnId)
        r.status = "running";
    } else if (m.method === "turn/completed") {
      if (r.lastCompletedTurnId === p.turn.id) return;
      r.lastCompletedTurnId = p.turn.id;
      r.lastTurnAwaitedApproval = c.pending.size > 0;
      this.invalidate(c, "expired");
      const turn = r.turns.find((t) => t.id === p.turn.id);
      if (turn)
        Object.assign(turn, { status: p.turn.status, finishedAt: at() });
      r.status =
        p.turn.status === "completed"
          ? "idle"
          : p.turn.status === "interrupted"
            ? "idle"
            : "failed";
      r.error = p.turn.error?.message || null;
      r.errorInfo = p.turn.error?.codexErrorInfo || null;
      c.turnId = null;
      this.persist(c);
      c.policyPreparation = this.policyOnLimit(c, p.turn.id).catch((error) => {
        r.error = "Policy check failed: " + error.message;
        this.s.save();
        this.changed();
      });
    } else if (m.method === "error") {
      r.error = p.error?.message || p.message || "Provider error";
    }
    r.lastEventAt = at();
    if (m.method !== "item/agentMessage/delta") {
      this.s.save();
      this.changed();
    }
  }
  usage(c, p) {
    const total = p.tokenUsage?.total;
    if (
      !total ||
      !Number.isSafeInteger(total.inputTokens) ||
      !Number.isSafeInteger(total.outputTokens) ||
      total.inputTokens < 0 ||
      total.outputTokens < 0
    )
      return;
    const eventId = "thread:" + c.record.threadId;
    let row = this.s.data.usage.find(
      (e) => e.source === "codex-appserver-cumulative" && e.eventId === eventId,
    );
    if (!row) {
      row = {
        source: "codex-appserver-cumulative",
        eventId,
        provider: "codex",
        quality: "measured",
        projectId: c.record.projectId,
        sessionId: c.record.id,
        taskId: c.record.taskId,
        model: c.record.model,
      };
      this.s.data.usage.push(row);
    }
    if (row.input > total.inputTokens || row.output > total.outputTokens) {
      c.record.usageWarning =
        "The provider's cumulative counter went backwards; the previous measurement is kept";
      return;
    }
    Object.assign(row, {
      input: total.inputTokens,
      output: total.outputTokens,
      cachedInput: total.cachedInputTokens ?? null,
      cacheWriteInput: total.cacheWriteInputTokens ?? null,
      reasoningOutput: total.reasoningOutputTokens ?? null,
      at: at(),
      counterKind: "thread-cumulative",
      contextWindow: p.tokenUsage.modelContextWindow ?? null,
    });
    c.record.usage = {
      input: row.input,
      output: row.output,
      cachedInput: row.cachedInput,
      source: row.source,
      quality: row.quality,
    };
  }
  async respond(id, approvalId, fingerprint, decision, answers) {
    const c = this.client(id),
      a = this.s.data.approvals.find(
        (a) => a.id === approvalId && a.sessionId === id,
      );
    if (
      !a ||
      a.status !== "pending" ||
      c.pending.get(String(a.wireId)) !== a ||
      a.hash !== fingerprint ||
      hash(a.payload) !== fingerprint ||
      a.turnId !== c.turnId
    )
      throw Error("The approval is no longer valid; review the current request");
    if (a.payload.item && hash(c.items.get(a.itemId)) !== hash(a.payload.item))
      throw Error("The operation content changed; the old approval cannot be applied");
    let result;
    if (a.payload.method === "item/tool/requestUserInput") {
      result = { answers: {} };
      for (const question of a.payload.params.questions || []) {
        const value = answers?.[question.id];
        if (typeof value !== "string" || !value.trim() || value.length > 8000)
          throw Error("A reply is required for each question");
        result.answers[question.id] = { answers: [value] };
      }
    } else {
      if (!["accept", "decline", "cancel"].includes(decision))
        throw Error("Invalid approval decision");
      result = { decision };
    }
    a.status = "responding";
    a.respondedAt = at();
    this.s.save();
    c.record.status = "running";
    try {
      c.rpc.write({ id: a.wireId, result });
    } catch (error) {
      c.record.status = "uncertain";
      c.record.error =
        "The result of the approval reply is uncertain; no automatic retry: " +
        error.message;
      this.s.save();
      throw error;
    }
    return this.s.save();
  }
  async interrupt(id) {
    const c = this.client(id);
    if (!c.turnId) throw Error("No active turn found to stop");
    this.invalidate(c, "expired");
    c.record.status = "interrupting";
    this.s.save();
    await c.rpc.call("turn/interrupt", {
      threadId: c.record.threadId,
      turnId: c.turnId,
    });
    return this.s.data;
  }
  async quota(id) {
    const c = this.client(id);
    const result = await c.rpc.call("account/rateLimits/read");
    c.record.quota = { ...result, observedAt: at(), source: "codex-appserver" };
    return this.s.save();
  }
  persist(c) {
    const folder = path.join(path.dirname(this.s.file), "agent-logs");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, c.record.id + ".txt"), c.output);
  }
  disconnected(c) {
    if (this.clients.get(c.record.id) !== c) return;
    this.invalidate(c, "expired");
    c.record.status = "disconnected";
    c.record.disconnectedAt = at();
    this.clients.delete(c.record.id);
    this.persist(c);
    this.s.save();
    this.changed();
  }
  async close(id) {
    const c = this.client(id);
    await c.rpc.close();
    this.disconnected(c);
    return this.s.data;
  }
  snapshot(projectId) {
    this.s.project(projectId);
    return this.s.data.agentSessions
      .filter((r) => r.projectId === projectId)
      .map((r) => ({
        ...r,
        live: this.clients.has(r.id),
        output: this.clients.get(r.id)?.output || "",
        preview: this.clients.get(r.id)?.preview || "",
      }));
  }
  async shutdown() {
    this.closing = true;
    await Promise.allSettled(
      [...this.clients.values()].map(async (c) => {
        await c.rpc.close();
        this.disconnected(c);
      }),
    );
  }
}
Object.assign(Agents.prototype, require("./agent-policies.cjs"));
Object.assign(Agents.prototype, require("./agent-attachments.cjs"));
module.exports = { Agents };
