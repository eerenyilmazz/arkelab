import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url);
// The organization repository feature is off by default; the tests turn it on for a sample organization.
process.env.ARKELAB_TEAM_REPO = "example-org/arkelab";
const { GithubProjects } = require("../electron/github-projects.cjs");
const { githubLoginStatus, startGithubLogin, stopGithubLogin } = require("../electron/github-browser-auth.cjs");
const { Services } = require("../electron/services.cjs");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-github-profile-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = new Services(path.join(root, "profiles", "owner", "state.json"));
  const second = new Services(path.join(root, "profiles", "other", "state.json"));
  s.privateRoot = root;
  second.privateRoot = root;
  const safe = {
    isEncryptionAvailable: () => true,
    encryptString: () => Buffer.from("encrypted"),
    decryptString: () => "ghp_fixture_account_key_123456",
  };
  const calls = [], gitCalls = [];
  const repo = { id: 12, full_name: "org/private-repo", visibility: "private", owner: { login: "org", type: "Organization" }, permissions: { admin: true } };
  const fetcher = async (url, options) => {
    const route = new URL(url).pathname;
    assert.equal(new URL(url).origin, "https://api.github.com");
    assert.equal(options.redirect, "error");
    assert.match(options.headers.Authorization, /^Bearer ghp_fixture_/);
    calls.push([route, options.method, options.body ? JSON.parse(options.body) : null]);
    if (route === "/user") return Response.json({ id: 5, login: "op-user" });
    if (route === "/user/repos") return Response.json([repo]);
    if (route === "/user/orgs") return Response.json([{ login: "org" }]);
    if (route === "/repos/org/private-repo") {
      if (options.method === "PATCH" && JSON.parse(options.body).private === true) repo.visibility = "private";
      return Response.json(repo);
    }
    if (route.endsWith("/collaborators")) return Response.json([{ login: "dev-user", role_name: "read" }]);
    if (route.endsWith("/invitations")) return Response.json([{ id: 2, invitee: { login: "waiting" }, permissions: "read" }]);
    return new Response(null, { status: 204 });
  };
  const runGit = async (args, options) => {
    gitCalls.push([args, options]);
    if (args[0] === "clone") fs.writeFileSync(path.join(args.at(-1), "README.md"), "Fixture");
    if (args[0] === "remote") return "git@github.com:org/private-repo.git";
    return "";
  };
  return { root, s, second, safe, calls, gitCalls, repo, options: { fetcher, runGit } };
}

test("private repository catalog, import and sync are restricted to the active profile", async t => {
  const { s, second, safe, options, gitCalls } = fixture(t);
  const mgr = new GithubProjects(s, safe, options);
  await mgr.connect("ghp_fixture_account_key_123456");
  assert.equal(mgr.status().login, "op-user");
  assert.match(mgr.status().avatarUrl, /^https:\/\/avatars\.githubusercontent\.com\/u\/\d+\?v=4&s=64$/);
  assert.ok(!JSON.stringify(s.data).includes("ghp_fixture"));
  assert.equal(new GithubProjects(second, safe, options).status().connected, false);
  const catalog = await mgr.catalog();
  assert.deepEqual(catalog.organizations, ["org"]);
  const { projectId } = await mgr.import(catalog.repositories[0].name, path.join(path.dirname(s.file), "worktrees", "github-projects"));
  const project = s.project(projectId);
  assert.equal(project.mobileAccess, false);
  assert.match(s.fileRead(projectId, "README.md").content, /Fixture/);
  assert.throws(() => second.addProject(project.path), /profile's project area/);
  assert.deepEqual((await mgr.catalog(true)).repositories, []);
  await assert.rejects(mgr.sync(projectId), /sync is off/);
  mgr.setSync(projectId, true);
  await mgr.autoSync();
  assert.equal(gitCalls.filter(([args]) => args[0] === "fetch").length, 1);
  assert.ok(gitCalls.at(-1)[0].includes("https://github.com/org/private-repo.git"));
  await assert.rejects(mgr.sync(projectId, true), /No GitHub access/);
  mgr.disconnect();
  await assert.rejects(mgr.catalog(), /Connect the GitHub account/);
});

test("repository administrators can manage members and invitations only in private repositories", async t => {
  const { s, safe, options, calls, repo } = fixture(t);
  const mgr = new GithubProjects(s, safe, options);
  await mgr.connect("ghp_fixture_account_key_123456");
  const { projectId } = await mgr.import("org/private-repo", path.join(path.dirname(s.file), "worktrees"));
  assert.deepEqual((await mgr.team(projectId, "team", {})).members, [{ login: "dev-user", role: "read" }]);
  await mgr.team(projectId, "invite", { login: "new-user", role: "pull" });
  assert.deepEqual(calls.at(-1), ["/repos/org/private-repo/collaborators/new-user", "PUT", { permission: "pull" }]);
  await mgr.team(projectId, "cancelInvite", { inviteId: 2 });
  assert.equal(calls.at(-1)[1], "DELETE");
  repo.permissions.admin = false;
  await assert.rejects(mgr.team(projectId, "remove", { login: "dev-user" }), /admin permission/);
  repo.permissions.admin = true;
  repo.visibility = "public";
  await assert.rejects(mgr.team(projectId, "team", {}), /private repository/);
  assert.deepEqual(await mgr.makePrivate(projectId), { visibility: "private" });
  assert.deepEqual(calls.at(-1), ["/repos/org/private-repo", "PATCH", { private: true }]);
  assert.equal(s.project(projectId).github.visibility, "private");
  assert.throws(() => mgr.setSync(projectId, true, true), /No GitHub access/);
});

test("browser completion verifies the account and canceled sessions cannot store credentials", async t => {
  const { s, safe, options, calls } = fixture(t);
  const manager = new GithubProjects(s, safe, options);
  let finish;
  const auth = { browser: () => new Promise(resolve => { finish = resolve; }) };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const begin = startGithubLogin(manager, "browser", auth);
  assert.equal(begin.loginState, "waiting");
  assert.equal(begin.connected, false);
  await settle();
  stopGithubLogin(manager);
  finish("ghp_fixture_account_key_123456");
  await settle();
  assert.equal(githubLoginStatus(manager).loginState, "idle");
  assert.equal(manager.status().connected, false);
  assert.equal(calls.length, 0);
  startGithubLogin(manager, "browser", auth);
  await settle();
  finish("ghp_fixture_account_key_123456");
  await settle();
  const result = githubLoginStatus(manager);
  assert.equal(result.loginState, "verified");
  assert.equal(result.login, "op-user");
  assert.equal(calls[0][0], "/user");
  assert.equal(JSON.stringify(result).includes("ghp_fixture"), false);
});

test("only verified organization repository access automatically binds Arkhelab and respects revocation", async t => {
  const { s, safe, options, gitCalls } = fixture(t);
  const official = { id: 42, full_name: "example-org/arkelab", private: true, visibility: "private",
    owner: { login: "example-org", type: "Organization" }, permissions: { pull: true } };
  let membership = [];
  const manager = new GithubProjects(s, safe, {
    ...options,
    fetcher: (url, args) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/user/repos" && parsed.searchParams.get("affiliation") === "organization_member") {
        assert.equal(parsed.searchParams.get("visibility"), "private");
        return Promise.resolve(Response.json(membership));
      }
      return options.fetcher(url, args);
    },
  });
  await manager.connect("ghp_fixture_account_key_123456");
  const workspace = path.join(path.dirname(s.file), "worktrees", "github-projects");
  membership = [{ ...official, visibility: "public" }, { ...official, full_name: "other/Arkhelab" }];
  assert.equal((await manager.syncOrganizationProject(workspace)).state, "unavailable");
  assert.equal(gitCalls.length, 0);
  membership = [official];
  const ready = await manager.syncOrganizationProject(workspace);
  assert.equal(ready.state, "ready");
  assert.equal(ready.sync, true);
  assert.equal(s.visibleProjects()[0].id, ready.projectId);
  manager.setSync(ready.projectId, false);
  assert.equal((await manager.syncOrganizationProject(workspace)).sync, false);
  assert.equal(gitCalls.filter(([args]) => args[0] === "clone").length, 1);
  membership = [];
  assert.equal((await manager.syncOrganizationProject(workspace)).state, "unavailable");
  assert.deepEqual(s.visibleProjects(), []);
  assert.throws(() => s.project(ready.projectId), /must be verified again/);
  assert.ok(fs.existsSync(s.data.projects[0].path));
});

test("only a verified organization owner may manage a member's access to an organization repository", async t => {
  const { s, safe, options } = fixture(t);
  let ownerRole = "member";
  let targetRole = "member";
  const writes = [];
  const repo = { id: 42, full_name: "example-org/arkelab", visibility: "private",
    owner: { login: "example-org", type: "Organization" }, permissions: { admin: true } };
  const manager = new GithubProjects(s, safe, {
    ...options,
    fetcher: async (url, args) => {
      const { pathname } = new URL(url);
      if (pathname === "/user/memberships/orgs/example-org")
        return Response.json({ state: "active", role: ownerRole, user: { id: 5 }, organization: { login: "example-org" } });
      if (pathname === "/orgs/example-org/members") return Response.json([{ id: 15, login: "member-one" }]);
      if (pathname === "/orgs/example-org/repos") return Response.json([repo, { ...repo, id: 43, full_name: "other/proj" }]);
      if (pathname === "/repos/example-org/arkelab") return Response.json(repo);
      if (pathname === "/orgs/example-org/memberships/member-one")
        return Response.json({ role: targetRole, state: "active", user: { login: "member-one" } });
      if (pathname.endsWith("/member-one/permission")) return Response.json({ permission: "read", role_name: "read" });
      if (pathname.endsWith("/collaborators/member-one")) {
        writes.push({ pathname, method: args.method, body: args.body && JSON.parse(args.body) });
        return new Response(null, { status: 204 });
      }
      return options.fetcher(url, args);
    },
  });
  await manager.connect("ghp_fixture_account_key_123456");
  const change = { repo: "example-org/arkelab", login: "member-one", permission: "remove" };
  await assert.rejects(manager.organizationDirectory(), /organization owner/);
  await assert.rejects(manager.organizationRepositoryAccess(change, true), /organization owner/);
  ownerRole = "admin";
  const directory = await manager.organizationDirectory();
  assert.deepEqual(directory.members, [{ id: 15, login: "member-one" }]);
  assert.deepEqual(directory.repositories.map(item => item.name), [repo.full_name]);
  await assert.rejects(manager.organizationRepositoryAccess({ ...change, repo: "other/proj" }, true), /organization repository/);
  targetRole = "admin";
  await assert.rejects(manager.organizationRepositoryAccess(change, true), /Organization owners'/);
  assert.equal(writes.length, 0);
  targetRole = "member";
  const result = await manager.organizationRepositoryAccess(change, true);
  assert.deepEqual(result, { permission: "read", role: "read", editable: true });
  assert.equal(writes[0].method, "DELETE");
  await manager.organizationRepositoryAccess({ ...change, permission: "pull" }, true);
  assert.deepEqual(writes[1].body, { permission: "pull" });
});
