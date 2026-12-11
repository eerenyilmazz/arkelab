const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const keepAliveValues = ["0", "5m", "30m"];
const validModel = (value) =>
  typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(value);
const urlFor = (value) => {
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error(
      "Only the http://127.0.0.1:port root address is supported for local Ollama",
    );
  // Avoid DNS/proxy surprises for the standard localhost spelling.
  if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  return url.origin;
};
class ModelEndpoints {
  constructor(services, fetcher = fetch) {
    this.s = services;
    this.fetch = fetcher;
    this.active = new Map();
  }
  save(name, address) {
    if (typeof name !== "string" || !name.trim() || name.length > 80)
      throw Error("Endpoint name required");
    const origin = urlFor(address),
      old = this.s.data.modelEndpoints.find((e) => e.origin === origin);
    if (old) old.name = name.trim();
    else
      this.s.data.modelEndpoints.push({
        id: randomUUID(),
        name: name.trim(),
        origin,
        type: "model-endpoint",
        adapter: "ollama",
        tools: false,
        approvals: false,
        resume: false,
        quota: false,
      });
    return this.s.save();
  }
  endpoint(id) {
    const e = this.s.data.modelEndpoints.find((e) => e.id === id);
    if (!e) throw Error("Endpoint not found");
    urlFor(e.origin);
    return e;
  }
  async request(endpoint, route, init, signal, max = 1024 * 1024) {
    const response = await this.fetch(urlFor(endpoint.origin) + route, {
      ...init,
      redirect: "error",
      signal,
    });
    if (!response.ok) throw Error("Model endpoint HTTP " + response.status);
    let bytes = 0,
      text = "";
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > max) throw Error("The model reply exceeds the size limit");
      text += decoder.decode(chunk, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  }
  async detect(id) {
    const e = this.endpoint(id);
    try {
      const result = await this.request(
        e,
        "/api/tags",
        {},
        AbortSignal.timeout(5000),
      );
      if (!Array.isArray(result.models))
        throw Error("Could not get the Ollama model list");
      e.models = result.models
        .slice(0, 100)
        .filter((m) => typeof m.name === "string" && m.name.length <= 200)
        .map((m) => ({
          name: m.name,
          size: m.size ?? null,
          digest: m.digest || null,
        }));
      e.checkedAt = new Date().toISOString();
      e.error = null;
      e.favorites = (e.favorites || []).filter((name) => e.models.some((m) => m.name === name));
      try {
        const disk = fs.statfsSync(os.homedir());
        e.diskFree = disk.bavail * disk.bsize;
      } catch {
        e.diskFree = null;
      }
    } catch (error) {
      e.error = error.message;
      e.checkedAt = new Date().toISOString();
    }
    return this.s.save();
  }
  async generate(id, projectId, model, prompt, taskId) {
    this.s.project(projectId);
    if (taskId) this.s.taskForProject(taskId, projectId);
    const e = this.endpoint(id);
    if (!e.models?.some((m) => m.name === model))
      throw Error("Read the available models first and choose one");
    if (
      typeof prompt !== "string" ||
      !prompt.trim() ||
      Buffer.byteLength(prompt) > 32000
    )
      throw Error("Model input must be 1–32000 bytes");
    if (this.closing || this.active.size >= this.s.executionLimit("maxModels"))
      throw Error("The local model concurrency limit or shutdown is active");
    const controller = new AbortController(),
      record = {
        id: randomUUID(),
        endpointId: id,
        projectId,
        taskId: taskId || null,
        model,
        type: "model-generation",
        status: "running",
        startedAt: new Date().toISOString(),
        tools: false,
      };
    this.active.set(record.id, controller);
    this.s.data.modelRuns.push(record);
    this.s.save();
    try {
      const result = await this.request(
        e,
        "/api/generate",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            prompt,
            stream: false,
            keep_alive: e.keepAlive && e.keepAlive !== "0" ? e.keepAlive : 0,
            options: { num_predict: 2048 },
          }),
        },
        AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]),
      );
      if (!result.done || typeof result.response !== "string")
        throw Error("The model did not report a completed reply");
      record.status = "completed";
      record.durationNs = result.total_duration ?? null;
      const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
      this.s.data.usage.push({
        eventId: record.id,
        source: "ollama-generate",
        provider: "ollama",
        model,
        projectId,
        taskId: taskId || null,
        runId: record.id,
        at: new Date().toISOString(),
        input: count(result.prompt_eval_count),
        output: count(result.eval_count),
        cachedInput: count(result.prompt_eval_cached_count),
        quality:
          count(result.prompt_eval_count) !== null &&
          count(result.eval_count) !== null
            ? "measured"
            : "unknown",
        jobType: "manual-generation",
      });
      return { record, response: result.response };
    } catch (error) {
      record.status = controller.signal.aborted ? "cancelled" : "failed";
      record.error = error.message;
      throw error;
    } finally {
      record.finishedAt = new Date().toISOString();
      this.active.delete(record.id);
      this.s.save();
    }
  }
  async pull(id, model) {
    if (!validModel(model)) throw Error("Invalid model name");
    const e = this.endpoint(id);
    if (this.closing || this.active.size >= this.s.executionLimit("maxModels"))
      throw Error("The local model concurrency limit or shutdown is active");
    const controller = new AbortController(), record = {
      id: randomUUID(), endpointId: id, model, type: "model-pull", status: "running",
      startedAt: new Date().toISOString(), tools: false,
    };
    this.active.set(record.id, controller);
    this.s.data.modelRuns.push(record); this.s.save();
    try {
      await this.request(e, "/api/pull", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: model, stream: false }) }, AbortSignal.any([controller.signal, AbortSignal.timeout(20 * 60 * 1000)]), 2 * 1024 * 1024);
      record.status = "completed";
      await this.detect(id);
      return record;
    } catch (error) {
      record.status = controller.signal.aborted ? "cancelled" : "failed";
      record.error = error.message;
      throw error;
    } finally {
      record.finishedAt = new Date().toISOString();
      this.active.delete(record.id); this.s.save();
    }
  }
  async remove(id, model) {
    if (!validModel(model)) throw Error("Invalid model name");
    const e = this.endpoint(id);
    await this.request(e, "/api/delete", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: model }) }, AbortSignal.timeout(30000));
    e.models = (e.models || []).filter((item) => item.name !== model);
    return this.s.save();
  }
  async loaded(id) {
    const e = this.endpoint(id);
    const result = await this.request(e, "/api/ps", {}, AbortSignal.timeout(5000));
    e.loaded = (Array.isArray(result.models) ? result.models : [])
      .slice(0, 20)
      .filter((m) => validModel(m.name))
      .map((m) => ({ name: m.name, sizeVram: m.size_vram ?? null, expiresAt: m.expires_at || null }));
    return this.s.save();
  }
  async unload(id, model) {
    if (!validModel(model)) throw Error("Invalid model name");
    const e = this.endpoint(id);
    // Ollama unloads a model when it receives an empty request with keep_alive 0.
    await this.request(e, "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, keep_alive: 0 }) }, AbortSignal.timeout(30000));
    return this.loaded(id);
  }
  keepAlive(id, value) {
    if (!keepAliveValues.includes(value)) throw Error("Invalid keep-in-memory duration");
    this.endpoint(id).keepAlive = value;
    return this.s.save();
  }
  favorite(id, model) {
    const e = this.endpoint(id);
    if (!e.models?.some((item) => item.name === model)) throw Error("The model is not loaded on this connection");
    const list = e.favorites || [];
    e.favorites = list.includes(model) ? list.filter((name) => name !== model) : [...list, model];
    return this.s.save();
  }
  projectDefault(projectId, values) {
    const p = this.s.project(projectId), { endpointId, model, purpose } = values || {};
    if (!validModel(model) || !["review", "debug", "docs"].includes(purpose))
      throw Error("Invalid local model default");
    const e = this.endpoint(endpointId);
    if (!e.models?.some((item) => item.name === model))
      throw Error("Scan the local model first for the default");
    p.localModels ||= {};
    p.localModels[purpose] = { endpointId, model };
    return this.s.save();
  }
  cancel(id) {
    const c = this.active.get(id);
    if (!c) throw Error("No active model request found");
    c.abort();
    return this.s.data;
  }
  shutdown() {
    this.closing = true;
    for (const c of this.active.values()) c.abort();
  }
}
module.exports = { ModelEndpoints };
