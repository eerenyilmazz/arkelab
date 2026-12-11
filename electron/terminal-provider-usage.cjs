const fs = require("node:fs");
const { readdir, readFile, stat } = require("node:fs/promises");
const { createHash } = require("node:crypto");
const os = require("node:os");
const path = require("node:path");

const keys = ["input", "cached", "write", "output"];
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;

function summarize(rows) {
  if (!rows.length) return null;
  const result = { input: 0, cached: 0, write: 0, output: 0, total: 0, turns: rows.length };
  for (const row of rows) for (const key of keys) result[key] += count(row[key]);
  result.total = keys.reduce((total, key) => total + result[key], 0);
  return result;
}

const geminiCache = new Map();

function geminiRecord(text) {
  try {
    return JSON.parse(text);
  } catch {
    const lines = text.split("\n");
    lines.pop(); // Gemini may still be appending the last record.
    const records = lines.filter(line => line.trim()).map(line => JSON.parse(line));
    const [session, ...events] = records;
    if (!session?.sessionId) return null;
    const messages = new Map();
    for (const event of events) {
      // Rewinds change the conversation, but tokens previously billed still count.
      const entries = event.$set?.messages || [event];
      for (const message of entries) {
        if (message.id && message.type === "gemini" && message.tokens)
          messages.set(message.id, message);
      }
    }
    return { ...session, messages: [...messages.values()] };
  }
}

async function readGeminiUsage(file, info) {
  const previous = geminiCache.get(file);
  if (previous?.mtime === info.mtimeMs && previous.size === info.size) return previous.record;
  const data = geminiRecord(await readFile(file, "utf8"));
  if (!data) return null;
  const { sessionId, projectHash, kind, startTime } = data;
  const usage = summarize((data.messages || []).filter(row => row.type === "gemini" && row.tokens).map(({ tokens }) => ({
    input: Math.max(0, count(tokens.input) - count(tokens.cached)) + count(tokens.tool),
    cached: count(tokens.cached),
    output: count(tokens.output) + count(tokens.thoughts),
  })));
  const record = { sessionId, projectHash, kind, startTime, usage };
  geminiCache.delete(file);
  geminiCache.set(file, { mtime: info.mtimeMs, size: info.size, record });
  if (geminiCache.size > 32) geminiCache.delete(geminiCache.keys().next().value);
  return record;
}

async function geminiUsage({ cwd, id, startedAt, folder = path.join(process.env.GEMINI_CLI_HOME || os.homedir(), ...(process.env.SANDBOX === "sandbox-exec" ? [".cache", ".gemini", "tmp"] : [".gemini", "tmp"])) }) {
  const hash = createHash("sha256").update(cwd).digest("hex");
  const candidates = [];
  const projects = await readdir(folder, { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  for (const entry of projects) {
    if (!entry.isDirectory()) continue;
    const chats = path.join(folder, entry.name, "chats");
    for (const name of await readdir(chats).catch(() => [])) {
      if (!/^session-.*\.jsonl?$/.test(name)) continue;
      const file = path.join(chats, name);
      const info = await stat(file).catch(() => null);
      if (!info?.isFile() || info.size > 16 * 1024 * 1024 || (!id && info.mtimeMs < startedAt - 5000)) continue;
      try {
        const data = await readGeminiUsage(file, info);
        if (data?.projectHash !== hash || data.kind === "subagent") continue;
        if (id ? data.sessionId !== id : Math.abs(Date.parse(data.startTime) - startedAt) > 15000) continue;
        candidates.push(data);
      } catch { /* A JSONL record may be in the middle of an append. */ }
    }
  }
  return candidates.length === 1 ? candidates[0].usage : null;
}

function openCodeUsage({ cwd, id, startedAt, file = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "opencode", "opencode.db") }) {
  if (!fs.existsSync(file)) return null;
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name));
    const modern = tables.has("session_v2");
    const table = modern ? "session_v2" : "session";
    if (!tables.has(table)) return null;
    const rows = id
      ? db.prepare(`SELECT * FROM ${table} WHERE id = ? AND directory = ? LIMIT 2`).all(id, cwd)
      : db.prepare(`SELECT * FROM ${table} WHERE directory = ? AND parent_id IS NULL AND time_created BETWEEN ? AND ? LIMIT 2`).all(cwd, startedAt - 5000, startedAt + 15000);
    if (rows.length !== 1) return null;
    const row = rows[0];
    if (modern) {
      const usage = summarize([{ input: row.tokens_input, cached: row.tokens_cache_read, write: row.tokens_cache_write, output: count(row.tokens_output) + count(row.tokens_reasoning) }]);
      return usage.total > 0 ? { ...usage, turns: null } : null;
    }
    if (!tables.has("message")) return null;
    return summarize(db.prepare(`SELECT
      json_extract(data,'$.tokens.input') AS input, json_extract(data,'$.tokens.cache.read') AS cached,
      json_extract(data,'$.tokens.cache.write') AS write,
      coalesce(json_extract(data,'$.tokens.output'),0) + coalesce(json_extract(data,'$.tokens.reasoning'),0) AS output
      FROM message WHERE session_id = ? AND json_valid(data)
      AND json_extract(data,'$.role') = 'assistant' AND json_type(data,'$.tokens') = 'object'`).all(row.id));
  } finally {
    db.close();
  }
}

module.exports = { geminiUsage, openCodeUsage };
