import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { TerminalSnapshots, findCli, explicitId, matchSession, sanitizeHistory, restoreLaunch, resumeCommand, elapsedSeconds } = require("../electron/terminal-restore.cjs");

test("the CLI inside a terminal is found, whether launched directly or from a shell, and only by its program", () => {
  const ps = [
    { pid: 10, ppid: 1, startedAt: 1, args: "/bin/zsh -l" },
    { pid: 11, ppid: 10, startedAt: 2, args: "vim claude.md" },
    { pid: 12, ppid: 10, startedAt: 3, args: "node /opt/homebrew/lib/node_modules/@anthropic-ai/claude-code/cli.js --resume 0db8562d-aaaa" },
    { pid: 20, ppid: 1, startedAt: 4, args: "/bin/zsh -l -c exec codex resume 11112222-3333" },
    { pid: 21, ppid: 20, startedAt: 5, args: "/Users/a/.local/bin/codex resume 11112222-3333" },
    { pid: 30, ppid: 1, startedAt: 6, args: "/bin/zsh -l" },
    { pid: 31, ppid: 30, startedAt: 7, args: "vim claude.md" },
  ];
  assert.equal(findCli(ps, 10).pid, 12);
  assert.equal(findCli(ps, 10).tool, "claude");
  assert.equal(findCli(ps, 10).bin, null, "a node script is resumed by tool name");
  assert.equal(findCli(ps, 20).pid, 21, "the login shell running exec is skipped");
  assert.equal(findCli(ps, 20).bin, "/Users/a/.local/bin/codex");
  assert.equal(findCli(ps, 30), null, "an editor opening claude.md is not Claude");
  assert.equal(explicitId("claude", ps[2].args), "0db8562d-aaaa");
  assert.equal(explicitId("codex", ps[4].args), "11112222-3333");
  assert.equal(elapsedSeconds("1-02:03:04"), 93784);
});

test("sessions are matched by folder and start time, one per terminal", () => {
  const recent = [
    { tool: "claude", id: "old", cwd: "/p", started: "2026-10-24T08:00:00Z", last: "2026-10-24T08:10:00Z" },
    { tool: "claude", id: "a", cwd: "/p", started: "2026-10-24T10:00:05Z", last: "2026-10-24T11:00:00Z" },
    { tool: "claude", id: "b", cwd: "/p", started: "2026-10-24T10:30:02Z", last: "2026-10-24T11:00:00Z" },
    { tool: "codex", id: "c", cwd: "/p", started: "2026-10-24T10:30:00Z", last: "2026-10-24T11:00:00Z" },
  ];
  const taken = new Set();
  const first = matchSession({ tool: "claude", cwd: "/p", startedAt: Date.parse("2026-10-24T10:30:00Z") }, recent, taken);
  taken.add(first);
  const second = matchSession({ tool: "claude", cwd: "/p", startedAt: Date.parse("2026-10-24T10:00:00Z") }, recent, taken);
  assert.deepEqual([first, second], ["b", "a"]);
  assert.equal(matchSession({ tool: "claude", cwd: "/other", startedAt: 0 }, recent, new Set()), null);
});

test("restore commands resume the CLI, keep a shell around a CLI opened inside it, and never inject input", () => {
  assert.equal(resumeCommand({ tool: "codex", sessionId: "s-1" }), "codex resume s-1");
  assert.equal(resumeCommand({ tool: "claude", sessionId: null }), "claude --continue");
  assert.equal(resumeCommand({ tool: "claude", sessionId: "bad id;rm" }), null, "a malformed id is never put on a command line");
  assert.deepEqual(restoreLaunch({ provider: "shell", cli: { tool: "claude", sessionId: "s-2" } }, "darwin", "/bin/zsh").args, ["-l", "-c", "claude --resume s-2; exec zsh -l"]);
  assert.deepEqual(restoreLaunch({ provider: "codex", cli: null }, "darwin", "/bin/zsh").args, ["-l", "-c", "exec codex resume --last"]);
  assert.deepEqual(restoreLaunch({ provider: "shell", cli: null }, "darwin", "/bin/zsh").args, ["-l"]);
  assert.match(sanitizeHistory("a\x1b[?1049hb\x1b[2Jc\x1b[?1006hd"), /^abcd$/);
});

test("snapshots keep folder, CLI and output; a terminal closed on purpose is forgotten", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-restore-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const snaps = new TerminalSnapshots(root);
  const terminals = new Map([
    ["aaaaaaaa-1", { buffer: "old output HELLO", session: { id: "aaaaaaaa-1", status: "running", profileId: "p1", projectId: "proj", sourcePath: root, provider: "shell", pid: -1 } }],
    ["bbbbbbbb-2", { buffer: "second", session: { id: "bbbbbbbb-2", status: "running", profileId: "p1", projectId: "proj", sourcePath: root, provider: "shell", pid: -1 } }],
  ]);
  await snaps.capture(terminals);
  snaps.forget("bbbbbbbb-2");
  const due = snaps.pending("p1", new Set());
  assert.deepEqual(due.map((e) => e.id), ["aaaaaaaa-1"]);
  assert.match(due[0].history, /old output HELLO[\s\S]*ArkeLab reopened/);
  await snaps.capture(new Map());
  assert.equal(snaps.pending("p1", new Set()).length, 1, "failed restores keep their output");
  assert.equal(snaps.pending("p1", new Set(["aaaaaaaa-1"])).length, 0, "a live session is never duplicated");
  snaps.forget("aaaaaaaa-1");
  assert.equal(snaps.pending("p1", new Set()).length, 0, "successful restore consumes the snapshot");
});

test("Windows command lines: quoted paths with spaces, npm shims, helper modes and folder spelling", async () => {
  const { cliOf, sameDir, tokens } = await import("../electron/terminal-restore.cjs");
  assert.deepEqual(tokens('"C:\\Program Files\\nodejs\\node.exe" "C:\\a b\\cli.js" --resume x'), ["C:\\Program Files\\nodejs\\node.exe", "C:\\a b\\cli.js", "--resume", "x"]);
  const ps = [
    { pid: 1, ppid: 0, startedAt: 1, args: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -NoLogo" },
    { pid: 2, ppid: 1, startedAt: 2, args: '"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\Ayaz Y\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js" --resume 0db8562d-aaaa' },
  ];
  const found = findCli(ps, 1);
  assert.equal(found.tool, "claude");
  assert.equal(found.bin, null, "an npm script is resumed through the shim on PATH");
  assert.deepEqual(cliOf({ args: '"C:\\Users\\A B\\.local\\bin\\codex.exe" resume abcdef12' }), { tool: "codex", bin: "C:\\Users\\A B\\.local\\bin\\codex.exe" });
  assert.equal(cliOf({ args: "/Users/a/.codex/packages/x/bin/codex app-server --listen" }), null, "background helpers are not sessions");
  assert.equal(cliOf({ args: "claude --chrome-native-host" }), null);
  assert.equal(cliOf({ args: "/Users/a/.codex/packages/app-server-daemon/releases/0.164.0/bin/codex-code-mode-host" }), null);
  assert.equal(cliOf({ args: "/opt/codex/codex-aarch64-apple-darwin resume abcdef12" }).tool, "codex", "a platform-suffixed binary is still the CLI");
  assert.equal(sameDir("C:\\Users\\Ayaz\\Proj\\", "c:/users/ayaz/proj", "win32"), true);
  assert.equal(sameDir("/a/B", "/a/b", "darwin"), false);
  assert.equal(resumeCommand({ tool: "claude", sessionId: "s-1", bin: "C:\\Users\\A B\\claude.exe" }, "win32"), "& 'C:\\Users\\A B\\claude.exe' --resume s-1");
});
