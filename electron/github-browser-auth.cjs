const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

const attempts = new WeakMap();

function credentialProcess(file, args, env, signal, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, {
      cwd: os.tmpdir(), env, signal, timeout: 180000, maxBuffer: 16 * 1024, windowsHide: true,
    }, (error, stdout) => {
      if (error) reject(Error("GitHub authorization did not complete. Check the browser and the Git Credential Manager installation."));
      else resolve(stdout);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

async function browserCredential(signal) {
  await require("./shell-path.cjs").ready();
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GCM_|GIT_CONFIG|GIT_TRACE|GIT_CURL_VERBOSE)/i.test(key)));
  Object.assign(env, { GCM_GITHUB_AUTHMODES: "browser", GCM_CREDENTIAL_STORE: "none", GCM_INTERACTIVE: "true", GIT_TERMINAL_PROMPT: "1" });
  const configured = process.env.ARKELAB_GCM_BIN;
  if (configured && (!path.isAbsolute(configured) || !fs.existsSync(configured))) throw Error("Invalid Git Credential Manager path");
  const helperArgs = configured ? ["get"] : ["credential-manager", "get"];
  const result = await credentialProcess(configured || "git", helperArgs, env, signal, "protocol=https\nhost=github.com\n\n");
  const token = /^password=(.+)$/m.exec(result)?.[1]?.trim();
  if (!token) throw Error("Could not get GitHub authorization from the browser session");
  return token;
}

async function cliCredential(signal) {
  await require("./shell-path.cjs").ready();
  const env = { ...process.env, GH_PROMPT_DISABLED: "1" };
  for (const key of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "GH_DEBUG"]) delete env[key];
  const result = await credentialProcess("gh", ["auth", "token", "--hostname", "github.com"], env, signal, "").catch(() => {
    throw Error("No saved GitHub CLI session found on this computer");
  });
  return result.trim();
}

function githubLoginStatus(manager) {
  const attempt = attempts.get(manager.s);
  return { ...manager.status(), team: manager.teamStatus(), loginState: attempt?.state || "idle", loginError: attempt?.error || null };
}

function stopGithubLogin(manager) {
  const attempt = attempts.get(manager.s);
  attempts.delete(manager.s);
  attempt?.controller.abort();
  return githubLoginStatus(manager);
}

function startGithubLogin(manager, source, credentials = { browser: browserCredential, cli: cliCredential }, onVerified) {
  manager.checkActive();
  if (!["browser", "cli"].includes(source)) throw Error("Invalid GitHub sign-in method");
  if (attempts.get(manager.s)?.state === "waiting") return githubLoginStatus(manager);
  const attempt = { state: "waiting", controller: new AbortController() };
  attempts.set(manager.s, attempt);
  const { signal } = attempt.controller;
  Promise.resolve().then(async () => {
    const token = await credentials[source](signal);
    signal.throwIfAborted();
    await manager.connect(token, signal);
    signal.throwIfAborted();
    attempt.state = "verified";
    await onVerified?.();
  }).catch(error => {
    if (signal.aborted) return;
    attempt.state = "failed";
    attempt.error = error.message;
  });
  return githubLoginStatus(manager);
}

module.exports = { githubLoginStatus, startGithubLogin, stopGithubLogin };
