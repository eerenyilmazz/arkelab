// Pull requests from the current branch through the GitHub CLI. It never pushes: a branch that is not
// on the remote yet is reported back, so publishing stays with the person (and the team's branch rules).
// Merging and rollback are not offered here; the repository owner merges into main.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

const branchName = /^(?!-)(?!.*(?:\.\.|\/\/|@\{|[~^:?*\[\\\s]))[A-Za-z0-9._/-]+(?<![./])$/;

function runner(cwd) {
  const exec = (file, args, timeout = 20000) => run(file, args, { cwd, timeout, windowsHide: true, maxBuffer: 4e6, env: { ...process.env, GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0", NO_COLOR: "1", CLICOLOR_FORCE: "0", GH_FORCE_TTY: "" } });
  return {
    git: async (args) => (await exec("git", args)).stdout.trim(),
    gh: async (args, timeout) => (await exec("gh", args, timeout)).stdout.trim(),
  };
}

async function prStatus(cwd, { exec = runner(cwd) } = {}) {
  let branch = "";
  try {
    branch = await exec.git(["rev-parse", "--abbrev-ref", "HEAD"]);
  } catch {
    return { available: false, reason: "This project is not a Git repository" };
  }
  if (!branch || branch === "HEAD") return { available: false, reason: "Detached HEAD; switch to a branch first" };
  let base = "main";
  try {
    base = (await exec.git(["rev-parse", "--abbrev-ref", "origin/HEAD"])).replace(/^origin\//, "") || "main";
  } catch {}
  try {
    await exec.gh(["--version"]);
  } catch {
    return { available: false, branch, base, reason: "GitHub CLI (gh) is not installed" };
  }
  try {
    await exec.gh(["auth", "status"]);
  } catch {
    return { available: false, branch, base, reason: "No GitHub CLI session; run gh auth login in the terminal" };
  }
  if (branch === base) return { available: false, branch, base, reason: `A PR cannot be opened from the ${base} branch itself; switch to a task or personal branch` };
  const published = await exec.git(["ls-remote", "--heads", "origin", branch]).then((out) => !!out, () => false);
  let pr = null;
  try {
    const view = JSON.parse(await exec.gh(["pr", "view", branch, "--json", "number,url,state,title,isDraft"]));
    if (view?.url) pr = view;
  } catch {}
  return { available: true, branch, base, published, pr, reason: published ? null : `${branch} branch is not on GitHub yet; publish it first` };
}

async function prCreate(cwd, { title, body = "", base, draft = false }, { exec = runner(cwd) } = {}) {
  if (typeof title !== "string" || !title.trim() || title.length > 200) throw Error("PR title must be 1–200 characters");
  if (typeof body !== "string" || body.length > 20000) throw Error("PR description is too long");
  const status = await prStatus(cwd, { exec });
  if (!status.available) throw Error(status.reason);
  if (status.pr && status.pr.state === "OPEN") return { created: false, pr: status.pr };
  if (!status.published) throw Error(status.reason);
  const target = base || status.base;
  if (!branchName.test(target) || !branchName.test(status.branch)) throw Error("Invalid branch name");
  const args = ["pr", "create", "--head", status.branch, "--base", target, "--title", title.trim(), "--body", body];
  if (draft) args.push("--draft");
  const url = (await exec.gh(args, 60000)).split("\n").find((line) => /^https:\/\//.test(line)) || null;
  return { created: true, pr: { url, state: "OPEN", title: title.trim(), isDraft: !!draft } };
}

// owner/name of a GitHub remote (HTTPS or SSH form), or null.
function githubRepo(url) {
  const match = String(url || "").trim().match(/^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  return match ? match[1] + "/" + match[2] : null;
}

// The project's GitHub repository seen through the GitHub CLI the person is already signed in to: open pull
// requests and recent workflow runs, in the shape a token-based GitHub connection caches.
async function githubOverview(cwd, { exec = runner(cwd) } = {}) {
  let repo = null;
  try { repo = githubRepo(await exec.git(["remote", "get-url", "origin"])); } catch {}
  if (!repo) return { available: false, reason: "The project's origin address is not a GitHub repo" };
  try { await exec.gh(["auth", "status"]); } catch { return { available: false, repo, reason: "GitHub CLI is not installed or has no session" }; }
  const [pulls, runs] = await Promise.all([
    exec.gh(["pr", "list", "--repo", repo, "--state", "open", "--limit", "50", "--json", "number,title,url,isDraft,state"]).then(JSON.parse),
    exec.gh(["run", "list", "--repo", repo, "--limit", "20", "--json", "databaseId,name,workflowName,status,conclusion,url"]).then(JSON.parse),
  ]);
  return {
    available: true,
    repo,
    lastSync: new Date().toISOString(),
    cache: {
      pulls: pulls.map((p) => ({ number: p.number, title: p.title, state: String(p.state || "").toLowerCase(), url: p.url, draft: !!p.isDraft })),
      runs: runs.map((r) => ({ id: r.databaseId, name: r.workflowName || r.name, status: r.status, conclusion: r.conclusion || null, url: r.url })),
      incomplete: pulls.length === 50,
    },
  };
}

module.exports = { prStatus, prCreate, githubOverview, githubRepo };
