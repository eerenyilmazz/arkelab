import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { TerminalResume, MESSAGE } = createRequire(import.meta.url)("../electron/terminal-resume.cjs");

function fixture(provider = "claude") {
  const clock = { t: 1_000_000_000_000 };
  const owner = { saves: 0, save() { this.saves++; } };
  const writes = [];
  const terminals = new Map([["t1", { owner, proc: { write: (d) => writes.push(d) }, session: { provider, status: "running" }, lastOutputAt: clock.t }]]);
  const state = { limits: [] };
  const resume = new TerminalResume({
    terminals, owner: () => owner, now: () => clock.t, pause: async () => {},
    accounts: async () => ({ clis: [{ id: provider, limits: state.limits }] }),
  });
  return { clock, terminals, writes, state, resume, term: terminals.get("t1") };
}
const full = (clock, ms) => ({ id: "5h", usedPercent: 100, resetsAt: new Date(clock.t + ms).toISOString() });

test("only agent CLI terminals can enable it, and it starts disabled", () => {
  const f = fixture("shell");
  assert.throws(() => f.resume.set("t1", true), /only available in Claude Code/);
  assert.equal(f.term.session.autoContinue, undefined);
  assert.throws(() => f.resume.set("missing", true), /not found/);
});

test("stores the HUD-selected bounded attempt limit", () => {
  const f = fixture("codex");
  f.resume.set("t1", true, 1);
  assert.equal(f.term.session.autoContinue.maxAttempts, 1);
  assert.throws(() => f.resume.set("t1", true, 0), /1-3/);
  assert.throws(() => f.resume.set("t1", true, 4), /1-3/);
});

test("waits for the reset, re-verifies quota, then sends one continue message", async () => {
  const f = fixture();
  f.resume.set("t1", true);
  f.state.limits = [full(f.clock, 3600000)];
  await f.resume.tick();
  assert.equal(f.term.session.autoContinue.state, "idle", "recent output means the agent is still working");
  f.clock.t += 61000;
  await f.resume.tick();
  assert.equal(f.term.session.autoContinue.state, "waiting");
  f.clock.t += 1800000;
  await f.resume.tick();
  assert.deepEqual(f.writes, [], "before the reset nothing is sent");
  f.clock.t += 1800000 + 40000;
  await f.resume.tick();
  assert.equal(f.writes.length, 2);
  assert.equal(f.writes[0], "\x1b[200~" + MESSAGE + "\x1b[201~");
  assert.equal(f.writes[1], "\r");
  assert.equal(f.term.session.autoContinue.state, "resumed");
  assert.equal(f.term.session.autoContinue.usedAttempts, 1);
});

test("quota still full at the reset time defers instead of sending, and the user typing cancels the wait", async () => {
  const f = fixture();
  f.resume.set("t1", true);
  f.state.limits = [full(f.clock, 70000)];
  f.clock.t += 61000;
  await f.resume.tick();
  f.state.limits = [full(f.clock, 600000)];
  f.clock.t += 60000;
  await f.resume.tick();
  assert.equal(f.writes.length, 0);
  assert.equal(f.term.session.autoContinue.checks, 1);
  f.term.lastInputAt = f.clock.t;
  f.clock.t += 700000;
  await f.resume.tick();
  assert.equal(f.writes.length, 0);
  assert.equal(f.term.session.autoContinue.state, "idle");
});

test("a reset more than eight hours away is blocked, and a disabled terminal is never touched", async () => {
  const f = fixture("codex");
  f.state.limits = [full(f.clock, 86400000)];
  f.clock.t += 61000;
  await f.resume.tick();
  assert.equal(f.term.session.autoContinue, undefined);
  f.resume.set("t1", true);
  await f.resume.tick();
  assert.equal(f.term.session.autoContinue.state, "blocked");
  f.resume.set("t1", false);
  await f.resume.tick();
  assert.equal(f.writes.length, 0);
});

// Drives one terminal through the wait to the moment the continue message would be typed.
async function untilReset(f, { guards = {}, buffer = "", tokenCap = null } = {}) {
  f.resume.guards = guards;
  f.term.buffer = buffer;
  f.resume.set("t1", true, 3, tokenCap);
  f.state.limits = [full(f.clock, 70000)];
  f.clock.t += 61000;
  await f.resume.tick();
  f.state.limits = [];
  f.clock.t += 70000 + 40000;
  await f.resume.tick();
  return f.term.session.autoContinue;
}

test("a question waiting on screen or a pending approval blocks the continue message", async () => {
  const onScreen = fixture();
  const ac = await untilReset(onScreen, { buffer: "Edit file src/a.js\r\n\x1b[1mDo you want to make this edit to a.js?\x1b[0m\r\n❯ 1. Yes\r\n  2. No\r\n" });
  assert.equal(ac.state, "blocked");
  assert.deepEqual(onScreen.writes, [], "the message would have answered the question");
  const approval = fixture();
  assert.equal((await untilReset(approval, { guards: { pendingApproval: () => true } })).state, "blocked");
  assert.deepEqual(approval.writes, []);
});

test("files changed during the wait cancel it; a token ceiling blocks; a clean wait still resumes", async () => {
  let tree = "A";
  const changed = fixture();
  const ac = await untilReset(changed, { guards: { workTree: async () => (tree === "A" ? ((tree = "B"), "A") : tree) } });
  assert.equal(ac.state, "idle");
  assert.match(ac.reason, /workspace changed/);
  assert.deepEqual(changed.writes, []);
  const capped = fixture();
  assert.throws(() => capped.resume.set("t1", true, 3, 10), /at least 1000/);
  const blocked = await untilReset(capped, { tokenCap: 50000, guards: { sessionTokens: async () => 64000 } });
  assert.equal(blocked.state, "blocked");
  assert.match(blocked.reason, /Token ceiling/);
  const unmeasured = fixture();
  const pending = await untilReset(unmeasured, { tokenCap: 50000, guards: { sessionTokens: async () => null } });
  assert.equal(pending.state, "blocked");
  assert.match(pending.reason, /[Cc]ould not verify/);
  assert.deepEqual(unmeasured.writes, []);
  const clean = fixture();
  const ok = await untilReset(clean, { tokenCap: 50000, guards: { workTree: async () => "same", sessionTokens: async () => 1200, pendingApproval: () => false } });
  assert.equal(ok.state, "resumed");
  assert.equal(clean.writes.length, 2);
});
