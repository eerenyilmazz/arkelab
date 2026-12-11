import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { scanFile, emptyIndex, dayKey } = require("../electron/ai-activity.cjs");

test("Claude replies count once and Codex turns are the difference of running totals; scans resume", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arke-act-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = new Date().toISOString();
  const reply = { type: "assistant", timestamp: at, requestId: "r1", cwd: "/x/proj", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "text", text: "SECRET TEXT" }], usage: { input_tokens: 10, cache_read_input_tokens: 100, cache_creation_input_tokens: 5, output_tokens: 20 } } };
  const claude = path.join(dir, "c.jsonl");
  fs.writeFileSync(claude, [reply, reply].map((e) => JSON.stringify(e)).join("\n") + "\n");
  const codex = path.join(dir, "x.jsonl");
  const total = (i, c, o) => ({ timestamp: at, type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: i, cached_input_tokens: c, cache_write_input_tokens: 0, output_tokens: o } } } });
  fs.writeFileSync(codex, [{ timestamp: at, type: "session_meta", payload: { cwd: "/x/proj" } }, { timestamp: at, type: "turn_context", payload: { model: "gpt-6-luna", cwd: "/x/proj" } }, total(100, 40, 10), total(100, 40, 10), total(250, 90, 30)].map((e) => JSON.stringify(e)).join("\n") + "\n");
  const index = emptyIndex();
  await scanFile(index, { tool: "claude", file: claude, size: fs.statSync(claude).size });
  await scanFile(index, { tool: "codex", file: codex, size: fs.statSync(codex).size });
  const day = dayKey(at);
  assert.deepEqual(index.buckets[day + "|claude|claude-opus-5-5|proj|/x/proj"], { input: 10, cached: 100, write: 5, output: 20, turns: 1 });
  assert.deepEqual(index.buckets[day + "|codex|gpt-6-luna|proj|/x/proj"], { input: 60 + 100, cached: 40 + 50, write: 0, output: 10 + 20, turns: 2 });
  assert.ok(!JSON.stringify(index).includes("SECRET TEXT"), "message text never reaches the index");
  fs.appendFileSync(codex, JSON.stringify(total(300, 90, 40)) + "\n");
  await scanFile(index, { tool: "codex", file: codex, size: fs.statSync(codex).size });
  assert.equal(index.buckets[day + "|codex|gpt-6-luna|proj|/x/proj"].turns, 3, "the next scan reads only the appended line");
  assert.equal(index.buckets[day + "|codex|gpt-6-luna|proj|/x/proj"].output, 40);
});

test("turns are attributed to the last task claimed in that project before the turn", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arke-act-task-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = Date.now() - 3 * 3600000;
  const iso = (h) => new Date(base + h * 3600000).toISOString();
  const turn = (h, id) => ({ type: "assistant", timestamp: iso(h), requestId: id, cwd: "/x/proj", message: { id, model: "claude-opus-5-5", content: [], usage: { input_tokens: 1, cache_read_input_tokens: 9, cache_creation_input_tokens: 0, output_tokens: 10 } } });
  const file = path.join(dir, "c.jsonl");
  fs.writeFileSync(file, [turn(0, "a"), turn(0.5, "b"), turn(1.5, "c"), turn(1.6, "d")].map((e) => JSON.stringify(e)).join("\n") + "\n");
  const activations = [
    { key: "ARKE-1", project: "proj", at: iso(0.2) },
    { key: "ARKE-2", project: "proj", at: iso(1) },
    { key: "OTHER-1", project: "other", at: iso(0.1) },
  ];
  const index = emptyIndex();
  await scanFile(index, { tool: "claude", file, size: fs.statSync(file).size }, activations);
  const tasks = Object.fromEntries(Object.entries(index.tasks).map(([k, v]) => [k.split("|")[2], v]));
  assert.deepEqual(tasks, { "ARKE-1": { tokens: 20, turns: 1 }, "ARKE-2": { tokens: 40, turns: 2 } }, "the turn before any claim stays unattributed");
});

test("Windows CRLF and partial writes preserve exact offsets without recounting usage", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arke-act-crlf-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "x.jsonl");
  const timestamp = new Date().toISOString();
  const row = requestId => JSON.stringify({ type: "assistant", requestId, timestamp, cwd: dir,
    message: { model: "fixture", content: "Unicode 🙂", usage: { input_tokens: 15 } } });
  const first = row("first") + "\r\n";
  const second = row("second");
  const buffer = Buffer.from(second + "\r\n");
  fs.writeFileSync(file, first);
  fs.appendFileSync(file, buffer.subarray(0, buffer.length - 1));
  const index = emptyIndex();
  const scan = () => scanFile(index, { tool: "claude", file, size: fs.statSync(file).size });
  await scan();
  assert.equal(index.files[file].offset, Buffer.byteLength(first));
  assert.equal(index.files[file].tokens, 15);
  fs.appendFileSync(file, buffer.subarray(buffer.length - 1));
  await scan();
  assert.equal(index.files[file].offset, fs.statSync(file).size);
  assert.equal(index.files[file].tokens, 30);
  await scan();
  assert.equal(index.files[file].tokens, 30);
});
