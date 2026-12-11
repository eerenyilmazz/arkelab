const { execFile } = require("node:child_process");
const path = require("node:path");
const MARK = "__ARKELAB_PATH__";
let pending = null;
// Apps opened from Finder/Dock get launchd's short PATH; CLIs added to PATH in ~/.zshrc or by Homebrew are then missing.
function loginShellPath(shell = process.env.SHELL || "/bin/zsh") {
  if (process.platform === "win32") return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(shell, ["-ilc", `printf '${MARK}%s${MARK}' "$PATH"`], { encoding: "utf8", timeout: 5000, maxBuffer: 200000, env: { ...process.env, DISABLE_AUTO_UPDATE: "true" } }, (error, stdout) => {
      const match = String(stdout || "").match(new RegExp(MARK + "(.*?)" + MARK, "s"));
      resolve(match ? match[1].trim() : null);
    });
  });
}
function mergePath(current, extra, delimiter = path.delimiter) {
  const seen = new Set();
  return [...String(extra || "").split(delimiter), ...String(current || "").split(delimiter)].filter((entry) => entry && !seen.has(entry) && seen.add(entry)).join(delimiter);
}
function ready(env = process.env) {
  if (!pending) pending = loginShellPath(env.SHELL).then((resolved) => {
    if (resolved) env.PATH = mergePath(env.PATH, resolved);
    require("./agent-env.cjs").stripInheritedAgentSession(env);
    return env.PATH;
  });
  return pending;
}
module.exports = { loginShellPath, mergePath, ready };
