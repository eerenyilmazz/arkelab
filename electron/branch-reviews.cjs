const fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto"),
  { spawn, execFile } = require("node:child_process"),
  { promisify } = require("node:util");
const { CodexRpc } = require("./codex-rpc.cjs"),
  { killTree } = require("./process-utils.cjs");
class BranchReviews {
  constructor(services, changed = () => {}) {
    this.s = services;
    this.changed = changed;
    this.active = new Map();
    services.data.branchReviews ||= [];
  }
  snapshot() {
    return this.s.data.branchReviews;
  }
  save() {
    this.s.save();
    this.changed();
  }
  async cli(provider, args, cwd, input, signal) {
    if (signal.aborted) throw Error("Review stopped");
    let executable = provider,
      launch = args;
    if (process.platform === "win32") {
      const result = await promisify(execFile)("where.exe", [provider], {
        windowsHide: true,
        timeout: 5000,
      });
      const candidates = result.stdout.trim().split(/\r?\n/);
      const native = candidates[0]?.toLowerCase().endsWith(".exe")
        ? candidates[0]
        : null;
      if (native) executable = native;
      else {
        const packageName =
          provider === "claude"
            ? "@anthropic-ai/claude-code"
            : "@google/gemini-cli";
        let entry;
        for (const candidate of candidates) {
          const folder = path.join(
            path.dirname(candidate),
            "node_modules",
            packageName,
          );
          const manifest = path.join(folder, "package.json");
          if (fs.existsSync(manifest)) {
            const data = JSON.parse(fs.readFileSync(manifest, "utf8"));
            const bin =
              typeof data.bin === "string" ? data.bin : data.bin?.[provider];
            if (bin) {
              entry = path.resolve(folder, bin);
              break;
            }
          }
        }
        if (!entry)
          throw Error(
            provider +
              " CLI executable not found; check the official installation",
          );
        executable = process.execPath;
        launch = [entry, ...args];
      }
    }
    if(signal.aborted)throw Error('Review stopped');
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
    for (const key of [
      "ARKELAB_TOKEN",
      "ARKELAB_ENDPOINT",
      "ARKELAB_PROJECT_ID",
      "ARKELAB_CLI_PATH",
    ])
      delete env[key];
    return new Promise((resolve, reject) => {
      const child = spawn(executable, launch, {
        cwd,
        env,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "",
        stderr = "",
        done = false;
      const abort = () => {
        if (child.pid) killTree(child.pid).catch(() => {});
      };
      signal.addEventListener("abort", abort, { once: true });
      child.stdout.on("data", (data) => {
        stdout += data;
        if (stdout.length > 1000000) {
          abort();
          reject(Error("The model reply exceeded the size limit"));
        }
      });
      child.stderr.on("data", (data) => {
        stderr = (stderr + data).slice(-6000);
      });
      child.on("error", (error) => {
        done = true;
        signal.removeEventListener("abort", abort);
        reject(error);
      });
      child.on("close", (code) => {
        signal.removeEventListener("abort", abort);
        if (done) return;
        if (signal.aborted)
          return reject(Error("The review stopped or timed out"));
        if (code !== 0)
          return reject(
            Error(provider + " CLI could not finish: " + stderr.slice(-1200)),
          );
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(Error(provider + " did not return a valid JSON reply"));
        }
      });
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    });
  }
  async codex(cwd, prompt, model, signal,record) {
    const rpc = new CodexRpc(cwd);
    let output = "",
      threadId,
      settled = false,
      finish;
    const result = new Promise((resolve, reject) => {
      finish = (error) => {
        if (settled) return;
        settled = true;
        error ? reject(error) : resolve(output);
      };
    });
    // Attach before initialize so process failures cannot become unhandled rejections.
    result.catch(() => {});
    const abort = () => {
      finish(Error("The review stopped or timed out"));
      rpc.close();
    };
    signal.addEventListener("abort", abort, { once: true });
    rpc.on("fault", (error) => finish(error));
    rpc.on("closed", () => finish(Error("The Codex review connection closed")));
    rpc.on("message", (message) => {
      if (message.id !== undefined && message.method) {
        rpc.write({
          id: message.id,
          error: {
            code: -32601,
            message: "Review does not grant tool permissions",
          },
        });
        return;
      }
      const p = message.params || {};
      if (p.threadId !== threadId) return;
      if (
        message.method === "item/completed" &&
        p.item?.type === "agentMessage"
      )
        output += "\n" + p.item.text;
      if (message.method === "turn/completed")
        finish(
          p.turn?.status === "completed"
            ? null
            : Error(p.turn?.error?.message || "The Codex review did not finish"),
        );
    });
    try {
      await rpc.initialize();
      const thread = await rpc.call("thread/start", {
        cwd,
        sandbox: "read-only",
        approvalPolicy: "never",
        ...(model ? { model } : {}),
      });
      threadId = thread.thread?.id;
      if(typeof thread.model==='string')record.model=thread.model;
      if (!threadId) throw Error("Could not open the Codex review session");
      if (signal.aborted) throw Error("Review stopped");
      await rpc.call("turn/start", {
        threadId,
        input: [{ type: "text", text: prompt }],
      });
      return await result;
    } finally {
      signal.removeEventListener("abort", abort);
      await rpc.close();
    }
  }
  start(review, values) {
    const provider = values.provider || "codex",
      model = values.model?.trim() || "";
    if (!["codex", "claude", "gemini", "ollama"].includes(provider))
      throw Error("Invalid review provider");
    if (model && !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/.test(model))
      throw Error("Enter a valid model name");
    if (this.active.size >= 2)
      throw Error("At most two profile reviews can run at the same time");
    let endpoint;
    if (provider === "ollama") {
      endpoint = this.s.data.modelEndpoints.find(
        (e) => e.id === values.endpointId,
      );
      if (
        !endpoint ||
        !model ||
        !endpoint.models?.some((m) => m.name === model)
      )
        throw Error("Choose a saved Ollama connection and a loaded model");
      require("./model-endpoints.cjs").ModelEndpoints.prototype.endpoint.call(
        { s: this.s },
        endpoint.id,
      );
    }
    const record = {
      id: randomUUID(),
      provider,
      model: model || "Default",
      status: "running",
      output: "",
      error: null,
      comparison: review.comparison,
      comparisonId: values.id,
      startedAt: new Date().toISOString(),
      closed: false,
    };
    const running = this.s.data.branchReviews.filter((r) =>
      this.active.has(r.id),
    );
    const history = this.s.data.branchReviews
      .filter((r) => !this.active.has(r.id))
      .slice(-Math.max(0, 19 - running.length));
    this.s.data.branchReviews = [...history, ...running];
    this.s.data.branchReviews.push(record);
    this.s.data.usage.push({
      eventId: record.id,
      sessionId: record.id,
      source: "branch-review",
      provider,
      model: model || null,
      projectId:
        this.s.data.projects.find((p) => p.kind === "arkelab-source")?.id ||
        null,
      at: record.startedAt,
      quality: "unknown",
      input: null,
      output: null,
    });
    const controller = new AbortController();
    this.active.set(record.id, controller);
    this.save();
    const timer = setTimeout(() => controller.abort(), 180000);
    timer.unref();
    const cwd = path.join(
      path.dirname(this.s.file),
      "branch-reviews",
      record.id,
    );
    fs.mkdirSync(cwd, { recursive: true });
    this.execute(record, review.prompt, model, endpoint, cwd, controller.signal)
      .then((output) => {
        if (!output?.trim()) throw Error("The model returned an empty reply");
        record.output = output.slice(0, 200000);
        record.status = "completed";
      })
      .catch((error) => {
        record.status = controller.signal.aborted ? "cancelled" : "failed";
        record.error = error.message;
      })
      .finally(() => {
        clearTimeout(timer);
        this.active.delete(record.id);
        record.finishedAt = new Date().toISOString();
        this.save();
      });
    return { id: record.id, provider };
  }
  async execute(record, prompt, model, endpoint, cwd, signal) {
    if (signal.aborted) throw Error("Review stopped");
    if (record.provider === "codex")
      return this.codex(cwd, prompt, model, signal,record);
    if (record.provider === "ollama") {
      const response = await fetch(endpoint.origin + "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, prompt, stream: false, keep_alive: 0 }),
        signal,
        redirect: "error",
      });
      if (!response.ok) throw Error("Ollama HTTP " + response.status);
      let text = "";
      const decoder = new TextDecoder();
      for await (const bytes of response.body) {
        text += decoder.decode(bytes, { stream: true });
        if (text.length > 1000000)
          throw Error("The Ollama reply exceeded the size limit");
      }
      text += decoder.decode();
      const result = JSON.parse(text);
      if (!result.done) throw Error("Ollama did not report a completed reply");
      return result.response;
    }
    let args;
    if (record.provider === "claude") {
      const mcp = path.join(cwd, "empty-mcp.json");
      fs.writeFileSync(mcp, JSON.stringify({ mcpServers: {} }));
      args = [
        "-p",
        "--output-format",
        "json",
        "--tools",
        "",
        "--permission-mode",
        "plan",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--mcp-config",
        mcp,
      ];
    } else {
      const policy = path.join(cwd, "review-policy.toml");
      fs.writeFileSync(
        policy,
        '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n\n[[rule]]\ntoolName = "*"\nmcpName = "*"\ndecision = "deny"\npriority = 999\n',
      );
      args = [
        "-p",
        "Evaluate only the comparison on standard input. Don't use tools.",
        "--output-format",
        "json",
        "--approval-mode",
        "plan",
        "--admin-policy",
        policy,
      ];
    }
    if (model) args.push("--model", model);
    const result = await this.cli(record.provider, args, cwd, prompt, signal);
    if (result.is_error || result.error)
      throw Error(record.provider + " evaluation reported an error");
    const models=Object.keys(result.modelUsage||result.stats?.models||{});
    if(typeof result.model==='string')record.model=result.model;
    else if(models.length)record.model=models.join(', ');
    return record.provider === "claude" ? result.result : result.response;
  }
  cancel(id) {
    const active = this.active.get(id);
    if (!active) throw Error("This review is not running");
    active.abort();
    return this.snapshot();
  }
  close(id) {
    if (this.active.has(id)) throw Error("Stop the review first");
    const record = this.s.data.branchReviews.find((r) => r.id === id);
    if (!record) throw Error("Review not found");
    record.closed = true;
    this.save();
    return this.snapshot();
  }
  shutdown() {
    for (const active of this.active.values()) active.abort();
  }
}
module.exports = { BranchReviews };
