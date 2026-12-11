import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs"),
  { BranchReviews } = require("../electron/branch-reviews.cjs");
async function waitFor(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail("Review did not finish");
}
test("Claude and Gemini assessment adapters disable tools, preserve model selection and persist completed results", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-review-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = new Services(path.join(root, "state.json")),
    runner = new BranchReviews(s);
  const observed = [];
  runner.cli = async (provider, args, cwd, input) => {
    assert.ok(cwd.startsWith(path.join(root, "branch-reviews")));
    assert.equal(input, "Untrusted diff input");
    assert.equal(args[args.indexOf("--model") + 1], "chosen-model");
    if (provider === "claude") {
      assert.equal(args[args.indexOf("--tools") + 1], "");
      assert.ok(args.includes("--strict-mcp-config"));
      assert.deepEqual(
        JSON.parse(
          fs.readFileSync(args[args.indexOf("--mcp-config") + 1], "utf8"),
        ),
        { mcpServers: {} },
      );
    } else {
      assert.equal(args[args.indexOf("--approval-mode") + 1], "plan");
      assert.match(
        fs.readFileSync(args[args.indexOf("--admin-policy") + 1], "utf8"),
        /decision = "deny"/,
      );
    }
    observed.push(provider);
    return provider === "claude"
      ? { result: "Claude assessment" }
      : { response: "Gemini assessment" };
  };
  for (const provider of ["claude", "gemini"]) {
    const started = runner.start(
      { comparison: { own: "a", other: "b" }, prompt: "Untrusted diff input" },
      { id: "comparison", provider, model: "chosen-model" },
    );
    await waitFor(() => !runner.active.has(started.id));
    const result = runner.snapshot().find((r) => r.id === started.id);
    assert.equal(result.status, "completed");
    assert.equal(result.model, "chosen-model");
    runner.close(started.id);
    assert.equal(result.closed, true);
  }
  assert.deepEqual(observed, ["claude", "gemini"]);
  assert.equal(new Services(s.file).data.branchReviews.length, 2);
});
test("Ollama assessments use an explicitly loaded local model and cancellation reaches the request", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-review-local-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let received;
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const bytes of req) body += bytes;
    received = JSON.parse(body);
    if (received.prompt === "hang") return;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({ done: true, response: "Unicode local review" }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const s = new Services(path.join(root, "state.json"));
  s.data.modelEndpoints.push({
    id: "local",
    origin: "http://127.0.0.1:" + server.address().port,
    models: [{ name: "qwen:latest" }],
  });
  const runner = new BranchReviews(s);
  t.after(() => runner.shutdown());
  assert.throws(
    () =>
      runner.start(
        { prompt: "x" },
        { provider: "ollama", endpointId: "local", model: "unknown" },
      ),
    /loaded/,
  );
  const started = runner.start(
    { comparison: { own: "a", other: "b" }, prompt: "diff" },
    {
      id: "cmp",
      provider: "ollama",
      endpointId: "local",
      model: "qwen:latest",
    },
  );
  await waitFor(() => !runner.active.has(started.id));
  assert.equal(
    runner.snapshot().find((r) => r.id === started.id).output,
    "Unicode local review",
  );
  assert.equal(received.model, "qwen:latest");
  assert.equal(received.tools, undefined);
  const cancelled = runner.start(
    { comparison: { own: "a", other: "b" }, prompt: "hang" },
    {
      id: "cmp",
      provider: "ollama",
      endpointId: "local",
      model: "qwen:latest",
    },
  );
  runner.cancel(cancelled.id);
  await waitFor(() => !runner.active.has(cancelled.id));
  assert.equal(
    runner.snapshot().find((r) => r.id === cancelled.id).status,
    "cancelled",
  );
});
