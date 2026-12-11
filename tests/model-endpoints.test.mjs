import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs"),
  { ModelEndpoints } = require("../electron/model-endpoints.cjs");
test("model endpoint detection never infers; explicit generation has no tools, records usage once and can be cancelled", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-model-")),
    s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(root);
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-model-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const calls = [];
  let defer = false;
  const m = new ModelEndpoints(s, async (url, init) => {
    calls.push({ url, init });
    if (defer)
      return new Promise((_, reject) =>
        init.signal.addEventListener("abort", () => reject(Error("aborted")), {
          once: true,
        }),
      );
    return new Response(
      JSON.stringify(
        url.endsWith("/api/tags")
          ? { models: [{ name: "fixture" }] }
          : url.endsWith("/api/ps")
            ? { models: [{ name: "fixture", size_vram: 10, expires_at: "soon" }] }
          : {
              done: true,
              response: "fixture reply",
              prompt_eval_count: 12,
              eval_count: 5,
              total_duration: 100,
            },
      ),
    );
  });
  assert.throws(() => m.save("Bad", "https://example.com"), /local Ollama/);
  assert.throws(() => m.save("Bad", "http://127.0.0.1:11434/path"), /local Ollama/);
  m.save("Local", "http://localhost:11434");
  const id = s.data.modelEndpoints[0].id;
  await m.detect(id);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://127.0.0.1:11434/api/tags");
  assert.equal(s.data.modelRuns.length, 0);
  const result = await m.generate(id, p.id, "fixture", "Only this text");
  assert.equal(result.response, "fixture reply");
  const body = JSON.parse(calls[1].init.body);
  assert.equal(body.prompt, "Only this text");
  assert.equal(body.tools, undefined);
  assert.equal(body.system, undefined);
  assert.equal(s.data.usage[0].input, 12);
  assert.equal(s.data.usage.length, 1);
  assert.ok(!fs.readFileSync(s.file, "utf8").includes("Only this text"));
  assert.ok(!fs.readFileSync(s.file, "utf8").includes("fixture reply"));
  m.projectDefault(p.id, { endpointId: id, model: "fixture", purpose: "review" });
  assert.equal(s.project(p.id).localModels.review.model, "fixture");
  await m.pull(id, "qwen2.5-coder:7b");
  assert.equal(s.data.modelRuns.at(-1).status, "completed");
  assert.throws(() => m.keepAlive(id, "1h"), /[Ii]nvalid/);
  m.keepAlive(id, "30m");
  await m.generate(id, p.id, "fixture", "Warm");
  assert.equal(JSON.parse(calls.at(-1).init.body).keep_alive, "30m");
  m.favorite(id, "fixture");
  assert.deepEqual(s.data.modelEndpoints[0].favorites, ["fixture"]);
  m.favorite(id, "fixture");
  assert.deepEqual(s.data.modelEndpoints[0].favorites, []);
  assert.throws(() => m.favorite(id, "missing"), /not loaded/);
  await m.loaded(id);
  assert.equal(s.data.modelEndpoints[0].loaded[0].sizeVram, 10);
  await m.unload(id, "fixture");
  const unloadBody = JSON.parse(calls.at(-2).init.body);
  assert.equal(unloadBody.keep_alive, 0);
  assert.equal(unloadBody.prompt, undefined);
  defer = true;
  const pending = m.generate(id, p.id, "fixture", "Cancelable");
  const run = s.data.modelRuns.at(-1);
  await assert.rejects(
    m.generate(id, p.id, "fixture", "No parallel"),
    /limit/,
  );
  m.cancel(run.id);
  await assert.rejects(pending, /aborted/);
  assert.equal(run.status, "cancelled");
  assert.equal(s.data.usage.length, 2);
  defer = false;
  await m.remove(id, "fixture");
  assert.equal(s.data.modelEndpoints[0].models.some((model) => model.name === "fixture"), false);
});
test("layout is saved under one key and invalid sizing is rejected", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-layout-")),
    s = new Services(path.join(root, "state.json"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-layout-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  s.layoutSave("default", { dock: "bottom", width: 300, splitRatio: 60 });
  assert.equal(
    new Services(s.file).data.preferences.layouts.default.splitRatio,
    60,
  );
  assert.throws(() => s.layoutSave("missing", { dock: "right" }));
  assert.throws(() => s.layoutSave("default", { width: 999 }));
});
