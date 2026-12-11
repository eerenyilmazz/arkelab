// Per-terminal "continue after the usage limit resets". The trigger is the CLI's own quota data (ai-accounts.cjs),
// never the terminal text, so it works the same for Claude Code, Codex CLI and Gemini CLI.
const PROVIDERS = new Set(["claude", "codex", "gemini"]);
const QUIET_MS = 60000;
const RESET_MARGIN_MS = 30000;
const UNKNOWN_RESET_MS = 300000;
const MAX_WAIT_MS = 8 * 3600000;
const MAX_CHECKS = 5;
const MAX_ATTEMPTS = 3;
const ACCOUNTS_TTL_MS = 60000;
const MESSAGE =
  "Continue from where you left off by verifying the current file and task state. Do not repeat completed or uncertain external operations (push, task creation etc.); do not skip steps waiting for human approval. This is the continue-after-limit setting the user enabled for this terminal.";

// A question the CLI is waiting on: typing the continue message there would answer it, so it blocks.
const approvalPrompt = /(do you want to (proceed|make this edit|create|run)|allow (this|command|once)|approve\b|\[y\/n\]|\(y\/n\)|yes, and don't ask again|press enter to confirm|waiting for (your )?approval)/i;
function screenAsksApproval(buffer) {
  const tail = String(buffer || "").slice(-4000).replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").replace(/\x1b\][^\x07]*\x07/g, "");
  return approvalPrompt.test(tail.split(/\r?\n/).slice(-25).join("\n"));
}

class TerminalResume {
  // guards (optional): workTree(t) → a signature of the folder's git state, sessionTokens(t) → tokens used by the
  // terminal's CLI session, pendingApproval(t) → an ArkeLab approval waits for this project.
  constructor({ terminals, accounts, owner, changed = () => {}, now = Date.now, pause = (ms) => new Promise((r) => setTimeout(r, ms)), guards = {} }) {
    this.guards = guards;
    this.terminals = terminals;
    this.accounts = accounts;
    this.owner = owner;
    this.changed = changed;
    this.now = now;
    this.pause = pause;
    this.cache = null;
    this.ticking = false;
  }
  set(id, enabled, maxAttempts = MAX_ATTEMPTS, tokenCap = null) {
    if (maxAttempts === undefined || maxAttempts === null) maxAttempts = MAX_ATTEMPTS;
    const t = this.terminals.get(id);
    if (!t || t.owner !== this.owner())
      throw Error("Live profile terminal not found");
    if (typeof enabled !== "boolean") throw Error("Invalid setting");
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_ATTEMPTS)
      throw Error("The auto-continue retry limit must be 1-3");
    if (tokenCap !== null && tokenCap !== undefined && (!Number.isSafeInteger(tokenCap) || tokenCap < 1000))
      throw Error("The token ceiling must be at least 1000");
    if (enabled && !PROVIDERS.has(t.session.provider))
      throw Error("Continue-after-limit is only available in Claude Code, Codex CLI and Gemini CLI terminals");
    t.session.autoContinue = enabled
      ? { enabled: true, state: "idle", usedAttempts: 0, maxAttempts, tokenCap: tokenCap || null, updatedAt: this.now() }
      : { enabled: false, state: "off", updatedAt: this.now() };
    t.owner.save();
    return t.session.autoContinue;
  }
  async limits(provider, fresh) {
    if (fresh || !this.cache || this.now() - this.cache.at > ACCOUNTS_TTL_MS)
      this.cache = { at: this.now(), value: await this.accounts() };
    const cli = this.cache.value.clis?.find((item) => item.id === provider);
    if (!cli) return null;
    const now = this.now();
    // A window whose reset time has passed is usable again even if the stored percentage is stale.
    return (cli.limits || []).filter(
      (l) => l.usedPercent >= 100 && !(l.resetsAt && Date.parse(l.resetsAt) <= now),
    );
  }
  resetAt(exhausted) {
    const times = exhausted.map((l) => Date.parse(l.resetsAt || "")).filter(Number.isFinite);
    return times.length ? Math.max(...times) + RESET_MARGIN_MS : this.now() + UNKNOWN_RESET_MS;
  }
  block(t, ac, reason) {
    Object.assign(ac, { state: "blocked", reason, dueAt: null });
    t.owner.save();
  }
  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    let changed = false;
    try {
      for (const t of [...this.terminals.values()]) {
        const ac = t.session.autoContinue;
        if (!ac?.enabled || t.owner !== this.owner() || t.session.status !== "running") continue;
        const before = ac.state + ac.dueAt + ac.reason;
        try {
          await this.step(t, ac);
        } catch (e) {
          this.block(t, ac, "Could not read the quota: " + e.message);
        }
        if (before !== ac.state + ac.dueAt + ac.reason) changed = true;
      }
    } finally {
      this.ticking = false;
    }
    if (changed) this.changed();
  }
  async step(t, ac) {
    const now = this.now();
    if (ac.state === "blocked") return;
    if (ac.state === "idle" || ac.state === "resumed") {
      if (now - (t.lastOutputAt || 0) < QUIET_MS) return;
      const exhausted = await this.limits(t.session.provider, false);
      if (!exhausted?.length) return;
      const dueAt = this.resetAt(exhausted);
      if (dueAt - now > MAX_WAIT_MS)
        return this.block(t, ac, "The reset is more than 8 hours away; did not auto-continue");
      Object.assign(ac, { state: "waiting", dueAt, checks: 0, waitStartedAt: now, reason: "Limit reached; waiting for reset" });
      ac.workTreeAt = (await this.guards.workTree?.(t)?.catch?.(() => null)) ?? null;
      t.owner.save();
      return;
    }
    if (ac.state !== "waiting" || now < ac.dueAt) return;
    if ((t.lastInputAt || 0) > ac.waitStartedAt) {
      Object.assign(ac, { state: "idle", dueAt: null, reason: "The user intervened in the terminal; wait cancelled" });
      t.owner.save();
      return;
    }
    const exhausted = await this.limits(t.session.provider, true);
    if (exhausted?.length) {
      ac.checks++;
      if (ac.checks >= MAX_CHECKS) return this.block(t, ac, "The quota still looks full; manual check required");
      ac.dueAt = this.resetAt(exhausted);
      ac.reason = "The reset has not happened yet; waiting again";
      t.owner.save();
      return;
    }
    if (ac.usedAttempts >= ac.maxAttempts) return this.block(t, ac, "Auto-continue retry limit reached");
    // The quota is back; the message is only typed when nothing else needs the person first.
    if (screenAsksApproval(t.buffer) || this.guards.pendingApproval?.(t))
      return this.block(t, ac, "A question is waiting for approval; the continue message was not written, answer the question first");
    if (ac.workTreeAt !== null && ac.workTreeAt !== undefined) {
      const tree = await this.guards.workTree?.(t)?.catch?.(() => null);
      if (tree !== null && tree !== undefined && tree !== ac.workTreeAt) {
        Object.assign(ac, { state: "idle", dueAt: null, reason: "Files in the workspace changed while waiting; auto-continue cancelled" });
        t.owner.save();
        return;
      }
    }
    if (ac.tokenCap) {
      const used = await this.guards.sessionTokens?.(t)?.catch?.(() => null);
      if (!Number.isFinite(used))
        return this.block(t, ac, "Could not verify the session's token usage");
      if (used >= ac.tokenCap)
        return this.block(t, ac, `Token ceiling reached (${used.toLocaleString("en-US")} / ${ac.tokenCap.toLocaleString("en-US")})`);
    }
    ac.usedAttempts++;
    Object.assign(ac, { state: "resumed", dueAt: null, resumedAt: now, reason: "Continue message sent after the reset" });
    t.owner.save();
    t.proc.write("\x1b[200~" + MESSAGE + "\x1b[201~");
    await this.pause(800);
    t.proc.write("\r");
  }
}

module.exports = { TerminalResume, PROVIDERS, MESSAGE, screenAsksApproval };
