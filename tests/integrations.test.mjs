import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const { Integrations } = require("../electron/integrations.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-integration-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-integration-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const s = new Services(path.join(root, "private", "state.json"));
  const p = s.addProject(root);
  return { root, s, p };
}
const safe = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s).map((x) => x ^ 91),
  decryptString: (b) =>
    Buffer.from(b)
      .map((x) => x ^ 91)
      .toString(),
};
test("Jira read adapter scopes project, preserves cache on errors and never exports credentials", async (t) => {
  const { s, p, root } = fixture(t);
  let fail = false,
    calls = 0;
  const adapter = new Integrations(s, safe, async (url, options) => {
    assert.ok(url.startsWith("https://team.atlassian.net/"));
    assert.equal(options.redirect, "error");
    if (url.includes("/rest/agile/1.0/board?") || url.endsWith("/project/WEB/statuses"))
      return { ok: false, status: 403 };
    calls++;
    assert.ok(url.startsWith("https://team.atlassian.net/rest/api/3/search/jql?"));
    assert.ok(url.includes("project+%3D+%22WEB%22"));
    assert.equal(options.redirect, "error");
    if (fail) return { ok: false, status: 503, headers: new Headers({ "Retry-After": "60" }) };
    return {
      ok: true,
      json: async () => ({
        issues: [
          {
            key: "WEB-1",
            fields: {
              summary: "Remote work",
              status: {
                name: "In Progress",
                statusCategory: { key: "indeterminate" },
              },
            },
          },
        ],
      }),
    };
  });
  adapter.save({
    projectId: p.id,
    type: "jira",
    site: "https://team.atlassian.net",
    email: "dev@example.com",
    projectKey: "WEB",
    token: "PRIVATE_TEST_TOKEN",
  });
  const id = s.data.integrations[0].id;
  assert.ok(!fs.readFileSync(s.file, "utf8").includes("PRIVATE_TEST_TOKEN"));
  await adapter.sync(id);
  await adapter.sync(id);
  assert.equal(s.data.tasks.length, 1);
  assert.equal(s.data.tasks[0].source, "jira");
  assert.throws(() => s.moveTask(s.data.tasks[0].id, "done"));
  fail = true;
  await adapter.sync(id);
  assert.equal(s.data.integrations[0].cache.issues.length, 1);
  assert.ok(s.data.integrations[0].error.temporary);
  assert.equal(calls, 3);
  assert.equal(s.catalogExport().integrations, undefined);
  assert.throws(() =>
    adapter.save({
      projectId: p.id,
      type: "jira",
      site: "http://localhost",
      email: "x@y",
      projectKey: "WEB",
      token: "x",
    }),
  );
});
test("credentials fail closed without OS secure storage", (t) => {
  const { s, p } = fixture(t);
  const adapter = new Integrations(s, { isEncryptionAvailable: () => false });
  assert.throws(() =>
    adapter.save({
      projectId: p.id,
      type: "github",
      repo: "a/b",
      token: "private",
    }),
  );
  assert.equal(s.data.integrations.length, 0);
});
test("Jira connection verifies the selected account and project before storing credentials", async (t) => {
  const { s, p, root } = fixture(t);
  let projectVisible = false;
  const adapter = new Integrations(s, safe, async (url, options) => {
    assert.ok(url.startsWith("https://team.atlassian.net/rest/api/3/"));
    assert.match(options.headers.Authorization, /^Basic /);
    if (url.endsWith("/myself")) return { ok: true, json: async () => ({ accountId: "account-1", displayName: "Burak", emailAddress: "dev@example.com" }) };
    if (!projectVisible) return { ok: false, status: 404 };
    return { ok: true, json: async () => ({ id: "42", key: "ARKE", name: "ArkeLab" }) };
  });
  const input = { projectId: p.id, type: "jira", site: "https://team.atlassian.net", email: "dev@example.com", projectKey: "ARKE", token: "PRIVATE_TEST_TOKEN" };
  await assert.rejects(adapter.connect(input), /access/);
  assert.equal(s.data.integrations.length, 0);
  assert.equal(fs.existsSync(path.join(root, "private", "credentials")), false);
  projectVisible = true;
  const preview = await adapter.verifyJira(input);
  assert.equal(preview.accountId, "account-1");
  assert.equal(preview.projectName, "ArkeLab");
  await assert.rejects(adapter.connect({ ...input, expectedAccountId: "other" }), /account changed after verification/);
  await adapter.connect({ ...input, expectedAccountId: preview.accountId, expectedProjectId: preview.projectId });
  assert.equal(s.data.integrations[0].accountName, "Burak");
  assert.equal(s.data.integrations[0].remoteProjectId, "42");
  assert.ok(!fs.readFileSync(s.file, "utf8").includes("PRIVATE_TEST_TOKEN"));
  await assert.rejects(adapter.connect(input), /active Jira connection/);
});
test("workflow records real models-free checks and explicit human approval", async (t) => {
  const { s, p, root } = fixture(t);
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({
      name: "fixture",
      scripts: { check: "node -e \"console.log('ARKE_RECIPE_OK')\"" },
    }),
  );
  s.workflowCreate("Verify", p.id, [
    { type: "recipe", script: "check" },
    { type: "review" },
  ]);
  const w = s.data.workflows[0];
  await s.workflowNext(w.id);
  assert.equal(w.cursor, 1);
  assert.equal(s.data.runs[0].status, "passed");
  assert.ok(s.data.runs[0].output.includes("ARKE_RECIPE_OK"));
  await s.workflowNext(w.id);
  assert.equal(w.status, "waiting");
  assert.equal(w.cursor, 1);
  await s.workflowNext(w.id, w.reviewToken);
  assert.equal(w.status, "completed");
  assert.throws(() => s.workflowCreate("Bad", p.id, [{ type: "agent" }]));
});

test("Jira retries a transient read without repeating a write", async (t) => {
  const { s, p } = fixture(t);
  const requests = [];
  const adapter = new Integrations(s, safe, async (_url, { method }) => {
    requests.push(method);
    return requests.length === 2
      ? new Response(JSON.stringify({ ok: true }))
      : new Response(null, { status: 503 });
  });
  adapter.save({
    projectId: p.id,
    type: "jira",
    site: "https://team.atlassian.net",
    email: "dev@example.com",
    projectKey: "WEB",
    token: "test-token",
  });
  const connection = s.data.integrations[0];
  assert.deepEqual(await adapter.request(connection, "/rest/api/3/myself"), { ok: true });
  await assert.rejects(
    adapter.request(connection, "/rest/api/3/issue", { method: "POST", body: { fields: {} } }),
    { status: 503 },
  );
  assert.deepEqual(requests, ["GET", "GET", "POST"]);
});

test("a Jira incremental timeout falls back to a complete board refresh", async (t) => {
  const { s, p } = fixture(t);
  const modes = [];
  const adapter = new Integrations(s, safe, async (url) => {
    if (!url.includes("/search/jql?")) return new Response(null, { status: 403 });
    const partial = new URL(url).searchParams.get("jql").includes("updated >=");
    modes.push(partial ? "partial" : "full");
    if (partial) throw new DOMException("Timed out", "TimeoutError");
    return new Response(JSON.stringify({ issues: [] }));
  });
  adapter.save({
    projectId: p.id,
    type: "jira",
    site: "https://team.atlassian.net",
    email: "dev@example.com",
    projectKey: "WEB",
    token: "test-token",
  });
  const connection = s.data.integrations[0];
  await adapter.sync(connection.id);
  await adapter.sync(connection.id, { partial: true });
  assert.deepEqual(modes, ["full", "partial", "partial", "full"]);
  assert.equal(connection.error, null);
});
