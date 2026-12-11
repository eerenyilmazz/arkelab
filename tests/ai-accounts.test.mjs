import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
// Unset variables must stay unset; assigning undefined would turn them into the string "undefined".
function restore(saved) {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

// A fake CLI is a shell script on POSIX and a .cmd shim on Windows (where os.homedir() reads USERPROFILE, not HOME).
function fakeCli(bin, name, version) {
  if (process.platform === "win32") fs.writeFileSync(path.join(bin, name + ".cmd"), "@echo off\r\necho " + version + "\r\n");
  else fs.writeFileSync(path.join(bin, name), "#!/bin/sh\necho " + version + "\n", { mode: 0o755 });
}
const homeEnv = (home, bin) => ({ HOME: home, USERPROFILE: home, PATH: bin });

test("CLI plans, periods and limits come from local files and never carry secrets", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "arke-ai-"));
  const bin = path.join(home, "bin");
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(bin);
  for (const name of ["codex", "claude"]) fakeCli(bin, name, "1.2.3");
  const claims = { "https://api.openai.com/auth": { chatgpt_plan_type: "plus", chatgpt_subscription_active_start: "2026-09-26T15:03:05+00:00", chatgpt_subscription_active_until: "2026-10-26T15:03:05+00:00" }, email: "secret@example.com" };
  const jwt = ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");
  fs.mkdirSync(path.join(home, ".codex/sessions/2026/10/22"), { recursive: true });
  fs.writeFileSync(path.join(home, ".codex/auth.json"), JSON.stringify({ tokens: { id_token: jwt, access_token: "SECRET-ACCESS", refresh_token: "SECRET-REFRESH" } }));
  const reset = Math.floor(Date.now() / 1000) + 3600;
  fs.writeFileSync(
    path.join(home, ".codex/sessions/2026/10/22/rollout.jsonl"),
    JSON.stringify({ timestamp: new Date().toISOString(), payload: { rate_limits: { primary: { used_percent: 8, window_minutes: 300, resets_at: reset }, secondary: { used_percent: 1, window_minutes: 10080, resets_at: reset + 86400 }, credits: { has_credits: false } } } }) + "\n",
  );
  fs.writeFileSync(
    path.join(home, ".claude.json"),
    JSON.stringify({
      oauthAccount: { emailAddress: "secret@example.com", accountUuid: "SECRET-UUID", organizationType: "claude_max", userRateLimitTier: "default_claude_max_20x", subscriptionCreatedAt: "2026-06-30T09:15:01Z" },
      cachedUsageUtilization: { fetchedAtMs: Date.now(), utilization: { five_hour: { utilization: 40, resets_at: new Date(Date.now() + 7200e3).toISOString() }, seven_day: { utilization: 17, resets_at: null }, seven_day_opus: null } },
    }),
  );
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PATH: process.env.PATH, CODEX_HOME: process.env.CODEX_HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
  Object.assign(process.env, homeEnv(home, bin));
  delete process.env.CODEX_HOME;
  delete process.env.CLAUDE_CONFIG_DIR;
  t.after(() => restore(saved));
  const { aiAccounts } = require("../electron/ai-accounts.cjs");
  const result = await aiAccounts();
  const codex = result.clis.find((c) => c.id === "codex");
  const claude = result.clis.find((c) => c.id === "claude");
  assert.equal(codex.version, "1.2.3");
  assert.equal(codex.plan.label, "ChatGPT Plus");
  assert.equal(codex.plan.price, 20);
  assert.equal(codex.period.endsAt, "2026-10-26T15:03:05.000Z");
  assert.deepEqual(codex.limits.map((l) => [l.label, l.usedPercent]), [["5-hour window", 8], ["Weekly", 1]]);
  assert.equal(claude.plan.label, "Claude Max 20x");
  assert.equal(claude.plan.price, 200);
  assert.deepEqual(claude.limits.map((l) => l.id), ["five_hour", "seven_day"]);
  const text = JSON.stringify(result);
  for (const secret of ["SECRET-ACCESS", "SECRET-REFRESH", "secret@example.com", "SECRET-UUID"]) assert.ok(!text.includes(secret), secret + " leaked");
});

test("the newest measurement is kept across reads; structured Claude limits and Codex limit families are read", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "arke-ai-store-"));
  const bin = path.join(home, "bin");
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(bin);
  for (const name of ["codex", "claude"]) fakeCli(bin, name, "2.0.0");
  const write = (fetchedAtMs, percent) =>
    fs.writeFileSync(
      path.join(home, ".claude.json"),
      JSON.stringify({
        oauthAccount: { organizationType: "claude_pro" },
        cachedUsageUtilization: { fetchedAtMs, utilization: { limits: [{ kind: "session", group: "session", percent, resets_at: new Date(Date.now() + 3600e3).toISOString() }, { kind: "weekly_all", group: "weekly", percent: 5, resets_at: null }] } },
      }),
    );
  const d = new Date();
  const dir = path.join(home, ".codex/sessions", String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0"));
  fs.mkdirSync(dir, { recursive: true });
  const reset = Math.floor(Date.now() / 1000) + 600;
  fs.writeFileSync(
    path.join(dir, "r.jsonl"),
    [
      { timestamp: new Date(Date.now() - 1000).toISOString(), rate_limits: { limit_id: "codex", plan_type: "free", primary: { used_percent: 30, window_minutes: 300, resets_at: reset } } },
      { timestamp: new Date().toISOString(), rate_limits: { limit_id: "codex_bengalfox", limit_name: "GPT-5.5", primary: { used_percent: 60, window_minutes: 10080, resets_at: reset } } },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n") + "\n",
  );
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PATH: process.env.PATH };
  Object.assign(process.env, homeEnv(home, bin));
  t.after(() => restore(saved));
  delete require.cache[require.resolve("../electron/ai-accounts.cjs")];
  const { aiAccounts } = require("../electron/ai-accounts.cjs");
  const store = path.join(home, "data", "ai-usage.json");
  const newer = Date.now() - 1000;
  write(newer, 40);
  let result = await aiAccounts({ store });
  let claude = result.clis.find((c) => c.id === "claude");
  assert.deepEqual(claude.limits.map((l) => [l.label, l.usedPercent]), [["Session · 5 hours", 40], ["Weekly · all models", 5]]);
  const codex = result.clis.find((c) => c.id === "codex");
  assert.equal(codex.plan.label, "ChatGPT Free", "a free plan still shows its limits");
  assert.deepEqual(codex.limits.map((l) => [l.label, l.usedPercent]), [["5-hour window", 30], ["GPT-5.5 · Weekly", 60]]);
  write(newer - 86400000, 99);
  result = await aiAccounts({ store });
  claude = result.clis.find((c) => c.id === "claude");
  assert.equal(claude.limits[0].usedPercent, 40, "an older cache never replaces the stored newer measurement");
  assert.equal(claude.freshness.kept, true);
  write(Date.now(), 70);
  result = await aiAccounts({ store });
  assert.equal(result.clis.find((c) => c.id === "claude").limits[0].usedPercent, 70);
  assert.ok(JSON.parse(fs.readFileSync(store, "utf8")).accounts["cli:claude"], "kept in the data folder, which survives app updates");
});
