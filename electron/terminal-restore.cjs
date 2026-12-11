// Terminals survive closing and updating ArkeLab. While the supervisor keeps them alive they are simply
// reattached; when it does not (full quit, crash, reboot) the snapshot written here reopens each terminal in
// its folder, resumes the Claude Code / Codex session that ran in it (also one started by hand inside a shell)
// and shows the earlier output above a separator. No prompt is ever sent to a resumed CLI.
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

const historyBytes = 200000;
const resumable = new Set(["claude", "codex"]);
const cliPattern = /^(claude|codex|gemini|opencode)(?:[-.][\w.-]*)?$/i;

// Command lines are split the way shells quote them, so "C:\Program Files\nodejs\node.exe" stays one token.
function tokens(commandLine) {
  return [...String(commandLine || "").matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}
// File name without folder or Windows executable extension, for either path style.
const baseName = (token) => String(token || "").split(/[\\/]/).pop().replace(/\.(exe|cmd|bat|ps1|js|mjs|cjs)$/i, "");
const absolute = (token) => /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(String(token || ""));
// Helper modes of the CLIs (IDE bridges, app servers, MCP servers) are not interactive sessions.
const helperMode = /\s(app-server|mcp-server|mcp\s+serve|--chrome-native-host|daemon)\b/;
// The AI CLI a process runs, if any: by its program, or by the package path a runtime such as node runs.
function cliOf(proc) {
  const parts = tokens(proc.args);
  const runtime = /^(node|bun|deno)$/i.test(baseName(parts[0]));
  const program = runtime ? baseName(parts[1]) : baseName(parts[0]);
  const script = runtime ? parts[1] || "" : "";
  const byPackage = /[\\/]claude-code[\\/]/.test(script) ? "claude" : /[\\/]@openai[\\/]codex[\\/]/.test(script) ? "codex" : /[\\/]gemini-cli[\\/]/.test(script) ? "gemini" : null;
  const tool = String(program || "").match(cliPattern)?.[1]?.toLowerCase() || byPackage;
  if (!tool || helperMode.test(" " + parts.slice(1).join(" "))) return null;
  // Companion binaries of the desktop apps (codex-code-mode-host, …-server, …-daemon) are not sessions either.
  if (/-(host|server|daemon|helper|mcp)\b/i.test(program || "") || /app-server-daemon/i.test(parts[0] || "")) return null;
  // Started by path (or a runtime running the CLI's own bin file): that exact file is resumed.
  const bin = runtime ? (absolute(script) && cliPattern.test(baseName(script)) ? script : null) : absolute(parts[0]) ? parts[0] : null;
  return { tool, bin };
}
// Same folder regardless of trailing separators, and of case and slash style on Windows.
function sameDir(a, b, platform = process.platform) {
  if (!a || !b) return false;
  const norm = (p) => {
    const text = String(p).replace(/[\\/]+$/, "");
    return platform === "win32" ? text.replace(/\//g, "\\").toLowerCase() : text;
  };
  return norm(a) === norm(b);
}

// "[[dd-]hh:]mm:ss" as printed by ps etime.
function elapsedSeconds(text) {
  const [days, clock] = text.includes("-") ? text.split("-") : ["0", text];
  const parts = clock.split(":").map(Number).reverse();
  return Number(days) * 86400 + (parts[0] || 0) + (parts[1] || 0) * 60 + (parts[2] || 0) * 3600;
}
// The process table is shared for a few seconds: on Windows each read starts PowerShell, and the snapshot and the
// activity panel ask for it on their own timers.
let processCache = { at: 0, platform: null, value: null };
async function listProcesses(platform = process.platform) {
  if (processCache.value && processCache.platform === platform && Date.now() - processCache.at < 5000) return processCache.value;
  const value = readProcesses(platform);
  processCache = { at: Date.now(), platform, value };
  value.catch(() => (processCache = { at: 0, platform: null, value: null }));
  return value;
}
async function readProcesses(platform) {
  if (platform === "win32") {
    const script = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CreationDate,CommandLine | ConvertTo-Json -Compress";
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-Command", script], { timeout: 15000, windowsHide: true, maxBuffer: 32e6 });
    return [].concat(JSON.parse(stdout || "[]")).map((p) => ({
      pid: p.ProcessId,
      ppid: p.ParentProcessId,
      startedAt: Date.parse(String(p.CreationDate || "").replace(/^\/Date\((\d+)\)\/$/, (m, ms) => new Date(Number(ms)).toISOString())) || null,
      args: p.CommandLine || "",
    }));
  }
  const { stdout } = await run("ps", ["-axo", "pid=,ppid=,etime=,args="], { timeout: 8000, maxBuffer: 32e6 });
  const now = Date.now();
  return stdout
    .split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/))
    .filter(Boolean)
    .map(([, pid, ppid, etime, args]) => ({ pid: Number(pid), ppid: Number(ppid), startedAt: now - elapsedSeconds(etime) * 1000, args }));
}
// The AI CLI nearest to the terminal's own process, whether the terminal launched it or a shell inside it did.
function findCli(processes, rootPid) {
  const children = new Map();
  for (const p of processes) (children.get(p.ppid) || children.set(p.ppid, []).get(p.ppid)).push(p);
  const queue = [...(children.get(rootPid) || [])];
  const root = processes.find((p) => p.pid === rootPid);
  if (root) queue.unshift(root);
  while (queue.length) {
    const p = queue.shift();
    const found = cliOf(p);
    if (found) return { ...p, ...found };
    queue.push(...(children.get(p.pid) || []));
  }
  return null;
}
function explicitId(tool, args) {
  const m = tool === "codex" ? args.match(/\bresume\s+([A-Za-z0-9_-]{8,128})\b/) : args.match(/(?:--resume|-r|--session-id|--session)\s+([A-Za-z0-9_-]{8,128})\b/);
  return m ? m[1] : null;
}
async function processCwd(pid, platform = process.platform) {
  try {
    if (platform === "linux") return fs.readlinkSync(`/proc/${pid}/cwd`);
    if (platform === "darwin") {
      const { stdout } = await run("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], { timeout: 4000 });
      return stdout.split("\n").find((line) => line.startsWith("n"))?.slice(1) || null;
    }
  } catch {}
  return null;
}
// Picks the session a CLI process is writing: same tool and folder, active after the process started,
// started closest to it; sessions already claimed by another terminal are skipped.
function matchSession({ tool, cwd, startedAt }, recent, taken) {
  const candidates = (recent || []).filter(
    (s) => s.tool === tool && sameDir(s.cwd, cwd) && !taken.has(s.id) && Date.parse(s.last) >= (startedAt || 0) - 5000,
  );
  candidates.sort((a, b) => Math.abs(Date.parse(a.started || a.last) - startedAt) - Math.abs(Date.parse(b.started || b.last) - startedAt));
  return candidates[0]?.id || null;
}

// Earlier output is replayed into the scrollback, so screen switches, clears and mouse modes are dropped.
function sanitizeHistory(text) {
  return String(text || "")
    .replace(/\x1b\[\?(?:1049|1047|47|1000|1002|1003|1005|1006|1015|2004|25)[hl]/g, "")
    .replace(/\x1b\[[23]J/g, "")
    .replace(/\x1bc/g, "");
}
function separator(when) {
  const at = new Date(when).toLocaleString("en-US");
  return "\u001b[0m\r\n\r\n\u001b[2m── ArkeLab reopened · previous output above (" + at + ") ──\x1b[0m\r\n\r\n";
}

const quote = (text, win) => (win ? "& '" + text.replace(/'/g, "''") + "'" : "'" + text.replace(/'/g, "'\\''") + "'");
function resumeCommand(cli, platform = process.platform) {
  if (!cli || !resumable.has(cli.tool)) return null;
  if (cli.sessionId && !/^[A-Za-z0-9_-]{1,128}$/.test(cli.sessionId)) return null;
  const program = cli.bin ? quote(cli.bin, platform === "win32") : cli.tool;
  if (cli.tool === "codex") return program + (cli.sessionId ? " resume " + cli.sessionId : " resume --last");
  return program + (cli.sessionId ? " --resume " + cli.sessionId : " --continue");
}
// How a saved terminal comes back: CLI terminals resume their CLI, shells come back as shells and resume
// the CLI that was open inside them, returning to the shell when it exits.
function restoreLaunch(entry, platform = process.platform, shell = process.env.SHELL || "/bin/zsh") {
  const command = resumeCommand(entry.cli, platform);
  const win = platform === "win32";
  const file = win ? "powershell.exe" : shell;
  const base = win ? ["-NoLogo", "-NoProfile", "-NoExit"] : ["-l"];
  if (entry.provider !== "shell") {
    // CLIs without native resume (Gemini) start fresh in the same folder.
    if (!/^[a-z-]+$/.test(entry.provider)) throw Error("Invalid provider");
    const cmd = resumable.has(entry.provider) ? command || (entry.provider === "codex" ? "codex resume --last" : "claude --continue") : entry.provider;
    return { provider: entry.provider, file, args: [...base, ...(win ? ["-Command", cmd] : ["-c", "exec " + cmd])], command: cmd };
  }
  if (command) {
    const shellName = path.basename(shell);
    return { provider: "shell", file, args: [...base, ...(win ? ["-Command", command] : ["-c", command + "; exec " + shellName + " -l"])], command };
  }
  return { provider: "shell", file, args: base, command: null };
}

class TerminalSnapshots {
  constructor(root, { recentSessions } = {}) {
    this.root = root;
    this.file = path.join(root, "terminal-restore.json");
    this.historyDir = path.join(root, "terminal-history");
    this.recentSessions = recentSessions || (async () => []);
    this.capturing = null;
  }
  read() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return Array.isArray(saved.entries) ? saved.entries : [];
    } catch {
      return [];
    }
  }
  write(entries) {
    fs.mkdirSync(this.root, { recursive: true });
    fs.writeFileSync(this.file + ".tmp", JSON.stringify({ schema: 1, savedAt: new Date().toISOString(), entries }));
    fs.renameSync(this.file + ".tmp", this.file);
  }
  historyFile(id) {
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) throw Error("Invalid terminal ID");
    return path.join(this.historyDir, id + ".log");
  }
  // Records every live terminal: folder, provider, the CLI inside and its session, and recent output.
  async capture(terminals, { platform = process.platform } = {}) {
    if (this.capturing) return this.capturing;
    this.capturing = (async () => {
      const live = [...terminals.values()].filter((t) => t.session?.status === "running");
      let processes = [];
      try {
        processes = await listProcesses(platform);
      } catch {}
      let recent = [];
      try {
        recent = await this.recentSessions();
      } catch {}
      const previous = new Map(this.read().map((e) => [e.id, e]));
      const taken = new Set();
      const entries = [];
      fs.mkdirSync(this.historyDir, { recursive: true });
      for (const t of live) {
        const s = t.session;
        const proc = findCli(processes, s.pid);
        let cli = null;
        if (proc) {
          const cwd = (await processCwd(proc.pid, platform)) || s.sourcePath;
          const prior = previous.get(s.id)?.cli;
          const priorMatches = prior?.tool === proc.tool && sameDir(prior.cwd, cwd) &&
            (!prior.pid || prior.pid === proc.pid);
          const id = explicitId(proc.tool, proc.args) || (priorMatches && !taken.has(prior.sessionId) ? prior.sessionId : null)
            || matchSession({ tool: proc.tool, cwd, startedAt: proc.startedAt }, recent, taken);
          if (id) taken.add(id);
          cli = { tool: proc.tool, sessionId: id, cwd, pid: proc.pid, startedAt: proc.startedAt, bin: proc.bin && fs.existsSync(proc.bin) ? proc.bin : null };
        } else if (previous.get(s.id)?.cli && s.provider !== "shell") cli = previous.get(s.id).cli;
        try {
          fs.writeFileSync(this.historyFile(s.id), String(t.buffer || "").slice(-historyBytes));
        } catch {}
        entries.push({
          id: s.id,
          profileId: s.profileId || null,
          projectId: s.projectId,
          sourcePath: s.sourcePath,
          provider: s.provider,
          name: s.name || null,
          taskId: s.taskId || null,
          startedAt: s.startedAt,
          cli,
          savedAt: new Date().toISOString(),
        });
      }
      const captured = new Set(entries.map((entry) => entry.id));
      const saved = this.read().filter((entry) => !captured.has(entry.id));
      this.write([...saved, ...entries]);
      // Output of terminals that are gone and not waiting to be restored is cleaned up.
      try {
        const keep = new Set([...saved, ...entries].map((e) => e.id + ".log"));
        for (const name of fs.readdirSync(this.historyDir)) if (!keep.has(name)) fs.rmSync(path.join(this.historyDir, name), { force: true });
      } catch {}
      return entries;
    })();
    try {
      return await this.capturing;
    } finally {
      this.capturing = null;
    }
  }
  // Entries stay available until the terminal is successfully reopened or explicitly closed.
  pending(profileId, aliveIds) {
    const entries = this.read();
    const due = entries.filter((e) => (e.profileId || null) === (profileId || null) && !aliveIds.has(e.id));
    return due.map((e) => {
      let history = "";
      try {
        history = fs.readFileSync(this.historyFile(e.id), "utf8");
      } catch {}
      return { ...e, history: history ? sanitizeHistory(history) + separator(e.savedAt) : "" };
    });
  }
  // A terminal the user closed on purpose is not reopened.
  forget(id) {
    const entries = this.read();
    if (entries.some((e) => e.id === id)) this.write(entries.filter((e) => e.id !== id));
    this.dropHistory(id);
  }
  dropHistory(id) {
    try {
      fs.rmSync(this.historyFile(id), { force: true });
    } catch {}
  }
}

module.exports = { TerminalSnapshots, cliOf, sameDir, tokens, findCli, explicitId, matchSession, sanitizeHistory, restoreLaunch, resumeCommand, elapsedSeconds, listProcesses };
