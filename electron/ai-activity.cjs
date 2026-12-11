// Token activity of AI CLIs from their own local session logs, indexed incrementally.
// Each log file is read once from where the previous scan stopped; per day, tool, model and project
// totals are kept in the data folder, so the index survives app updates and stays fast.
// Message text is never read into the index: only token counts, model names, timestamps and folders.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

const home = () => os.homedir();
const keepDays = 120;
const dayKey = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};
const hourKey = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : dayKey(d) + "T" + String(d.getHours()).padStart(2, "0");
};

function listJsonl(root, depth = 4, found = []) {
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory() && depth > 0) listJsonl(full, depth - 1, found);
    else if (entry.name.endsWith(".jsonl")) found.push(full);
  }
  return found;
}
function sources() {
  const codexHome = process.env.CODEX_HOME || path.join(home(), ".codex");
  const claudeHome = process.env.CLAUDE_CONFIG_DIR || path.join(home(), ".claude");
  const cutoff = Date.now() - keepDays * 86400000;
  const pick = (tool, files) =>
    files
      .map((file) => {
        try {
          const stat = fs.statSync(file);
          return stat.mtimeMs >= cutoff ? { tool, file, size: stat.size, mtime: stat.mtimeMs } : null;
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  return [...pick("claude", listJsonl(path.join(claudeHome, "projects"), 2)), ...pick("codex", listJsonl(path.join(codexHome, "sessions"), 4))];
}

// Rebuild once so indexes created with text-derived offsets do not skip bytes on Windows.
const schema = 6;
function emptyIndex() {
  return { schema, files: {}, buckets: {}, hours: {}, sessions: {}, tasks: {} };
}
function noteSession(state, at, usage, model) {
  state.last = at && (!state.last || at > state.last) ? at : state.last;
  state.turns = (state.turns || 0) + 1;
  state.tokens = (state.tokens || 0) + usage.input + usage.cached + usage.write + usage.output;
  const split = state.usage ||= { input: 0, cached: 0, write: 0, output: 0 };
  for (const field of Object.keys(split)) split[field] += usage[field];
  if (model) state.model = model;
}
// The task being worked on is the last one an agent claimed in that project before the turn happened.
function taskAt(activations, at, project) {
  const time = Date.parse(at);
  let found = null;
  for (const item of activations || []) {
    if (item.project !== project || !(Date.parse(item.at) <= time)) continue;
    if (!found || Date.parse(item.at) >= Date.parse(found.at)) found = item;
  }
  return found?.key || null;
}
function add(index, at, tool, model, cwd, usage, activations) {
  const project = projectName(cwd);
  const day = dayKey(at);
  if (!day) return;
  const task = taskAt(activations, at, project);
  if (task) {
    const t = ((index.tasks ||= {})[[day, tool, task].join("|")] ||= { tokens: 0, turns: 0 });
    t.tokens += usage.input + usage.cached + usage.write + usage.output;
    t.turns += 1;
  }
  const key = [day, tool, model || "unknown", project, cwd || ""].join("|");
  const bucket = (index.buckets[key] ||= { input: 0, cached: 0, write: 0, output: 0, turns: 0 });
  bucket.input += usage.input;
  bucket.cached += usage.cached;
  bucket.write += usage.write;
  bucket.output += usage.output;
  bucket.turns += 1;
  const hour = hourKey(at);
  const hourBucket = (index.hours[hour + "|" + tool] ||= { tokens: 0, turns: 0 });
  hourBucket.tokens += usage.input + usage.cached + usage.write + usage.output;
  hourBucket.turns += 1;
}
const projectName = (cwd) => (cwd ? path.basename(cwd) : "");

// Keep offsets in bytes, including CRLF, and leave an unfinished line for the next scan.
async function* completeLines(stream) {
  let tail = Buffer.alloc(0);
  for await (const chunk of stream) {
    const data = tail.length ? Buffer.concat([tail, chunk]) : chunk;
    let start = 0;
    for (let end = data.indexOf(10); end !== -1; end = data.indexOf(10, start)) {
      yield { line: data.toString("utf8", start, end), bytes: end - start + 1 };
      start = end + 1;
    }
    tail = data.subarray(start);
  }
}

// Reads one file from its saved offset; only complete lines are consumed.
async function scanFile(index, { tool, file, size }, activations = []) {
  const state = (index.files[file] ||= { tool, offset: 0 });
  if (size < state.offset) Object.assign(state, { offset: 0, prevTotal: null, seen: undefined });
  if (size === state.offset) return false;
  const stream = fs.createReadStream(file, { start: state.offset, end: size - 1 });
  const originalOffset = state.offset;
  let consumed = originalOffset;
  const seen = new Set(state.seen || []);
  for await (const { line, bytes } of completeLines(stream)) {
    consumed += bytes;
    if (!line || (tool === "claude" && !line.includes('"usage"')) || (tool === "codex" && !/"token_count"|"turn_context"|"session_meta"/.test(line))) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (tool === "claude") {
      const message = event.message;
      const usage = message?.usage;
      if (event.type !== "assistant" || !usage) continue;
      // Streaming writes the same reply several times; message id plus request id counts it once.
      const id = (message.id || "") + ":" + (event.requestId || "");
      if (id !== ":" && seen.has(id)) continue;
      if (id !== ":") seen.add(id);
      if (!state.started) {
        state.started = event.timestamp;
        const day = dayKey(event.timestamp);
        if (day) index.sessions[day + "|claude"] = (index.sessions[day + "|claude"] || 0) + 1;
      }
      if (message.model === "<synthetic>") continue;
      const counted = {
        input: usage.input_tokens || 0,
        cached: usage.cache_read_input_tokens || 0,
        write: usage.cache_creation_input_tokens || 0,
        output: usage.output_tokens || 0,
      };
      state.id ||= event.sessionId || path.basename(file, ".jsonl");
      if (event.cwd) state.cwd = event.cwd;
      noteSession(state, event.timestamp, counted, message.model);
      add(index, event.timestamp, "claude", message.model, event.cwd, counted, activations);
    } else {
      const payload = event.payload || {};
      if (event.type === "session_meta" || event.type === "turn_context") {
        if (payload.cwd) state.cwd = payload.cwd;
        if (payload.model) state.model = payload.model;
        if (event.type === "session_meta" && payload.id) state.id = payload.id;
        if (event.type === "session_meta" && !state.started) {
          state.started = event.timestamp || payload.timestamp;
          const day = dayKey(state.started);
          if (day) index.sessions[day + "|codex"] = (index.sessions[day + "|codex"] || 0) + 1;
        }
        continue;
      }
      const total = payload.type === "token_count" ? payload.info?.total_token_usage : null;
      if (!total) continue;
      // Running totals are repeated across events; the difference to the previous total is this turn.
      const prev = state.prevTotal || { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0 };
      const delta = {
        input: (total.input_tokens || 0) - (prev.input_tokens || 0),
        cached: (total.cached_input_tokens || 0) - (prev.cached_input_tokens || 0),
        write: (total.cache_write_input_tokens || 0) - (prev.cache_write_input_tokens || 0),
        output: (total.output_tokens || 0) - (prev.output_tokens || 0),
      };
      state.prevTotal = { input_tokens: total.input_tokens, cached_input_tokens: total.cached_input_tokens, cache_write_input_tokens: total.cache_write_input_tokens, output_tokens: total.output_tokens };
      if (delta.input < 0 || delta.output < 0 || delta.input + delta.output === 0) continue;
      // Codex counts cached tokens inside input; the index keeps them apart like Claude does.
      const counted = {
        input: Math.max(0, delta.input - Math.max(0, delta.cached) - Math.max(0, delta.write)),
        cached: Math.max(0, delta.cached),
        write: Math.max(0, delta.write),
        output: delta.output,
      };
      noteSession(state, event.timestamp, counted, null);
      add(index, event.timestamp, "codex", state.model, state.cwd, counted, activations);
    }
  }
  state.offset = consumed;
  state.seen = tool === "claude" ? [...seen].slice(-4000) : undefined;
  return consumed > originalOffset;
}

function prune(index) {
  const cutoff = dayKey(Date.now() - keepDays * 86400000);
  for (const key of Object.keys(index.buckets)) if (key.slice(0, 10) < cutoff) delete index.buckets[key];
  for (const key of Object.keys(index.sessions)) if (key.slice(0, 10) < cutoff) delete index.sessions[key];
  for (const key of Object.keys(index.tasks || {})) if (key.slice(0, 10) < cutoff) delete index.tasks[key];
  const hourCutoff = hourKey(Date.now() - 3 * 86400000);
  for (const key of Object.keys(index.hours)) if (key.slice(0, 13) < hourCutoff) delete index.hours[key];
  for (const [file, state] of Object.entries(index.files)) if (!fs.existsSync(file)) delete index.files[file];
}

const scans = new Map();
let progress = { done: 0, total: 0 };
async function refreshIndex(indexFile, activations) {
  if (scans.has(indexFile)) return scans.get(indexFile);
  const scanning = (async () => {
    let index = emptyIndex();
    try {
      const saved = JSON.parse(fs.readFileSync(indexFile, "utf8"));
      // An index from an older schema lacks session details; it is rebuilt once from the logs.
      if (saved.schema === schema) index = { ...emptyIndex(), ...saved };
    } catch {}
    const list = sources();
    const pending = list.filter((s) => (index.files[s.file]?.offset || 0) !== s.size);
    progress = { done: 0, total: pending.length };
    let changed = false;
    for (const source of pending) {
      try {
        changed = (await scanFile(index, source, activations)) || changed;
      } catch {}
      progress.done++;
      // Long first scans save as they go, so an interrupted scan resumes instead of restarting.
      if (changed && progress.done % 10 === 0) save(indexFile, index);
    }
    prune(index);
    if (changed || pending.length) save(indexFile, index);
    return index;
  })();
  scans.set(indexFile, scanning);
  try {
    return await scanning;
  } finally {
    scans.delete(indexFile);
  }
}
function save(file, index) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(index));
    fs.renameSync(file + ".tmp", file);
  } catch {}
}

// AI CLI processes running right now, with how long each has been up. One process tree counts once:
// a CLI started by another CLI (or by its npm shim) is part of the same session.
async function runningSessions() {
  const { listProcesses, cliOf } = require("./terminal-restore.cjs");
  let processes = [];
  try {
    processes = await listProcesses();
  } catch {
    return [];
  }
  const byPid = new Map(processes.map((p) => [p.pid, p]));
  const now = Date.now();
  const out = [];
  for (const p of processes) {
    const found = cliOf(p);
    if (!found) continue;
    let parent = byPid.get(p.ppid), nested = false;
    for (let depth = 0; parent && depth < 6; depth++, parent = byPid.get(parent.ppid))
      if (cliOf(parent)) {
        nested = true;
        break;
      }
    if (!nested) out.push({ tool: found.tool, seconds: p.startedAt ? Math.max(0, Math.round((now - p.startedAt) / 1000)) : null });
  }
  return out;
}

// Recent sessions with what is needed to resume them in their own folder.
function recentSessions(index) {
  return Object.values(index.files)
    .filter((s) => s.id && s.last && s.turns)
    .sort((a, b) => b.last.localeCompare(a.last))
    .slice(0, 80)
    .map((s) => ({ tool: s.tool, id: s.id, cwd: s.cwd || null, project: projectName(s.cwd), model: s.model || null, started: s.started || null, last: s.last, turns: s.turns, tokens: s.tokens || 0 }));
}

async function sessionUsage({ index, activations, tool, id, cwd }) {
  if (!id || !cwd) return null;
  const files = (await refreshIndex(index, activations)).files;
  const { sameDir } = require("./terminal-restore.cjs");
  const rows = Object.values(files).filter(row => row.tool === tool && row.id === id &&
    row.usage && sameDir(row.cwd, cwd));
  if (rows.length !== 1) return null;
  const row = rows[0];
  return { ...row.usage, total: row.tokens, turns: row.turns };
}

async function aiActivity({ index: indexFile, activations = [] }) {
  const index = await refreshIndex(indexFile, activations);
  return {
    index: { buckets: index.buckets, hours: index.hours, sessions: index.sessions, tasks: index.tasks || {} },
    recent: recentSessions(index),
    running: await runningSessions(),
    scannedAt: new Date().toISOString(),
    files: Object.keys(index.files).length,
  };
}

module.exports = { aiActivity, sessionUsage, scanFile, emptyIndex, dayKey, taskAt };
