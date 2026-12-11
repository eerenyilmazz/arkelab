const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const adapters = {
  shell: { id: "shell", name: "Shell", type: "interactive-cli", resume: false },
  claude: {
    id: "claude",
    name: "Claude Code",
    type: "interactive-cli",
    resume: true,
  },
  codex: { id: "codex", name: "Codex", type: "interactive-cli", resume: true },
  opencode: {
    id: "opencode",
    name: "OpenCode",
    type: "interactive-cli",
    resume: true,
  },
  gemini: {
    id: "gemini",
    name: "Gemini CLI",
    type: "interactive-cli",
    resume: false,
  },
};
function launch(provider, resumeId, model, effort, newSessionId) {
  const adapter = adapters[provider];
  if (!adapter) throw Error("Invalid provider");
  if (
    resumeId != null &&
    (typeof resumeId !== "string" ||
      (resumeId && !/^[a-zA-Z0-9_-]{1,128}$/.test(resumeId)))
  )
    throw Error("Invalid native session ID");
  if (resumeId != null && !adapter.resume)
    throw Error("Native resume is not supported for this provider");
  if (
    model != null &&
    (typeof model !== "string" || !/^[a-zA-Z0-9._:/#-]{1,160}$/.test(model))
  )
    throw Error("Invalid model ID");
  if (effort != null && (!['codex', 'claude'].includes(provider) || !['low', 'medium', 'high', 'xhigh', 'max'].includes(effort))) throw Error('Invalid reasoning level for this provider');
  if (newSessionId && (provider !== "claude" || resumeId != null ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(newSessionId))) {
    throw Error("Invalid new session ID");
  }
  let command = provider;
  if (newSessionId) command += " --session-id " + newSessionId;
  if (model && ["codex", "claude", "opencode"].includes(provider))
    command += " --model " + model;
  if (provider === 'codex' && effort) command += ' --config model_reasoning_effort=' + effort;
  if (resumeId != null) {
    if (provider === "codex") command += " resume" + (resumeId ? " " + resumeId : "");
    else if (provider === "claude") command += " --resume" + (resumeId ? " " + resumeId : "");
    else if (provider === "opencode") command += resumeId ? " --session " + resumeId : " --continue";
  }
  const isWin = process.platform === "win32",
    file = isWin ? "powershell.exe" : process.env.SHELL || "/bin/zsh",
    args = isWin ? ["-NoLogo", "-NoProfile", "-NoExit"] : ["-l"];
  if (provider !== "shell")
    args.push(...(isWin ? ["-Command", command] : ["-c", "exec " + command]));
  return { file, args, env: provider === 'claude' && effort ? { CLAUDE_CODE_EFFORT_LEVEL: effort } : {} };
}
async function detect(id) {
  await require("./shell-path.cjs").ready();
  return Promise.all(
    Object.values(adapters)
      .filter((adapter) => !id || adapter.id === id)
      .map(async (adapter) => {
        const capabilities = {
          ...adapter,
          approvals: "terminal",
          usage: false,
          quota: false,
          structuredEvents: false,
        };
        if (adapter.id === "shell")
          return {
            ...capabilities,
            installed: true,
            version:
              process.platform === "win32"
                ? "Windows PowerShell"
                : process.env.SHELL || "/bin/zsh",
          };
        try {
          const isWin = process.platform === "win32";
          const result = await run(
            isWin ? "powershell.exe" : adapter.id,
            isWin
              ? ["-NoLogo", "-NoProfile", "-Command", adapter.id + " --version"]
              : ["--version"],
            { windowsHide: true, timeout: 10000, maxBuffer: 20000 },
          );
          return {
            ...capabilities,
            installed: true,
            version: result.stdout.trim().slice(0, 300),
          };
        } catch {
          return { ...capabilities, installed: false, version: null };
        }
      }),
  );
}
module.exports = { launch, detect, adapters };
