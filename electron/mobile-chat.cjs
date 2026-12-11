// Conversations of a project's agents as the phone shows them: what the person wrote, what the agent answered,
// and one short line per step (a command run, a file edited). Read from the agent CLIs' own session logs
// (Claude: ~/.claude/projects, Codex: ~/.codex/sessions), so nothing extra is recorded. Tool output is never sent.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const MAX_MESSAGES = 150;
const MAX_TEXT = 6000;
const TAIL_BYTES = 3 * 1024 * 1024;

const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
const clip = (value, limit = MAX_TEXT) => (value.length > limit ? value.slice(0, limit) + "…" : value);
const line1 = (value, limit = 110) => clip(String(value || "").trim().split("\n")[0], limit);
const base = (file) => (file ? path.basename(String(file)) : "");

function files(dir, filter) {
  try {
    return fs.readdirSync(dir).filter(filter).map((name) => {
      const file = path.join(dir, name);
      try { return { file, mtime: fs.statSync(file).mtimeMs }; } catch { return null; }
    }).filter(Boolean);
  } catch {
    return [];
  }
}

// Claude keeps a folder per working directory, named after the path with every other character a dash.
const claudeFolder = (cwd) => path.join(claudeHome(), "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));

// Codex files are by date; the working directory and session id are in the first line. Read once per file.
const codexMeta = new Map();
function firstLine(file) {
  if (codexMeta.has(file)) return codexMeta.get(file);
  let meta = {};
  try {
    const fd = fs.openSync(file, "r");
    try {
      let text = "";
      const chunk = Buffer.alloc(65536);
      for (let read; text.length < 4 * 1024 * 1024 && !text.includes("\n") && (read = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0; ) text += chunk.toString("utf8", 0, read);
      const payload = JSON.parse(text.split("\n")[0])?.payload;
      meta = { cwd: payload?.cwd || null, id: payload?.id || null };
    } finally {
      fs.closeSync(fd);
    }
  } catch {}
  if (meta.cwd && meta.id) {
    codexMeta.set(file, meta);
    if (codexMeta.size > 4096) codexMeta.delete(codexMeta.keys().next().value);
  }
  return meta;
}
function codexIndex(days = 21) {
  const found = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.now() - i * 86400000);
    const dir = path.join(codexHome(), "sessions", String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0"));
    for (const entry of files(dir, (name) => name.startsWith("rollout-") && name.endsWith(".jsonl"))) {
      const { cwd, id } = firstLine(entry.file);
      if (cwd) found.push({ ...entry, tool: "codex", id, cwd });
    }
  }
  return found;
}

// Session logs of these folders, newest first; tool limits it to one CLI, since drops older ones.
function transcripts(cwds, { tool = null, since = 0, codex = null } = {}) {
  const found = [];
  if (tool !== "codex") for (const cwd of cwds) found.push(...files(claudeFolder(cwd), (name) => name.endsWith(".jsonl")).map((entry) => ({ ...entry, tool: "claude", id: path.basename(entry.file, ".jsonl") })));
  if (tool !== "claude") {
    for (const row of codex || codexIndex()) {
      if (!cwds.includes(row.cwd)) continue;
      const { file, mtime, tool, id } = row;
      found.push({ file, mtime, tool, id });
    }
  }
  return found.filter((entry) => entry.mtime >= since).sort((a, b) => b.mtime - a.mtime);
}

function claudeStep(name, input = {}) {
  switch (name) {
    case "Bash": return input.description ? line1(input.description) : "Command: " + line1(input.command);
    case "Read": return "Read: " + base(input.file_path);
    case "Edit": case "MultiEdit": case "Write": case "NotebookEdit": return "Edited: " + base(input.file_path || input.notebook_path);
    case "Grep": case "Glob": return "Searched: " + line1(input.pattern, 60);
    case "WebSearch": return "Searched the web: " + line1(input.query, 80);
    case "WebFetch": try { return "Read the page: " + new URL(input.url).host; } catch { return "Read a page"; }
    case "Agent": case "Task": return "Alt agent: " + line1(input.description || input.prompt, 80);
    case "TodoWrite": case "TaskCreate": case "TaskUpdate": return "Updated the plan";
    case "ToolSearch": case "TaskOutput": return null;
    default: return name;
  }
}

// Text the CLI writes as a user turn but the person did not type: slash commands, hook output, notices.
const generated = (text) => !text.trim() || /^\s*<[a-z-]+[\s>]/i.test(text) || text.startsWith("Caveat:");

function parseClaude(lines, out) {
  const seen = new Set();
  for (const event of lines) {
    if (event.type === "ai-title" && event.aiTitle) out.title = line1(event.aiTitle, 80);
    if ((event.type !== "user" && event.type !== "assistant") || event.isSidechain || event.isMeta) continue;
    if (event.uuid && seen.has(event.uuid)) continue;
    seen.add(event.uuid);
    const content = event.message?.content, at = event.timestamp || null;
    if (event.type === "user") {
      const text = typeof content === "string" ? content : Array.isArray(content) ? content.filter((part) => part.type === "text").map((part) => part.text).join("\n") : "";
      const images = Array.isArray(content) ? content.filter((part) => part.type === "image").length : 0;
      if (!generated(text) || images) out.messages.push({ role: "user", text: clip(generated(text) ? "" : text.trim()) + (images ? (text.trim() ? "\n" : "") + `[${images} image]` : ""), at });
      continue;
    }
    for (const part of Array.isArray(content) ? content : []) {
      if (part.type === "text" && part.text.trim()) out.messages.push({ role: "agent", text: clip(part.text.trim()), at });
      else if (part.type === "tool_use") {
        const step = claudeStep(part.name, part.input);
        if (step) out.messages.push({ role: "step", text: step, at });
      }
    }
  }
}

function codexCommand(item) {
  const parsed = item.parsed_cmd?.[0];
  if (parsed?.type === "read" && parsed.name) return "Read: " + base(parsed.name);
  if ((parsed?.type === "search" || parsed?.type === "list_files") && parsed.cmd) return "Searched: " + line1(parsed.cmd, 80);
  const command = Array.isArray(item.command) ? item.command.at(-1) : item.command;
  return "Command: " + line1(parsed?.cmd || command);
}

function parseCodex(lines, out) {
  const items = lines.filter((event) => event.payload?.type === "item_completed");
  for (const event of lines) if (event.type === "turn_context" && event.payload?.model) out.model = event.payload.model;
  const text = (content) => (Array.isArray(content) ? content.map((part) => part.text || "").join("\n") : String(content || "")).trim();
  // Newer Codex logs each finished item; older logs only have the model's response items.
  if (items.length) {
    for (const { payload: { item }, timestamp: at = null } of items) {
      if (item.type === "UserMessage" && !generated(text(item.content))) out.messages.push({ role: "user", text: clip(text(item.content)), at });
      else if (item.type === "AgentMessage" && text(item.content)) out.messages.push({ role: "agent", text: clip(text(item.content)), at });
      else if (item.type === "CommandExecution") out.messages.push({ role: "step", text: codexCommand(item), at });
      else if (item.type === "FileChange") out.messages.push({ role: "step", text: "Edited: " + Object.keys(item.changes || {}).map(base).join(", "), at });
    }
    return;
  }
  for (const { payload, timestamp: at = null } of lines) {
    if (payload?.type === "message" && payload.role === "user" && !generated(text(payload.content))) out.messages.push({ role: "user", text: clip(text(payload.content)), at });
    else if (payload?.type === "message" && payload.role === "assistant" && text(payload.content)) out.messages.push({ role: "agent", text: clip(text(payload.content)), at });
    else if (payload?.type === "function_call" || payload?.type === "custom_tool_call")
      out.messages.push({ role: "step", text: payload.name === "apply_patch" ? "Edited a file" : "Command: " + line1(payload.input || payload.arguments), at });
  }
}

// Parsed once per file version; a growing log is re-read from its last 3 MB.
const parsed = new Map();
function readTranscript({ file, tool, id }) {
  let stat;
  try { stat = fs.statSync(file); } catch { return null; }
  const cached = parsed.get(file);
  if (cached && cached.size === stat.size && cached.mtime === stat.mtimeMs) return cached.result;
  let text = "";
  const fd = fs.openSync(file, "r");
  try {
    const start = Math.max(0, stat.size - TAIL_BYTES), buffer = Buffer.alloc(stat.size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    text = buffer.toString("utf8");
    if (start) text = text.slice(text.indexOf("\n") + 1);
  } finally {
    fs.closeSync(fd);
  }
  const lines = [];
  for (const row of text.split("\n")) {
    if (!row) continue;
    try { lines.push(JSON.parse(row)); } catch {}
  }
  // The phone names a conversation by CLI and session id, never by path; the id also resumes it.
  const out = { tool, conversation: id ? tool + ":" + id : null, resumeId: id || null, title: null, model: null, messages: [] };
  (tool === "claude" ? parseClaude : parseCodex)(lines, out);
  // Codex logs have no title; the first thing the person asked names the conversation.
  out.title ||= out.messages.find((message) => message.role === "user")?.text.split("\n")[0].slice(0, 80) || null;
  out.messages = out.messages.slice(-MAX_MESSAGES);
  out.updatedAt = new Date(stat.mtimeMs).toISOString();
  parsed.set(file, { size: stat.size, mtime: stat.mtimeMs, result: out });
  if (parsed.size > 60) parsed.delete(parsed.keys().next().value);
  return out;
}

// A numbered menu the CLI is waiting on (folder trust, permission, choice), read from the bottom of its screen.
// A real menu has a cursor (❯ or ›) on one option; a numbered list in an agent's reply does not.
function screenMenu(lines) {
  const tail = lines.map((line) => line.replace(/[│┃|╭╮╰╯─━]/g, " ").trimEnd()).slice(-30), options = [];
  let first = -1, lastAt = -1, cursor = false;
  tail.forEach((line, index) => {
    const match = line.match(/^\s*([❯›>▶])?\s*([1-9])[.)]\s+(.+?)\s*$/);
    if (!match) return;
    if (match[2] === "1") { options.length = 0; first = index; cursor = false; }
    if (Number(match[2]) !== options.length + 1) return;
    options.push({ key: match[2], label: line1(match[3], 90) });
    cursor ||= !!match[1];
    lastAt = index;
  });
  if (options.length < 2 || !cursor || tail.slice(lastAt + 1).filter((line) => line.trim()).length > 4) return null;
  const above = tail.slice(Math.max(0, first - 12), first).map((line) => line.trim()).filter(Boolean);
  const asked = above.findLast((line) => line.includes("?"));
  return { question: asked ? line1(asked.slice(0, asked.lastIndexOf("?") + 1), 200) : "The agent is waiting for a choice", options };
}

module.exports = { transcripts, codexIndex, readTranscript, screenMenu, claudeFolder };
