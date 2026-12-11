import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs"),
  { Bridge } = require("../electron/bridge.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-agent-daily-")),
    source = path.join(root, "source"),
    other = path.join(root, "other");
  fs.mkdirSync(source);
  fs.mkdirSync(other);
  fs.writeFileSync(
    path.join(source, "README.md"),
    "# Ocean Studio\nReusable source",
  );
  fs.writeFileSync(
    path.join(source, "package.json"),
    JSON.stringify({
      scripts: {
        check: 'node -e "console.log(123)"',
        dev: "node -e \"console.log('ARKE_AGENT_DAILY_READY');setInterval(()=>{},1000)\"",
      },
    }),
  );
  const s = new Services(path.join(root, "private/state.json")),
    p = s.addProject(source),
    q = s.addProject(other);
  t.after(async () => {
    await s.servicesShutdown();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { s, p, q, source };
}
test("all-provider project guide preserves original instructions, is idempotent and remains a reviewed file plan", (t) => {
  const { s, p, source } = fixture(t);
  for (const file of ["AGENTS.md", "CLAUDE.md", "GEMINI.md"])
    fs.writeFileSync(path.join(source, file), "# Original " + file + "\n");
  const values = {
    commands: { start: "dev", test: "check" },
    paths: ["src"],
    documents: [],
    doneCriteria: "Tests pass",
    taskSource: "local",
  };
  const plan = s.definitionPlan(p.id, values, "all");
  assert.equal(fs.existsSync(path.join(source, "arkelab-context.md")), false);
  s.filesApply(plan.id, plan.hash);
  const guide = fs.readFileSync(
    path.join(source, "arkelab-context.md"),
    "utf8",
  );
  for (const capability of [
    "reuse.propose",
    "service.plan",
    "workflow.create",
    "tools.list",
    "npm run check",
  ])
    assert.ok(guide.includes(capability));
  const second = s.definitionPlan(p.id, values, "all");
  s.filesApply(second.id, second.hash);
  for (const file of ["AGENTS.md", "CLAUDE.md", "GEMINI.md"]) {
    const text = fs.readFileSync(path.join(source, file), "utf8");
    assert.ok(text.startsWith("# Original"));
    assert.equal(text.split("<!-- arkelab:context:start -->").length, 2);
  }
});
test("agent bootstrap connects Codex, Claude and Gemini to the project MCP bridge without replacing other settings", (t) => {
  const { s, p, source } = fixture(t);
  const { prepareAgentProject } = require("../electron/agent-bootstrap.cjs");
  fs.mkdirSync(path.join(source, ".gemini"));
  fs.writeFileSync(path.join(source, ".gemini/settings.json"), JSON.stringify({ hooks: { BeforeTool: [] } }));
  s.preferences({ agentTools: true });
  prepareAgentProject(s, p.id);
  prepareAgentProject(s, p.id);
  for (const provider of ["codex", "claude", "gemini"]) {
    const servers = s.aiToolsList(p.id, provider).servers.filter(server => server.name === "arkelab");
    assert.equal(servers.length, 1);
    assert.equal(servers[0].endpoint, "node");
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(source, ".gemini/settings.json"), "utf8")).hooks, { BeforeTool: [] });
  assert.ok(fs.existsSync(path.join(source, "arkelab-agent/mcp.cjs")));
});
test("agent template drafts are scoped, reviewed and persistent; workflow bridge cannot approve human review", async (t) => {
  const { s, p, q, source } = fixture(t),
    bridge = await new Bridge().start();
  t.after(() => bridge.close());
  s.preferences({
    agentTools: true,
    agentToolPermissions: ["packages", "recipes"],
  });
  const env = bridge.grant(s, p.id),
    second = bridge.grant(s, p.id);
  const invoke = async (action, args = {}, grant = env) => {
    const response = await fetch(grant.ARKELAB_ENDPOINT + "/action", {
      method: "POST",
      headers: { Authorization: "Bearer " + grant.ARKELAB_TOKEN },
      body: JSON.stringify({ action, args }),
    });
    const result = { status: response.status, ...(await response.json()) };
    return result;
  };
  const proposed = await invoke("reuse.propose", {
    name: "Ocean infrastructure",
    mode: "template",
    paths: ["README.md"],
    parameters: { companyName: { type: "string", default: "Ocean Studio" } },
    projectId: q.id,
  });
  assert.equal(proposed.status, 200);
  assert.equal(s.data.filePackages.length, 0);
  assert.equal(s.reuseProposals(q.id).length, 0);
  assert.throws(() => s.reuseAccept(q.id, proposed.result.proposalId));
  const restored = new Services(s.file);
  assert.equal(restored.reuseProposals(p.id).length, 1);
  assert.ok(
    restored
      .reuseProposals(p.id)[0]
      .draft.files[0].content.includes("{{companyName}}"),
  );
  s.reuseAccept(p.id, proposed.result.proposalId);
  assert.equal(s.data.filePackages.length, 1);
  assert.equal(s.reuseProposals(p.id).length, 0);
  assert.equal(
    (
      await invoke("reuse.propose", {
        name: "Escape",
        mode: "snapshot",
        paths: ["../other/README.md"],
      })
    ).status,
    400,
  );
  const info = await invoke("project.info");
  assert.ok(info.result.scripts.check);
  assert.equal(
    (await invoke("workflow.create", { name: "Invalid", scripts: ["absent"] }))
      .status,
    400,
  );
  const created = await invoke("workflow.create", {
    name: "Check",
    scripts: ["check"],
    humanReview: true,
  });
  assert.equal(created.result.started, false);
  assert.equal(
    (await invoke("workflow.next", { id: created.result.id })).status,
    200,
  );
  const w = s.data.workflows.find((w) => w.id === created.result.id);
  assert.equal(w.cursor, 1);
  assert.equal(
    (await invoke("workflow.next", { id: w.id, approvalToken: "ignored" }))
      .status,
    400,
  );
  await s.workflowNext(w.id);
  assert.ok(w.reviewToken);
  const listed = await invoke("workflow.list");
  assert.ok(!JSON.stringify(listed).includes(w.reviewToken));
  s.workflowCreate("Other", q.id, [{ type: "review" }]);
  assert.equal(
    (await invoke("workflow.next", { id: s.data.workflows.at(-1).id })).status,
    400,
  );
  const plan = await invoke("service.plan", { script: "dev" });
  assert.equal(plan.status, 200);
  assert.equal(
    (
      await invoke(
        "service.start",
        { id: plan.result.id, hash: plan.result.hash },
        second,
      )
    ).status,
    400,
  );
  assert.equal(
    (await invoke("service.start", { id: plan.result.id, hash: "stale" }))
      .status,
    400,
  );
  const started = await invoke("service.start", {
    id: plan.result.id,
    hash: plan.result.hash,
  });
  assert.equal(started.status, 200);
  assert.ok(Array.isArray(started.result));
  const record = started.result.at(-1);
  assert.equal(record.projectId, p.id);
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const status = await invoke("service.list");
    if (status.result.some((s) => s.output.includes("ARKE_AGENT_DAILY_READY")))
      break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal((await invoke("service.stop", { id: record.id })).status, 200);
  s.preferences({ agentToolPermissions: [] });
  assert.equal((await invoke("reuse.propose", {})).status, 400);
  assert.equal((await invoke("service.list")).status, 400);
  assert.equal(
    fs.readFileSync(path.join(source, "README.md"), "utf8"),
    "# Ocean Studio\nReusable source",
  );
});
