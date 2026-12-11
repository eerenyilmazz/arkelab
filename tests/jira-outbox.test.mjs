import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const { Integrations } = require("../electron/integrations.cjs");
const safe = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s),
  decryptString: (b) => b.toString(),
};
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-outbox-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-outbox-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(root);
  const remote = {
    status: "1",
    updated: "2026-10-19T10:00:00Z",
    posts: 0,
    offline: false,
    loseResponse: false,
    reject: null,
    required: false,
  };
  const fetcher = async (url, options) => {
    assert.ok(
      url.startsWith("https://team.atlassian.net/rest/api/3/issue/WEB-1"),
    );
    assert.equal(options.redirect, "error");
    if (remote.offline) throw Error("offline");
    if (options.method === "POST") {
      remote.posts++;
      assert.deepEqual(JSON.parse(options.body), { transition: { id: "21" } });
      if (remote.reject)
        return {
          ok: false,
          status: remote.reject,
          headers: { get: () => "60" },
        };
      remote.status = "2";
      remote.updated = "2026-10-19T11:00:00Z";
      if (remote.loseResponse) throw Error("response lost");
      return { ok: true, status: 204 };
    }
    return {
      ok: true,
      status: 200,
      json: async () =>
        url.includes("/transitions")
          ? {
              transitions: [
                {
                  id: "21",
                  name: "Start",
                  to: { id: "2", name: "In progress" },
                  fields: remote.required ? { reason: { required: true } } : {},
                },
              ],
            }
          : {
              key: "WEB-1",
              fields: {
                project: { key: "WEB" },
                summary: "Real task",
                status: { id: remote.status, name: "Todo" },
                updated: remote.updated,
              },
            },
    };
  };
  const adapter = new Integrations(s, safe, fetcher);
  adapter.save({
    projectId: p.id,
    type: "jira",
    site: "https://team.atlassian.net",
    email: "dev@example.invalid",
    projectKey: "WEB",
    token: "test",
  });
  const id = s.data.integrations[0].id;
  const enqueue = async () => {
    const plan = await adapter.jiraTransitions(id, "WEB-1");
    adapter.jiraEnqueue(id, plan.id, "21");
    return { plan, o: s.data.integrations[0].outbox.at(-1) };
  };
  return { s, adapter, id, remote, enqueue, fetcher };
}
test("Jira queue deduplicates plans, persists offline and never changes local source ownership", async (t) => {
  const { s, adapter, id, remote, enqueue, fetcher } = fixture(t);
  const { plan, o } = await enqueue();
  adapter.jiraEnqueue(id, plan.id, "21");
  assert.equal(s.data.integrations[0].outbox.length, 1);
  remote.offline = true;
  await adapter.jiraExecute(id, o.id);
  assert.equal(o.status, "queued");
  assert.equal(remote.posts, 0);
  const loaded = new Services(s.file),
    again = new Integrations(loaded, safe, fetcher);
  const restored = loaded.data.integrations[0].outbox[0];
  assert.equal(restored.id, o.id);
  restored.nextAttemptAt = null;
  remote.offline = false;
  await again.jiraExecute(id, restored.id);
  assert.equal(restored.status, "completed");
  assert.equal(remote.posts, 1);
  await assert.rejects(again.jiraExecute(id, restored.id));
  assert.equal(remote.posts, 1);
  assert.equal(loaded.data.tasks.length, 0);
  assert.equal(loaded.catalogExport().integrations, undefined);
});
test("a lost POST response is reconciled after restart without repeating the side effect", async (t) => {
  const { s, adapter, id, remote, enqueue, fetcher } = fixture(t),
    { o } = await enqueue();
  remote.loseResponse = true;
  await adapter.jiraExecute(id, o.id);
  assert.equal(o.status, "uncertain");
  assert.equal(remote.posts, 1);
  const loaded = new Services(s.file),
    again = new Integrations(loaded, safe, fetcher);
  await again.jiraExecute(id, o.id);
  assert.equal(loaded.data.integrations[0].outbox[0].status, "completed");
  assert.equal(remote.posts, 1);
});
test("remote changes, required transition fields and wrong project prevent writes", async (t) => {
  const { adapter, id, remote, enqueue } = fixture(t),
    { o } = await enqueue();
  remote.status = "3";
  await adapter.jiraExecute(id, o.id);
  assert.equal(o.status, "conflict");
  assert.equal(remote.posts, 0);
  adapter.jiraCancel(id, o.id);
  remote.required = true;
  const plan = await adapter.jiraTransitions(id, "WEB-1");
  assert.throws(() => adapter.jiraEnqueue(id, plan.id, "21"));
  await assert.rejects(adapter.jiraTransitions(id, "OTHER-1"));
  assert.equal(remote.posts, 0);
});
test("a comment after the plan does not conflict, and a conflicted operation does not lock the task", async (t) => {
  const { adapter, id, remote, enqueue } = fixture(t),
    { o } = await enqueue();
  remote.updated = "2026-10-19T10:01:00Z";
  await adapter.jiraExecute(id, o.id);
  assert.equal(o.status, "completed");
  assert.equal(remote.posts, 1);
  remote.status = "1";
  const second = (await enqueue()).o;
  remote.status = "3";
  await adapter.jiraExecute(id, second.id);
  assert.equal(second.status, "conflict");
  remote.status = "1";
  const third = (await enqueue()).o;
  assert.equal(second.status, "cancelled");
  assert.equal(third.status, "queued");
});
test("crash-in-flight with a different remote state blocks blind resend; rate limits persist", async (t) => {
  const { adapter, id, remote, enqueue } = fixture(t),
    { o } = await enqueue();
  o.status = "sending";
  await adapter.jiraExecute(id, o.id);
  assert.equal(o.status, "conflict");
  assert.equal(remote.posts, 0);
  adapter.jiraCancel(id, o.id);
  const next = (await enqueue()).o;
  remote.reject = 429;
  await adapter.jiraExecute(id, next.id);
  assert.equal(next.status, "queued");
  assert.ok(next.nextAttemptAt > Date.now());
  await assert.rejects(adapter.jiraExecute(id, next.id));
  assert.equal(remote.posts, 1);
});
test("parallel dispatches share a lock and UI revocation prevents a pending write", async (t) => {
  const { s, adapter, id, remote, enqueue, fetcher } = fixture(t),
    { o } = await enqueue();
  const parallel = await Promise.allSettled([
    adapter.jiraExecute(id, o.id),
    new Integrations(s, safe, fetcher).jiraExecute(id, o.id),
  ]);
  assert.equal(parallel.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(remote.posts, 1);
  remote.status = "1";
  const second = (await enqueue()).o;
  const revoked = new Integrations(s, safe, async (url, options) => {
    const result = await fetcher(url, options);
    if (url.includes("/transitions") && options.method === "GET")
      s.data.integrations[0].ui = false;
    return result;
  });
  await revoked.jiraExecute(id, second.id);
  assert.equal(second.status, "blocked");
  assert.equal(remote.posts, 1);
});
