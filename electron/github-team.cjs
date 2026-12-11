const { spawn } = require("node:child_process");
function githubRepo(remote) {
  const match =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(
      remote,
    );
  return match ? { owner: match[1], repo: match[2] } : null;
}
async function gitCredential(repo) {
  return new Promise((resolve, reject) => {
    const child = spawn("git", ["credential", "fill"], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        GCM_INTERACTIVE: "never",
      },
    });
    const timer = setTimeout(() => child.kill(), 15000);
    timer.unref();
    let text = "";
    child.stdout.on("data", (data) => {
      text += data;
      if (text.length > 20000) child.kill();
    });
    child.on("error", () => reject(Error("Could not read the Git identity")));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0)
        return reject(
          Error(
            "No GitHub session found; complete repository access with your Git identity",
          ),
        );
      const entry = Object.fromEntries(
        text
          .trim()
          .split("\n")
          .map((line) => {
            const i = line.indexOf("=");
            return [line.slice(0, i), line.slice(i + 1).trim()];
          }),
      );
      if (!entry.password)
        return reject(Error("No GitHub API identity found"));
      resolve(entry.password);
    });
    child.stdin.end("protocol=https\nhost=github.com\n" + (repo ? "path=" + repo.owner + "/" + repo.repo + ".git\n" : "") + "\n");
  });
}
async function credential(repo) {
  try { return await gitCredential(repo); }
  catch {
    // SSH users often authenticate the API through gh rather than GCM.
    const { promisify } = require('node:util');
    try {
      const { stdout } = await promisify(require('node:child_process').execFile)('gh', ['auth', 'token', '--hostname', 'github.com'], { windowsHide: true, timeout: 15000, maxBuffer: 20000 });
      const token = stdout.trim();
      if (!token || /[\r\n]/.test(token)) throw Error('invalid');
      return token;
    } catch { throw Error('No GitHub session found; complete your Git identity or the gh auth login connection'); }
  }
}
async function request(route, method = "GET", body) {
  const token = await credential();
  return requestWithToken(token, route, method, body);
}
async function requestWithToken(token, route, method = "GET", body) {
  const response = await fetch("https://api.github.com" + route, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  });
  let result = {};
  if (response.status !== 204) result = await response.json();
  if (!response.ok)
    throw Error(
      "GitHub HTTP " +
        response.status +
        ": " +
        String(result.message || "The operation could not complete").slice(0, 300),
    );
  return result;
}
async function sharedPullRequest(remote, branch, sha, owner = false) {
  const repo = githubRepo(remote);
  if (!repo)
    throw Error(
      "The automatic shared record PR flow requires a GitHub repository",
    );
  const prefix = "/repos/" + repo.owner + "/" + repo.repo;
  const existing = await request(
    prefix +
      "/pulls?state=open&base=main&head=" +
      encodeURIComponent(repo.owner + ":" + branch),
  );
  let pr = existing.find((p) => p.head.sha === sha) || existing[0];
  if (!pr)
    pr = await request(prefix + "/pulls", "POST", {
      title: "Sync the ArkeLab team membership record",
      head: branch,
      base: "main",
      body: "A signed shared record update created by ArkeLab. App source code is not sent to main automatically in this flow. The trusted main policy check only auto-merges allowed JSON records.",
    });
  if (owner && pr.head.sha === sha) {
    const checks = await request(prefix + "/commits/" + sha + "/check-runs");
    if (
      checks.check_runs?.some(
        (c) =>
          c.name === "ArkeLab Main policy" &&
          c.app?.id === 15368 &&
          c.conclusion === "success",
      )
    ) {
      try {
        const result = await request(
          prefix + "/pulls/" + pr.number + "/merge",
          "PUT",
          { sha, merge_method: "merge" },
        );
        if (result.merged) pr.state = "closed";
      } catch {
        /* Remains a visible PR if owner bypass or other protection is unavailable. */
      }
    }
  }
  return {
    number: pr.number,
    url: pr.html_url,
    sha: pr.head.sha,
    state: pr.state,
  };
}
module.exports = { githubRepo, request, requestWithToken, credential, sharedPullRequest };
