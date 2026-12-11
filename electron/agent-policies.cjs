const { createHash, randomUUID } = require("node:crypto");
const now = () => new Date().toISOString();
const quotaErrors = new Set(["usageLimitExceeded", "rateLimitExceeded"]);
const digest = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
module.exports = {
  async policySnapshot(c, handoffFile = null) {
    const index = await this.s.contextIndexAsync(c.record.projectId, true);
    if (index.truncated)
      throw Error(
        "The project index is limited; the file state cannot be fully verified for auto-continue",
      );
    const proof = {
      files: Object.entries(index.entries)
        .map(([name, file]) => [name, file.hash])
        .sort((a, b) => a[0].localeCompare(b[0])),
      pins: this.s.project(c.record.projectId).pins || {},
    };
    return handoffFile
      ? {
          signature: digest(proof),
          withoutFile: digest({
            ...proof,
            files: proof.files.filter(([name]) => name !== handoffFile),
          }),
        }
      : digest(proof);
  },
  async policySave(id, values) {
    const c = this.client(id);
    if (values.prepareHandoff && !c.record.taskId)
      throw Error("For an automatic handoff draft the agent must be linked to a task");
    if (
      typeof values.autoResume !== "boolean" ||
      typeof values.prepareHandoff !== "boolean" ||
      !Number.isInteger(values.maxAttempts) ||
      values.maxAttempts < 1 ||
      values.maxAttempts > 3 ||
      !Number.isSafeInteger(values.tokenThreshold) ||
      values.tokenThreshold < 1000 ||
      values.tokenThreshold > 10000000
    )
      throw Error("Policy settings are invalid");
    c.record.policy = {
      autoResume: values.autoResume,
      prepareHandoff: values.prepareHandoff,
      maxAttempts: values.maxAttempts,
      tokenThreshold: values.tokenThreshold,
      usedAttempts: c.record.policy?.usedAttempts || 0,
      baseline:
        c.record.policy?.baseline ??
        (c.record.usage ? c.record.usage.input + c.record.usage.output : null),
      updatedAt: now(),
    };
    if (!values.autoResume && c.record.limitWait)
      c.record.limitWait.state = "cancelled";
    if (
      quotaErrors.has(c.record.errorInfo) &&
      c.record.status === "limit-waiting" &&
      values.autoResume
    ) {
      c.record.limitWait = null;
      await this.policyOnLimit(c, c.record.lastCompletedTurnId);
    }
    return this.s.save();
  },
  async policyOnLimit(c, turnId) {
    const r = c.record;
    if (!quotaErrors.has(r.errorInfo)) return;
    r.status = "limit-waiting";
    if (r.policy?.autoResume && r.lastTurnAwaitedApproval) {
      r.limitWait = {
        id: randomUUID(),
        turnId,
        state: "blocked",
        reason:
          "The last turn was waiting for human approval; auto-continue cannot skip approval",
      };
      this.s.save();
      this.changed();
      return;
    }
    if (r.policy?.autoResume && r.limitWait?.turnId !== turnId) {
      const wait = {
        id: randomUUID(),
        turnId,
        state: "preparing",
        createdAt: now(),
      };
      r.limitWait = wait;
      this.s.save();
      try {
        const signature = await this.policySnapshot(c);
        if (
          this.closing ||
          this.clients.get(r.id) !== c ||
          r.limitWait !== wait ||
          !r.policy?.autoResume ||
          wait.state !== "preparing" ||
          r.status !== "limit-waiting"
        )
          return;
        Object.assign(wait, {
          state: "waiting",
          signature,
          dueAt: Date.now() + 30000,
          checks: 0,
        });
      } catch (e) {
        if (r.limitWait === wait && wait.state === "preparing")
          Object.assign(wait, { state: "blocked", reason: e.message });
      }
    }
    if (r.policy?.prepareHandoff && r.taskId && r.handoffForTurn !== turnId) {
      r.handoffForTurn = turnId;
      this.s.save();
      c.handoffPreparation = this.policyHandoff(c, turnId).catch((e) => {
        r.handoffError = e.message;
        this.s.save();
        this.changed();
      });
    }
    this.s.save();
    this.changed();
  },
  async policyHandoff(c, turnId) {
    const r = c.record,
      task = this.s.taskForProject(r.taskId, r.projectId);
    if (
      !r.policy?.prepareHandoff ||
      this.closing ||
      this.clients.get(r.id) !== c ||
      r.status !== "limit-waiting"
    )
      return;
    const wait = r.limitWait;
    const file = `arkelab-handoff-${task.id}-${turnId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 50)}.md`;
    const content = await this.s.handoffContent(r.projectId, task.id, {
      threadId: r.threadId,
      turnId,
    });
    if (
      !r.policy?.prepareHandoff ||
      this.closing ||
      this.clients.get(r.id) !== c ||
      r.status !== "limit-waiting"
    )
      return;
    if (this.s.fileOptional(r.projectId, file).content !== null)
      throw Error("The handoff file already exists; the existing content is kept");
    this.s.fileWrite(r.projectId, file, content, null);
    r.handoffFile = file;
    // The authorized local handoff document itself changes the file snapshot.
    if (
      r.limitWait === wait &&
      wait?.turnId === turnId &&
      wait.state === "waiting"
    ) {
      const proof = await this.policySnapshot(c, file);
      if (proof.withoutFile === wait.signature)
        wait.signature = proof.signature;
      else {
        r.limitWait.state = "blocked";
        r.limitWait.reason =
          "Source files changed while the handoff was being prepared; manual review required";
      }
    }
    this.s.save();
    this.changed();
  },
  async policyTick() {
    if (this._policyTick || this.closing) return;
    this._policyTick = true;
    try {
      for (const c of this.clients.values()) {
        const r = c.record,
          wait = r.limitWait,
          policy = r.policy;
        if (
          !policy?.autoResume ||
          r.status !== "limit-waiting" ||
          !wait ||
          wait.state !== "waiting" ||
          wait.dueAt > Date.now()
        )
          continue;
        const block = (reason) => {
          wait.state = "blocked";
          wait.reason = reason;
          this.s.save();
          this.changed();
        };
        const valid = () =>
          !this.closing &&
          this.clients.get(r.id) === c &&
          r.limitWait === wait &&
          r.policy === policy &&
          policy.autoResume &&
          wait.state === "waiting" &&
          r.status === "limit-waiting";
        if (c.pending.size || c.turnId) {
          block("There is an active turn or human approval; did not auto-continue");
          continue;
        }
        if (policy.usedAttempts >= policy.maxAttempts) {
          block("Auto-continue retry limit reached");
          continue;
        }
        if (!r.usage) {
          block("Usage measurement unknown; the budget threshold could not be verified");
          continue;
        }
        const consumed =
          r.usage.input + r.usage.output - (policy.baseline ?? 0);
        if (consumed >= policy.tokenThreshold) {
          block("The policy's measured token threshold was reached");
          continue;
        }
        let signature;
        try {
          signature = await this.policySnapshot(c);
        } catch (e) {
          block(e.message);
          continue;
        }
        if (!valid()) continue;
        if (signature !== wait.signature) {
          block(
            "Indexable source files or packages changed; manual review required",
          );
          continue;
        }
        wait.checks++;
        this.s.save();
        let quota;
        try {
          quota = await c.rpc.call("account/rateLimits/read");
        } catch (e) {
          if (wait.checks >= 5)
            block("Quota checks failed: " + e.message);
          else {
            wait.dueAt =
              Date.now() + Math.min(600000, 30000 * 2 ** wait.checks);
            wait.reason = "Could not read the quota check; limited wait";
            this.s.save();
          }
          continue;
        }
        if (!valid()) continue;
        r.quota = { ...quota, observedAt: now(), source: "codex-appserver" };
        const windows = [
          quota.rateLimits?.primary,
          quota.rateLimits?.secondary,
        ].filter(Boolean);
        if (
          !windows.length ||
          windows.some(
            (w) => !Number.isFinite(w.usedPercent) || w.usedPercent < 0,
          )
        ) {
          block(
            "The provider reported no usable quota window; no check was done with inference",
          );
          continue;
        }
        const exhausted = windows.filter((w) => w.usedPercent >= 100);
        if (exhausted.length) {
          const resets = exhausted
            .map((w) => w.resetsAt * 1000)
            .filter((t) => Number.isFinite(t) && t > Date.now());
          if (wait.checks >= 5) {
            block("Quota check retry limit reached; manual check required");
            continue;
          }
          wait.dueAt = resets.length
            ? Math.max(...resets)
            : Date.now() + Math.min(600000, 30000 * 2 ** wait.checks);
          wait.reason = resets.length
            ? "Waiting for the reset reported by the provider"
            : "Reset not reported; limited backoff";
          this.s.save();
          continue;
        }
        let finalSignature;
        try {
          finalSignature = await this.policySnapshot(c);
        } catch (e) {
          block(e.message);
          continue;
        }
        if (!valid()) continue;
        if (finalSignature !== wait.signature || c.pending.size || c.turnId) {
          block("File or session state changed before continuing");
          continue;
        }
        wait.state = "resuming";
        policy.usedAttempts++;
        this.s.save();
        try {
          await this.send(
            r.id,
            "Continue from where you left off by verifying the current file and task state. Do not repeat completed or uncertain external operations (push, task creation etc.); do not skip steps waiting for human approval. This is the limited continue-after-quota policy enabled by the user.",
            "automatic-resume",
          );
        } catch (e) {
          wait.state = "blocked";
          wait.reason =
            "The continue result is uncertain or failed; no automatic retry: " +
            e.message;
          this.s.save();
        }
        this.changed();
      }
    } finally {
      this._policyTick = false;
    }
  },
};
