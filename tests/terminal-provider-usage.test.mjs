import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

const require = createRequire(import.meta.url);
const { geminiUsage, openCodeUsage } = require("../electron/terminal-provider-usage.cjs");

function setup(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "arke-provider-usage-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("Gemini counts cache once, splits tool and thinking usage, and rejects ambiguous sessions", async t => {
  const folder = setup(t);
  const cwd = path.join(folder, "project");
  const chats = path.join(folder, "project", "chats");
  fs.mkdirSync(chats, { recursive: true });
  const startedAt = Date.now();
  const record = {
    sessionId: "first",
    startTime: new Date(startedAt).toISOString(),
    projectHash: createHash("sha256").update(cwd).digest("hex"),
  };
  const reply = { id: "reply", type: "gemini", tokens: { input: 70, cached: 10, tool: 4, output: 8, thoughts: 2 } };
  fs.writeFileSync(path.join(chats, "session-one.jsonl"), [record, reply, reply].map(row => JSON.stringify(row)).join("\n") + "\n");
  assert.deepEqual(await geminiUsage({ cwd, folder, startedAt }), { input: 64, cached: 10, write: 0, output: 10, total: 84, turns: 1 });
  fs.writeFileSync(path.join(chats, "session-two.json"), JSON.stringify({ ...record, sessionId: "second", messages: [reply] }));
  assert.equal(await geminiUsage({ cwd, folder, startedAt }), null);
  assert.equal((await geminiUsage({ cwd, folder, startedAt, id: "first" })).total, 84);
});

test("OpenCode reads only the requested project's session and separates cache counts", t => {
  const folder = setup(t);
  const file = path.join(folder, "opencode.db");
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE session_v2 (id TEXT, directory TEXT, parent_id TEXT, time_created INT,
    tokens_input INT, tokens_output INT, tokens_reasoning INT, tokens_cache_read INT, tokens_cache_write INT)`);
  const startedAt = Date.now();
  db.prepare("INSERT INTO session_v2 VALUES (?, ?, NULL, ?, 12, 4, 2, 8, 3)").run("ses_first", folder, startedAt);
  db.close();
  assert.deepEqual(openCodeUsage({ cwd: folder, file, startedAt }), { input: 12, cached: 8, write: 3, output: 6, total: 29, turns: null });
  assert.equal(openCodeUsage({ cwd: path.dirname(folder), id: "ses_first", file, startedAt }), null);
});

test("Gemini keeps verified counts while the next transcript row is being written", async t => {
  const folder = setup(t);
  const cwd = path.join(folder, "project");
  const chats = path.join(folder, "project", "chats");
  fs.mkdirSync(chats, { recursive: true });
  const startedAt = Date.now();
  const record = { sessionId: "first", startTime: new Date(startedAt).toISOString(),
    projectHash: createHash("sha256").update(cwd).digest("hex") };
  const reply = id => JSON.stringify({ id, type: "gemini", tokens: { input: 15, cached: 5, output: 2 } });
  const next = reply("second");
  const file = path.join(chats, "session-one.jsonl");
  fs.writeFileSync(file, [JSON.stringify(record), reply("first"), next.slice(0, 20)].join("\n"));
  const input = { cwd, folder, startedAt, id: "first" };
  assert.equal((await geminiUsage(input)).total, 17);
  fs.appendFileSync(file, next.slice(20) + "\n");
  assert.equal((await geminiUsage(input)).total, 34);
});
