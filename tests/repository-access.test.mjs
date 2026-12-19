import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { RepositoryAccess } = require("../electron/repository-access.cjs");

const REMOTE = "https://github.com/example/project.git";
const TTL_MS = 60000;
const user = { login: "octo", id: 7 };
const repository = (permissions = { admin: true, push: true }) => ({ full_name: "example/project", permissions });

function setup({ remote = REMOTE, session = "s1", responses } = {}) {
  const ctx = { remote, session, time: 1000, calls: [] };
  const answers = responses || { "/user": user, "/repos/example/project": repository() };
  const api = async (route) => {
    ctx.calls.push(route);
    const answer = answers[route];
    if (answer instanceof Error) throw answer;
    return typeof answer === "function" ? answer(ctx) : answer;
  };
  ctx.access = new RepositoryAccess(() => ctx.remote, () => ctx.session, api, () => ctx.time);
  return ctx;
}

test("a non-GitHub remote reports local and is never queried", async () => {
  const ctx = setup({ remote: "git@gitlab.example.test:group/project.git" });
  assert.equal(ctx.access.supported(), false);
  const state = await ctx.access.refresh();
  assert.deepEqual(state, { provider: "local", verified: false, admin: false, push: false, error: null });
  assert.equal(ctx.calls.length, 0);
});

test("refresh requires an app session", async () => {
  const ctx = setup({ session: null });
  await assert.rejects(ctx.access.refresh(), /session is required/);
});

test("verified permissions are cached until they expire", async () => {
  const ctx = setup();
  const state = await ctx.access.refresh();
  assert.equal(state.verified, true);
  assert.equal(state.admin, true);
  assert.equal(state.login, "octo");
  await ctx.access.refresh();
  assert.equal(ctx.calls.length, 2);
  ctx.time += TTL_MS;
  assert.equal(ctx.access.state().verified, false);
  await ctx.access.refresh();
  assert.equal(ctx.calls.length, 4);
});

test("a changed session or remote invalidates the cached state", async () => {
  const ctx = setup();
  await ctx.access.refresh();
  ctx.session = "s2";
  assert.equal(ctx.access.state().verified, false);
  ctx.session = "s1";
  ctx.remote = "https://github.com/example/other.git";
  assert.equal(ctx.access.state().verified, false);
});

test("a repository name mismatch or missing permissions is refused", async () => {
  const wrong = setup({ responses: { "/user": user, "/repos/example/project": { full_name: "evil/project", permissions: { admin: true } } } });
  await assert.rejects(wrong.access.refresh(), /Could not verify GitHub permission/);
  assert.equal(wrong.access.state().verified, false);
  const missing = setup({ responses: { "/user": user, "/repos/example/project": { full_name: "example/project" } } });
  await assert.rejects(missing.access.refresh(), /Could not verify/);
});

test("a session change during the query is refused", async () => {
  const ctx = setup({
    responses: {
      "/user": user,
      "/repos/example/project": (c) => { c.session = "s2"; return repository(); },
    },
  });
  await assert.rejects(ctx.access.refresh(), /Could not verify/);
  assert.equal(ctx.access.state().verified, false);
});

test("concurrent refreshes share one query", async () => {
  const ctx = setup();
  const [a, b] = await Promise.all([ctx.access.refresh(), ctx.access.refresh()]);
  assert.equal(a.verified && b.verified, true);
  assert.equal(ctx.calls.length, 2);
});

test("requireAdmin always re-checks and refuses non-admins", async () => {
  const admin = setup();
  await admin.access.refresh();
  await admin.access.requireAdmin();
  assert.equal(admin.calls.length, 4);
  const writer = setup({ responses: { "/user": user, "/repos/example/project": repository({ admin: false, push: true }) } });
  await assert.rejects(writer.access.requireAdmin(), /admin permission is required/);
  assert.equal(writer.access.state().push, true);
});
