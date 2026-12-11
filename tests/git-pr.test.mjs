import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { prStatus, prCreate } = createRequire(import.meta.url)("../electron/git-pr.cjs");

// A scripted git/gh pair: answers by the first arguments, records every gh call.
function fake({ branch = "arke-12-payment", published = true, pr = null, ghAuth = true } = {}) {
  const calls = [];
  return {
    calls,
    git: async (args) => {
      if (args[0] === "rev-parse" && args.includes("HEAD")) return branch;
      if (args[0] === "rev-parse") return "origin/main";
      if (args[0] === "ls-remote") return published ? "abc\trefs/heads/" + branch : "";
      if (args[0] === "push") throw Error("push must never run");
      return "";
    },
    gh: async (args) => {
      calls.push(args);
      if (args[0] === "auth" && !ghAuth) throw Error("not logged in");
      if (args[0] === "pr" && args[1] === "view") {
        if (!pr) throw Error("no pull requests found");
        return JSON.stringify(pr);
      }
      if (args[0] === "pr" && args[1] === "create") return "https://github.com/o/r/pull/7";
      return "gh version 2";
    },
  };
}

test("a published branch gets a PR to the default branch; an open PR is returned instead of a second one", async () => {
  const exec = fake();
  const result = await prCreate("/x", { title: "ARKE-12 payment" }, { exec });
  assert.equal(result.pr.url, "https://github.com/o/r/pull/7");
  const create = exec.calls.find((a) => a[1] === "create");
  assert.deepEqual(create.slice(0, 6), ["pr", "create", "--head", "arke-12-payment", "--base", "main"]);
  const existing = fake({ pr: { url: "https://github.com/o/r/pull/3", state: "OPEN", number: 3 } });
  const again = await prCreate("/x", { title: "x" }, { exec: existing });
  assert.equal(again.created, false);
  assert.ok(!existing.calls.some((a) => a[1] === "create"));
});

test("it never pushes: an unpublished branch, main itself or a missing gh login stop with a reason", async () => {
  await assert.rejects(prCreate("/x", { title: "t" }, { exec: fake({ published: false }) }), /not on GitHub yet/);
  await assert.rejects(prCreate("/x", { title: "t" }, { exec: fake({ branch: "main" }) }), /main branch itself/);
  const status = await prStatus("/x", { exec: fake({ ghAuth: false }) });
  assert.equal(status.available, false);
  assert.match(status.reason, /gh auth login/);
  await assert.rejects(prCreate("/x", { title: "" }, { exec: fake() }), /title/);
});

test("a project on GitHub shows its pull requests and CI through the signed-in GitHub CLI, with no token", async () => {
  const { githubOverview, githubRepo } = createRequire(import.meta.url)("../electron/git-pr.cjs");
  assert.equal(githubRepo("https://github.com/example-org/arkelab.git"), "example-org/arkelab");
  assert.equal(githubRepo("git@github.com:ayaz/tools"), "ayaz/tools");
  assert.equal(githubRepo("https://gitlab.com/a/b.git"), null);
  const calls = [];
  const exec = {
    git: async () => "git@github.com:example-org/arkelab.git",
    gh: async (args) => {
      calls.push(args[0] + " " + args[1]);
      if (args[0] === "auth") return "";
      if (args[0] === "pr") return JSON.stringify([{ number: 31, title: "Mobile", url: "https://github.com/x/pull/31", isDraft: true, state: "OPEN" }]);
      return JSON.stringify([{ databaseId: 7, name: "push", workflowName: "ArkeLab CI", status: "completed", conclusion: "failure", url: "https://github.com/x/actions/runs/7" }]);
    },
  };
  const overview = await githubOverview("/p", { exec });
  assert.equal(overview.repo, "example-org/arkelab");
  assert.deepEqual(overview.cache.pulls, [{ number: 31, title: "Mobile", state: "open", url: "https://github.com/x/pull/31", draft: true }]);
  assert.deepEqual(overview.cache.runs, [{ id: 7, name: "ArkeLab CI", status: "completed", conclusion: "failure", url: "https://github.com/x/actions/runs/7" }]);
  assert.deepEqual(calls.sort(), ["auth status", "pr list", "run list"]);
  assert.equal((await githubOverview("/p", { exec: { ...exec, gh: async () => { throw Error("not logged in"); } } })).available, false);
  assert.equal((await githubOverview("/p", { exec: { ...exec, git: async () => "https://gitlab.com/a/b.git" } })).available, false);
});
