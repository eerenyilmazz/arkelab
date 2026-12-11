const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { randomUUID, createHash } = require("node:crypto");
const { killTree } = require("./process-utils.cjs");
const hash = (text) => createHash("sha256").update(text).digest("hex");
const active = (r) =>
  ["starting", "running", "stopping", "stop-failed"].includes(r.status);
function portNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  if (!Number.isInteger(value) || value < 1 || value > 65535)
    throw Error("Port must be an integer between 1 and 65535");
  return value;
}
function portAvailable(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", (e) =>
      reject(
        Error(
          e.code === "EADDRINUSE"
            ? `127.0.0.1:${port} is in use; the external process was not stopped`
            : "Could not verify port usage: " + e.code,
        ),
      ),
    );
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () =>
      server.close(resolve),
    );
  });
}
function reachable(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(500);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}
module.exports = {
  executionLimit(key) {
    const bounds = {
        maxServices: [2, 4],
        maxRecipes: [2, 4],
        maxAgents: [4, 6],
        maxModels: [1, 4],
      },
      rule = bounds[key];
    if (!rule) throw Error("Unknown work limit");
    const value = this.data.preferences.resourceLimits?.[key];
    return Number.isInteger(value)
      ? Math.min(rule[1], Math.max(1, value))
      : rule[0];
  },
  resourceLimits(values) {
    const bounds = {
      maxServices: 4,
      maxRecipes: 4,
      maxAgents: 6,
      maxModels: 4,
    };
    for (const [key, max] of Object.entries(bounds))
      if (
        values[key] !== undefined &&
        (!Number.isInteger(values[key]) || values[key] < 1 || values[key] > max)
      )
        throw Error(`${key}: 1–${max} must be between`);
    this.data.preferences.resourceLimits = {
      maxServices: 2,
      maxRecipes: 2,
      maxAgents: 4,
      maxModels: 1,
      ...this.data.preferences.resourceLimits,
      ...Object.fromEntries(
        Object.keys(bounds)
          .filter((key) => values[key] !== undefined)
          .map((key) => [key, values[key]]),
      ),
    };
    return this.save();
  },
  servicePlan(projectId, script, port) {
    this.project(projectId);
    if (typeof script !== "string" || !/^[a-zA-Z0-9:_-]{1,80}$/.test(script))
      throw Error("Invalid npm script name");
    const file = this.fileRead(projectId, "package.json"),
      manifest = JSON.parse(file.content);
    if (typeof manifest.scripts?.[script] !== "string")
      throw Error("Script not found in package.json");
    port = portNumber(port);
    const plan = {
      id: randomUUID(),
      projectId,
      script,
      port,
      createdAt: Date.now(),
      manifestHash: file.hash,
      command: `npm run ${script}`,
      environment: port ? { PORT: String(port) } : {},
      lifecycle: ["pre" + script, script, "post" + script]
        .filter((name) => typeof manifest.scripts[name] === "string")
        .map((name) => ({ name, command: manifest.scripts[name] })),
    };
    plan.hash = hash(JSON.stringify(plan));
    this._servicePlans ||= new Map();
    if (this._servicePlans.size > 20) this._servicePlans.clear();
    this._servicePlans.set(plan.id, plan);
    return plan;
  },
  async serviceStart(id, planHash) {
    if (this._servicesClosing)
      throw Error("The app is closing; the service was not started");
    const plan = this._servicePlans?.get(id);
    if (
      !plan ||
      plan.hash !== planHash ||
      Date.now() - plan.createdAt > 10 * 60000
    )
      throw Error("Prepare the service plan again");
    const project = this.project(plan.projectId);
    this._serviceChildren ||= new Map();
    this._serviceStarting ||= new Map();
    const limit = this.executionLimit("maxServices");
    if (this._serviceChildren.size + this._serviceStarting.size >= limit)
      throw Error(`Concurrent service limit (${limit})`);
    if (
      this.data.localServices.some(
        (r) =>
          r.projectId === plan.projectId &&
          r.script === plan.script &&
          active(r),
      ) ||
      [...this._serviceStarting.values()].some(
        (p) => p.projectId === plan.projectId && p.script === plan.script,
      )
    )
      throw Error("This script is already running or starting");
    if (
      plan.port &&
      (this.data.localServices.some((r) => r.port === plan.port && active(r)) ||
        [...this._serviceStarting.values()].some((p) => p.port === plan.port))
    )
      throw Error("This port is reserved for another ArkeLab service");
    this._serviceStarting.set(id, plan);
    try {
      if (plan.port) await portAvailable(plan.port);
      if (this._servicesClosing)
        throw Error("The app is closing; the service was not started");
      if (
        this.fileRead(plan.projectId, "package.json").hash !== plan.manifestHash
      )
        throw Error("package.json changed; review the command plan again");
      // Recheck a reduced limit after the asynchronous port probe.
      if (this._serviceChildren.size >= this.executionLimit("maxServices"))
        throw Error("Service limit reached");
      const record = {
        id: randomUUID(),
        projectId: plan.projectId,
        script: plan.script,
        command: plan.command,
        lifecycle: plan.lifecycle,
        port: plan.port,
        status: "starting",
        startedAt: new Date().toISOString(),
        exitCode: null,
        discardedCharacters: 0,
      };
      this.data.localServices.push(record);
      this.save();
      this._servicePlans.delete(id);
      const folder = path.join(path.dirname(this.file), "service-logs");
      fs.mkdirSync(folder, { recursive: true });
      const log = path.join(folder, record.id + ".log"),
        isWin = process.platform === "win32";
      const child = spawn(
        isWin ? "cmd.exe" : "npm",
        isWin ? ["/d", "/s", "/c", plan.command] : ["run", plan.script],
        {
          cwd: project.path,
          windowsHide: true,
          detached: !isWin,
          env: { ...process.env, ...plan.environment },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let timer = null,
        stopping = false,
        finished = false;
      const entry = { child, output: "", finished: null, stop: null };
      const flush = () => {
        timer = null;
        try {
          fs.writeFileSync(log, entry.output);
        } catch {
          record.logError = "Could not write the log to disk; the live buffer is available";
        }
      };
      const append = (text) => {
        const combined = entry.output + text;
        record.discardedCharacters += Math.max(0, combined.length - 200000);
        entry.output = combined.slice(-200000);
        if (!timer) timer = setTimeout(flush, 1000);
      };
      entry.finished = new Promise((resolve) => {
        const done = (code, error) => {
          if (finished) return;
          finished = true;
          if (timer) clearTimeout(timer);
          flush();
          record.status = stopping
            ? "stopped"
            : error || code !== 0
              ? "failed"
              : "exited";
          record.exitCode = code;
          record.finishedAt = new Date().toISOString();
          if (error) record.error = error.message;
          this._serviceChildren.delete(record.id);
          this.save();
          resolve(record);
        };
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", append);
        child.stderr.on("data", append);
        child.once("error", (e) => done(null, e));
        child.once("close", (code) => done(code));
      });
      entry.stop = async () => {
        if (finished) return record;
        stopping = true;
        record.status = "stopping";
        this.save();
        await killTree(child.pid);
        let timeout;
        try {
          await Promise.race([
            entry.finished,
            new Promise((resolve) => {
              timeout = setTimeout(resolve, 5000);
            }),
          ]);
        } finally {
          clearTimeout(timeout);
        }
        if (!finished) {
          record.status = "stop-failed";
          record.error =
            "Could not verify the process tree stopped; try stopping again";
          this.save();
        }
        return record;
      };
      this._serviceChildren.set(record.id, entry);
      record.pid = child.pid;
      // "running" reports only OS process existence, never HTTP readiness.
      child.once("spawn", () => {
        if (!finished && !stopping) {
          record.status = "running";
          this.save();
        }
      });
      this.save();
      return this.data;
    } finally {
      this._serviceStarting.delete(id);
    }
  },
  async serviceStop(projectId, id) {
    if (!this.data.projects.some((p) => p.id === projectId))
      throw Error("Project not found");
    const record = this.data.localServices.find(
      (r) => r.id === id && r.projectId === projectId,
    );
    if (!record) throw Error("The service does not belong to this project");
    const entry = this._serviceChildren?.get(id);
    if (!entry)
      throw Error(
        "This process is not managed by this app; no process was killed by the saved PID",
      );
    await entry.stop();
    return this.data;
  },
  async servicesSnapshot(projectId) {
    if (!this.data.projects.some((p) => p.id === projectId))
      throw Error("Project not found");
    const records = this.data.localServices
      .filter((r) => r.projectId === projectId)
      .slice(-50);
    return Promise.all(
      records.map(async (record) => {
        const entry = this._serviceChildren?.get(record.id);
        let output = entry?.output || "";
        if (!entry) {
          const log = path.join(
            path.dirname(this.file),
            "service-logs",
            record.id + ".log",
          );
          if (fs.existsSync(log) && fs.statSync(log).size <= 1000000)
            output = fs.readFileSync(log, "utf8").slice(-200000);
        }
        return {
          ...record,
          managed: !!entry,
          output,
          portReachable: record.port ? await reachable(record.port) : null,
          portOwnership: "unknown",
          checkedAt: new Date().toISOString(),
        };
      }),
    );
  },
  resourcesSnapshot() {
    const cpus = os.cpus(),
      sample = cpus.reduce(
        (a, cpu) => {
          a.idle += cpu.times.idle;
          a.total += Object.values(cpu.times).reduce((x, y) => x + y, 0);
          return a;
        },
        { idle: 0, total: 0 },
      );
    const previous = this._resourceCpu;
    this._resourceCpu = { ...sample, at: Date.now() };
    const delta = previous ? sample.total - previous.total : 0;
    return {
      at: new Date().toISOString(),
      systemCpuPercent:
        delta > 0
          ? Math.max(
              0,
              Math.min(100, 100 * (1 - (sample.idle - previous.idle) / delta)),
            )
          : null,
      intervalMs: previous ? Date.now() - previous.at : null,
      totalMemory: os.totalmem(),
      freeMemory: os.freemem(),
      mainProcessRss: process.memoryUsage().rss,
      gpu: null,
      source: "node:os / process.memoryUsage",
      platform: process.platform,
      activeServices: this._serviceChildren?.size || 0,
      activeRecipes: this._children?.size || 0,
      activeAgents:
        this.data.sessions.filter(
          (s) => s.provider !== "shell" && s.status === "running",
        ).length + (this._agents?.clients.size || 0),
      activeModels: this._models?.active.size || 0,
    };
  },
  async serviceRequest(projectId, id, values) {
    this.project(projectId);
    const record = this.data.localServices.find(
      (r) => r.id === id && r.projectId === projectId,
    );
    if (!record?.port || !this._serviceChildren?.has(id))
      throw Error(
        "Choose a managed service with a declared port for the API request",
      );
    const method = values.method;
    if (
      !["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method) ||
      typeof values.path !== "string" ||
      values.path.length > 2000 ||
      !values.path.startsWith("/") ||
      values.path.startsWith("//") ||
      /[\\\r\n\0]/.test(values.path)
    )
      throw Error("Invalid API method or path");
    const origin = `http://127.0.0.1:${record.port}`,
      url = new URL(values.path, origin);
    if (url.origin !== origin || url.hash || url.username || url.password)
      throw Error("The API request must stay on the selected local port");
    const body = values.body || "";
    if (
      typeof body !== "string" ||
      Buffer.byteLength(body) > 16384 ||
      (method === "GET" && body)
    )
      throw Error("The request body is at most 16KB; a GET body must be empty");
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 10000),
      started = Date.now();
    try {
      const response = await fetch(url, {
        method,
        headers: {
          Accept: "application/json, text/plain, */*",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body } : {}),
        redirect: "error",
        signal: controller.signal,
      });
      const reader = response.body?.getReader(),
        decoder = new TextDecoder();
      let text = "",
        bytes = 0,
        truncated = false;
      if (reader)
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            const allowed = Math.min(chunk.value.byteLength, 262144 - bytes);
            text += decoder.decode(chunk.value.subarray(0, allowed), {
              stream: true,
            });
            bytes += allowed;
            if (allowed < chunk.value.byteLength || bytes >= 262144) {
              truncated = true;
              await reader.cancel();
              break;
            }
          }
          text += decoder.decode();
        } finally {
          reader.releaseLock();
        }
      return {
        url: url.href,
        method,
        status: response.status,
        ok: response.ok,
        contentType: response.headers.get("content-type"),
        text,
        bytes,
        truncated,
        durationMs: Date.now() - started,
        at: new Date().toISOString(),
        persisted: false,
      };
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  },
  async servicesShutdown() {
    this._servicesClosing = true;
    await Promise.allSettled(
      [...(this._serviceChildren?.values() || [])].map((entry) => entry.stop()),
    );
  },
};
