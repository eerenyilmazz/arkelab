// Installed IDEs and AI CLIs with their plan, period and remaining limits, read only from local files.
// Nothing here reads or returns tokens, e-mail addresses or account ids, and nothing goes over the network:
// what a tool does not keep on disk is reported as unknown instead of guessed.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

const home = os.homedir();
const platform = process.platform;
const versionCache = new Map();
const versionTtl = 10 * 60 * 1000;

// Public list prices, shown as a hint next to the plan name; the bill itself is the vendor's.
const listPrices = {
  "codex:plus": 20,
  "codex:pro": 200,
  "claude:pro": 20,
  "claude:max_5x": 100,
  "claude:max_20x": 200,
  "cursor:pro": 20,
  "cursor:pro_plus": 60,
  "cursor:ultra": 200,
};
const dashboards = {
  codex: "https://chatgpt.com/codex/settings/usage",
  claude: "https://claude.ai/settings/usage",
  cursor: "https://cursor.com/dashboard",
};

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
function jwtClaims(token) {
  try {
    const part = token.split(".")[1];
    return JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  } catch {
    return null;
  }
}
const iso = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const date = typeof value === "number" ? new Date(value < 1e12 ? value * 1000 : value) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};
const titleCase = (value) => String(value || "").replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();

async function which(name) {
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  if (platform === "darwin") dirs.push("/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".local/bin"));
  const exts = platform === "win32" ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";") : [""];
  for (const dir of dirs)
    for (const ext of exts) {
      const file = path.join(dir, name + ext.toLowerCase());
      try {
        if (fs.statSync(file).isFile()) return file;
      } catch {}
    }
  return null;
}
async function versionOf(file, args = ["--version"]) {
  const cached = versionCache.get(file);
  if (cached && Date.now() - cached.at < versionTtl) return cached.value;
  let value = null;
  try {
    // Node refuses to execFile a .cmd/.bat shim (EINVAL), and npm installs CLIs as shims on Windows; run those through cmd.exe.
    const shim = platform === "win32" && /\.(cmd|bat)$/i.test(file);
    if (shim && /["%&^|<>]/.test(file)) throw Error("unsafe shim path");
    const { stdout } = shim
      ? await run(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `"${file}" ${args.join(" ")}`], { timeout: 4000, windowsHide: true, windowsVerbatimArguments: true, env: { ...process.env, NO_COLOR: "1" } })
      : await run(file, args, { timeout: 4000, windowsHide: true, env: { ...process.env, NO_COLOR: "1" } });
    value = (stdout.match(/\d+\.\d+(?:\.\d+)?(?:[-.\w]*)?/) || [null])[0];
  } catch {}
  versionCache.set(file, { at: Date.now(), value });
  return value;
}
async function bundleVersion(app) {
  const cached = versionCache.get(app);
  if (cached && Date.now() - cached.at < versionTtl) return cached.value;
  let value = null;
  try {
    const { stdout } = await run("plutil", ["-extract", "CFBundleShortVersionString", "raw", path.join(app, "Contents/Info.plist")], { timeout: 3000 });
    value = stdout.trim() || null;
  } catch {}
  versionCache.set(app, { at: Date.now(), value });
  return value;
}

// Last rate-limit snapshot Codex wrote into its session logs (newest file first, read from the end).
function codexRateLimits(codexHome) {
  const root = path.join(codexHome, "sessions");
  const files = [];
  const walk = (dir, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && depth < 4) walk(full, depth + 1);
      else if (entry.name.endsWith(".jsonl")) {
        try {
          files.push({ full, mtime: fs.statSync(full).mtimeMs });
        } catch {}
      }
    }
  };
  walk(root, 0);
  files.sort((a, b) => b.mtime - a.mtime);
  // Codex can report several limit families (limit_id); keep the newest snapshot of each.
  const byId = new Map();
  for (const { full, mtime } of files.slice(0, 12)) {
    let text = "";
    try {
      const size = fs.statSync(full).size;
      const fd = fs.openSync(full, "r");
      const length = Math.min(size, 512 * 1024);
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, size - length);
      fs.closeSync(fd);
      text = buffer.toString("utf8");
    } catch {
      continue;
    }
    const lines = text.split("\n").filter((line) => line.includes('"rate_limits"'));
    for (const line of lines.reverse()) {
      try {
        const event = JSON.parse(line);
        const found = (function find(o) {
          if (!o || typeof o !== "object") return null;
          if (o.rate_limits && typeof o.rate_limits === "object") return o.rate_limits;
          for (const value of Object.values(o)) {
            const hit = find(value);
            if (hit) return hit;
          }
          return null;
        })(event);
        if (found) {
          const id = found.limit_id || "codex";
          const at = iso(event.timestamp) || new Date(mtime).toISOString();
          if (!byId.has(id) || byId.get(id).at < at) byId.set(id, { limits: found, at });
        }
      } catch {}
    }
  }
  return [...byId.values()].sort((a, b) => (a.limits.limit_id === "codex" ? -1 : b.limits.limit_id === "codex" ? 1 : 0));
}
function windowLabel(minutes) {
  if (minutes === 300) return "5-hour window";
  if (minutes === 10080) return "Weekly";
  if (minutes >= 1440) return Math.round(minutes / 1440) + " daily";
  return Math.round(minutes / 60) + " h";
}

function codexAccount() {
  const codexHome = process.env.CODEX_HOME || path.join(home, ".codex");
  const auth = readJson(path.join(codexHome, "auth.json"));
  const account = { plan: null, period: null, limits: [], credits: null, freshness: null, notes: [], dashboard: dashboards.codex };
  // Without auth.json the session logs may still carry the plan and limits, so reading goes on.
  if (!auth) account.notes.push("No Codex sign-in file (~/.codex/auth.json); the plan is read from session records.");
  const claims = auth?.tokens?.id_token ? jwtClaims(auth.tokens.id_token)?.["https://api.openai.com/auth"] : null;
  if (claims?.chatgpt_plan_type) {
    const tier = String(claims.chatgpt_plan_type);
    account.plan = { tier, label: "ChatGPT " + titleCase(tier), price: listPrices["codex:" + tier] ?? (tier === "free" ? 0 : null), status: null };
    if (claims.chatgpt_subscription_active_start || claims.chatgpt_subscription_active_until)
      account.period = {
        startedAt: iso(claims.chatgpt_subscription_active_start),
        endsAt: iso(claims.chatgpt_subscription_active_until),
        checkedAt: iso(claims.chatgpt_subscription_last_checked),
      };
  } else if (auth?.OPENAI_API_KEY) {
    account.plan = { tier: "api", label: "OpenAI API key", price: null, status: "Pay as you go" };
    account.notes.push("Usage with an API key has no subscription limit; spending shows on the OpenAI bill.");
  }
  const snapshots = codexRateLimits(codexHome);
  if (!account.plan && snapshots[0]?.limits.plan_type)
    account.plan = { tier: snapshots[0].limits.plan_type, label: "ChatGPT " + titleCase(snapshots[0].limits.plan_type), price: listPrices["codex:" + snapshots[0].limits.plan_type] ?? (snapshots[0].limits.plan_type === "free" ? 0 : null), status: null };
  for (const { limits, at } of snapshots) {
    const family = limits.limit_id && limits.limit_id !== "codex" ? (limits.limit_name || titleCase(limits.limit_id)) + " · " : "";
    for (const [key, item] of [["primary", limits.primary], ["secondary", limits.secondary]]) {
      if (!item || typeof item.used_percent !== "number") continue;
      account.limits.push({
        id: (limits.limit_id || "codex") + ":" + key,
        label: family + windowLabel(item.window_minutes),
        usedPercent: item.used_percent,
        resetsAt: iso(item.resets_at) || (item.resets_in_seconds ? new Date(Date.parse(at) + item.resets_in_seconds * 1000).toISOString() : null),
        windowMinutes: item.window_minutes || null,
      });
    }
    if (limits.credits && (limits.credits.has_credits || limits.credits.unlimited))
      account.credits = { unlimited: !!limits.credits.unlimited, balance: limits.credits.balance ?? null };
    if (limits.rate_limit_reached_type) account.notes.push("Limit reached in the last record: " + limits.rate_limit_reached_type);
    if (limits.spend_control_reached) account.notes.push("Spending limit reached.");
    if (!account.freshness || account.freshness.at < at) account.freshness = { source: "Codex session record", at };
  }
  if (!snapshots.length) account.notes.push("No Codex session has written limit info yet; it shows once you open a Codex session.");
  return account;
}

const claudeKindLabels = {
  session: "Session · 5 hours",
  weekly_all: "Weekly · all models",
  weekly_opus: "Weekly · Opus",
  weekly_sonnet: "Weekly · Sonnet",
};
// Reads Claude's usage payload: the structured "limits" list when present, the flat windows otherwise.
function claudeLimits(usage) {
  const out = [];
  if (Array.isArray(usage?.limits) && usage.limits.length) {
    for (const item of usage.limits) {
      if (typeof item?.percent !== "number") continue;
      out.push({
        id: item.kind || item.group,
        label: claudeKindLabels[item.kind] || titleCase(item.kind || item.group),
        usedPercent: item.percent,
        resetsAt: iso(item.resets_at),
        windowMinutes: item.group === "session" ? 300 : item.group === "weekly" ? 10080 : null,
      });
    }
    return out;
  }
  for (const [id, item] of Object.entries(usage || {})) {
    if (!item || typeof item !== "object" || typeof item.utilization !== "number") continue;
    out.push({
      id,
      label: claudeLimitLabels[id] || titleCase(id),
      usedPercent: item.utilization,
      resetsAt: iso(item.resets_at),
      windowMinutes: id === "five_hour" ? 300 : /seven_day/.test(id) ? 10080 : null,
    });
  }
  return out;
}
function claudeCredits(usage) {
  const extra = usage?.extra_usage;
  if (!extra?.is_enabled) return null;
  return { unlimited: false, balance: extra.monthly_limit !== null && extra.monthly_limit !== undefined ? extra.monthly_limit - (extra.used_credits || 0) : null, currency: extra.currency || null };
}
const claudeLimitLabels = {
  five_hour: "5-hour session",
  seven_day: "Weekly · all models",
  seven_day_opus: "Weekly · Opus",
  seven_day_sonnet: "Weekly · Sonnet",
  seven_day_oauth_apps: "Weekly · apps",
};
function claudeAccount() {
  const config = readJson(path.join(process.env.CLAUDE_CONFIG_DIR || home, ".claude.json"));
  const account = { plan: null, period: null, limits: [], credits: null, freshness: null, notes: [], dashboard: dashboards.claude };
  const oa = config?.oauthAccount;
  if (!oa) {
    account.notes.push(config ? "Not signed in with a Claude account (no API key or session)." : "~/.claude.json not found.");
    return account;
  }
  const org = String(oa.organizationType || "");
  const tier = String(oa.userRateLimitTier || oa.organizationRateLimitTier || "");
  let key = null, label = null;
  if (/max/.test(org) || /max/.test(tier)) {
    key = /20x/.test(tier) ? "max_20x" : /5x/.test(tier) ? "max_5x" : "max";
    label = "Claude Max" + (/20x/.test(tier) ? " 20x" : /5x/.test(tier) ? " 5x" : "");
  } else if (/team/.test(org)) {
    key = "team";
    label = "Claude Team" + (oa.seatTier ? " · " + titleCase(String(oa.seatTier).replace(/^team_/, "")) + " koltuk" : "");
  } else if (/enterprise/.test(org)) {
    key = "enterprise";
    label = "Claude Enterprise";
  } else if (/pro/.test(org)) {
    key = "pro";
    label = "Claude Pro";
  } else if (org) {
    key = org;
    label = "Claude " + titleCase(org.replace(/^claude_/, ""));
  }
  if (label)
    account.plan = {
      tier: key,
      label,
      price: listPrices["claude:" + key] ?? null,
      status: oa.organizationRole ? { primary_owner: "Organization owner", owner: "Owner", admin: "Admin", member: "Member", user: "Member" }[oa.organizationRole] || titleCase(oa.organizationRole) : null,
    };
  account.period = {
    startedAt: iso(oa.subscriptionCreatedAt),
    endsAt: iso(oa.claudeCodeTrialEndsAt),
    endsLabel: oa.claudeCodeTrialEndsAt ? "Trial ends" : null,
  };
  if (!oa.claudeCodeTrialEndsAt) account.notes.push("The renewal date is not in Claude Code's local record; it shows on the billing page.");
  const cached = config.cachedUsageUtilization;
  const usage = cached?.utilization;
  if (usage) {
    account.limits = claudeLimits(usage);
    account.credits = claudeCredits(usage);
    account.freshness = { source: "Claude Code cache", at: iso(cached.fetchedAtMs) };
  } else account.notes.push("Claude Code has not saved limit info yet; it shows once you run /usage in Claude Code.");
  return account;
}

function cursorDatabase() {
  if (platform === "darwin") return path.join(home, "Library/Application Support/Cursor/User/globalStorage/state.vscdb");
  if (platform === "win32") return path.join(process.env.APPDATA || path.join(home, "AppData/Roaming"), "Cursor/User/globalStorage/state.vscdb");
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "Cursor/User/globalStorage/state.vscdb");
}
function cursorAccount() {
  const account = { plan: null, period: null, limits: [], credits: null, freshness: null, notes: [], dashboard: dashboards.cursor };
  const file = cursorDatabase();
  if (!fs.existsSync(file)) {
    account.notes.push("Not signed in to Cursor.");
    return account;
  }
  let values = {};
  try {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    // Only these non-secret keys are read; tokens and e-mail stay untouched.
    const rows = db
      .prepare("SELECT key, value FROM ItemTable WHERE key IN ('cursorAuth/stripeMembershipType','cursorAuth/stripeSubscriptionStatus','cursorAuth/cachedSignUpType')")
      .all();
    db.close();
    values = Object.fromEntries(rows.map((row) => [row.key, String(row.value)]));
  } catch (error) {
    account.notes.push("Could not read the Cursor record: " + error.message);
  }
  const tier = values["cursorAuth/stripeMembershipType"];
  if (tier) {
    const status = values["cursorAuth/stripeSubscriptionStatus"];
    account.plan = {
      tier,
      label: "Cursor " + titleCase(tier),
      price: listPrices["cursor:" + tier] ?? (tier === "free" ? 0 : null),
      status: status === "active" ? "Active" : status ? titleCase(status) : null,
    };
    account.freshness = { source: "Cursor local record", at: (() => { try { return fs.statSync(file).mtime.toISOString(); } catch { return null; } })() };
  }
  account.notes.push("Remaining usage and the billing period are not in Cursor's local record; there is no official usage API for personal accounts either. The current status is on the Cursor dashboard.");
  return account;
}

function geminiAccount() {
  const settings = readJson(path.join(home, ".gemini/settings.json"));
  const type = settings?.security?.auth?.selectedType || settings?.selectedAuthType || null;
  const account = { plan: null, period: null, limits: [], credits: null, freshness: null, notes: [] };
  if (type === "oauth-personal") account.plan = { tier: "free", label: "Google account", price: 0, status: "Free tier" };
  else if (type === "gemini-api-key") account.plan = { tier: "api", label: "Gemini API key", price: null, status: "Pay as you go" };
  else if (type === "vertex-ai") account.plan = { tier: "vertex", label: "Vertex AI", price: null, status: null };
  account.notes.push("The remaining quota is not kept in Gemini CLI's local record.");
  return account;
}
function opencodeAccount() {
  const auth = readJson(path.join(process.env.XDG_DATA_HOME || path.join(home, ".local/share"), "opencode/auth.json"));
  const providers = auth ? Object.keys(auth) : [];
  return {
    plan: { tier: "oss", label: "Open source", price: 0, status: providers.length ? providers.map(titleCase).join(", ") : "Provider not connected" },
    period: null,
    limits: [],
    credits: null,
    freshness: null,
    notes: ["Limits belong to the connected provider's account."],
  };
}

const cliCatalog = [
  { id: "claude", name: "Claude Code", bin: "claude", account: claudeAccount },
  { id: "codex", name: "Codex CLI", bin: "codex", account: codexAccount },
  { id: "gemini", name: "Gemini CLI", bin: "gemini", account: geminiAccount },
  { id: "cursor-agent", name: "Cursor Agent", bin: "cursor-agent", account: cursorAccount },
  { id: "opencode", name: "OpenCode", bin: "opencode", account: opencodeAccount },
  { id: "copilot", name: "GitHub Copilot CLI", bin: "copilot" },
  { id: "aider", name: "Aider", bin: "aider" },
  { id: "qwen", name: "Qwen Code", bin: "qwen" },
  { id: "amp", name: "Amp", bin: "amp" },
];
// name → [macOS app names, Linux binaries, Windows folders under %LOCALAPPDATA%\Programs or %ProgramFiles%]
const ideCatalog = [
  { id: "cursor", name: "Cursor", mac: ["Cursor"], linux: ["cursor"], win: ["cursor"], account: cursorAccount },
  { id: "vscode", name: "Visual Studio Code", mac: ["Visual Studio Code"], linux: ["code"], win: ["Microsoft VS Code"] },
  { id: "windsurf", name: "Windsurf", mac: ["Windsurf"], linux: ["windsurf"], win: ["Windsurf"] },
  { id: "zed", name: "Zed", mac: ["Zed"], linux: ["zed", "zeditor"], win: ["Zed"] },
  { id: "kiro", name: "Kiro", mac: ["Kiro"], linux: ["kiro"], win: ["Kiro"] },
  { id: "trae", name: "Trae", mac: ["Trae"], linux: ["trae"], win: ["Trae"] },
  { id: "intellij", name: "IntelliJ IDEA", mac: ["IntelliJ IDEA", "IntelliJ IDEA CE", "IntelliJ IDEA Ultimate"], linux: ["idea"], win: ["JetBrains"] },
  { id: "webstorm", name: "WebStorm", mac: ["WebStorm"], linux: ["webstorm"], win: [] },
  { id: "pycharm", name: "PyCharm", mac: ["PyCharm", "PyCharm CE", "PyCharm Professional Edition"], linux: ["pycharm"], win: [] },
  { id: "android-studio", name: "Android Studio", mac: ["Android Studio"], linux: ["studio", "android-studio"], win: ["Android Studio"], free: true },
  { id: "xcode", name: "Xcode", mac: ["Xcode"], linux: [], win: [], free: true },
  { id: "sublime", name: "Sublime Text", mac: ["Sublime Text"], linux: ["subl"], win: ["Sublime Text"] },
];

async function findIde(entry) {
  if (platform === "darwin") {
    for (const dir of ["/Applications", path.join(home, "Applications")]) {
      let names = [];
      try {
        names = fs.readdirSync(dir);
      } catch {}
      // Versioned copies such as "Xcode-27.0.0.app" count as the same IDE.
      const hit = names.find((n) => entry.mac.some((m) => n === m + ".app" || n.startsWith(m + "-") || n.startsWith(m + " ")) && n.endsWith(".app"));
      if (hit) {
        const app = path.join(dir, hit);
        return { path: app, version: await bundleVersion(app) };
      }
    }
    return null;
  }
  if (platform === "win32") {
    const roots = [path.join(process.env.LOCALAPPDATA || "", "Programs"), process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter(Boolean);
    for (const root of roots)
      for (const folder of entry.win) {
        const dir = path.join(root, folder);
        if (fs.existsSync(dir)) return { path: dir, version: null };
      }
    return null;
  }
  for (const bin of entry.linux) {
    const file = await which(bin);
    if (file) return { path: file, version: null };
  }
  return null;
}

// Each source file's mtime and size; an account is re-read only when one of its sources changed.
function signature(files) {
  return files
    .map((file) => {
      try {
        const stat = fs.statSync(file);
        return file + ":" + stat.mtimeMs + ":" + stat.size;
      } catch {
        return file + ":-";
      }
    })
    .join("|");
}
function codexSources() {
  const codexHome = process.env.CODEX_HOME || path.join(home, ".codex");
  const files = [path.join(codexHome, "auth.json")];
  const day = (offset) => {
    const d = new Date(Date.now() - offset * 86400000);
    return path.join(codexHome, "sessions", String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0"));
  };
  // Today's and yesterday's session folders change while Codex runs; their listing joins the signature.
  for (const dir of [day(0), day(1)]) {
    files.push(dir);
    try {
      for (const name of fs.readdirSync(dir)) files.push(path.join(dir, name));
    } catch {}
  }
  return files;
}
const sources = {
  codex: codexSources,
  claude: () => [path.join(process.env.CLAUDE_CONFIG_DIR || home, ".claude.json")],
  cursor: () => [cursorDatabase()],
  "cursor-agent": () => [cursorDatabase()],
  gemini: () => [path.join(home, ".gemini/settings.json")],
  opencode: () => [path.join(process.env.XDG_DATA_HOME || path.join(home, ".local/share"), "opencode/auth.json")],
};
const memo = new Map();
function readAccount(id, reader) {
  const sig = sources[id] ? signature(sources[id]()) : null;
  const hit = memo.get(id);
  if (hit && sig && hit.sig === sig) return structuredClone(hit.value);
  const value = reader();
  memo.set(id, { sig, value });
  return structuredClone(value);
}

// Claude Code's own OAuth session, read only when the person turned live Claude usage on.
async function claudeToken() {
  let raw = null;
  if (platform === "darwin") {
    try {
      raw = (await run("security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"], { timeout: 15000 })).stdout;
    } catch {}
  }
  if (!raw) {
    try {
      raw = fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"), ".credentials.json"), "utf8");
    } catch {}
  }
  if (!raw) return { error: "No Claude Code session found; sign in to Claude Code once." };
  try {
    const oauth = JSON.parse(raw).claudeAiOauth || {};
    if (!oauth.accessToken) return { error: "The Claude Code session has no access key." };
    if (oauth.expiresAt && oauth.expiresAt < Date.now()) return { error: "The Claude Code session has expired; it is renewed once you open Claude Code." };
    return { token: oauth.accessToken };
  } catch {
    return { error: "Could not read the Claude Code session." };
  }
}
const liveMinMs = 60000;
let claudeLive = { at: 0, result: null };
async function claudeLiveUsage() {
  if (Date.now() - claudeLive.at < liveMinMs && claudeLive.result) return claudeLive.result;
  claudeLive.at = Date.now();
  const { token, error } = await claudeToken();
  if (!token) return (claudeLive.result = { error });
  try {
    const response = await fetch("https://api.anthropic.com/api/oauth/usage", {
      headers: { Authorization: "Bearer " + token, "anthropic-beta": "oauth-2025-04-20", Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return (claudeLive.result = { error: "The Anthropic usage endpoint returned " + response.status + " ." });
    return (claudeLive.result = { usage: await response.json(), at: new Date().toISOString() });
  } catch (e) {
    return (claudeLive.result = { error: "Could not reach Anthropic: " + e.message });
  }
}

// The newest correct measurement survives app updates: kept in the data folder and compared by time.
function loadStore(file) {
  return (file && readJson(file)) || { schema: 1, accounts: {}, prefs: {} };
}
function saveStore(file, store) {
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(store));
    fs.renameSync(file + ".tmp", file);
  } catch {}
}
const measuredAt = (account) => account?.freshness?.at || null;
function mergeWithStore(store, key, account) {
  const saved = store.accounts[key];
  const fresh = measuredAt(account);
  if (saved && measuredAt(saved) && (!fresh || measuredAt(saved) > fresh)) {
    // An older read (cache not refreshed yet) never replaces a newer stored measurement.
    return { ...account, limits: saved.limits, credits: saved.credits, period: account.period || saved.period, plan: account.plan || saved.plan, freshness: { ...saved.freshness, kept: true } };
  }
  if (fresh || account.plan) store.accounts[key] = { plan: account.plan, period: account.period, limits: account.limits, credits: account.credits, freshness: account.freshness };
  return account;
}

// Each limit keeps a short history of measurements; its recent slope tells when it would run out.
const historyMs = 48 * 3600000;
function trackLimits(store, key, account) {
  const history = ((store.history ||= {})[key] ||= {});
  const now = Date.now();
  for (const limit of account.limits || []) {
    const at = Date.parse(account.freshness?.at || "") || now;
    const points = (history[limit.id] ||= []);
    const last = points.at(-1);
    // A drop means the window reset: the old points describe a finished window.
    if (last && limit.usedPercent < last.used) points.length = 0;
    if (!last || last.used !== limit.usedPercent || at - last.at > 15 * 60000) points.push({ at, used: limit.usedPercent });
    while (points.length && now - points[0].at > historyMs) points.shift();
    const recent = points.filter((p) => now - p.at <= 2 * 3600000);
    limit.trend = recent.slice(-24).map((p) => p.used);
    if (recent.length >= 2) {
      const first = recent[0], end = recent.at(-1);
      const perMinute = (end.used - first.used) / Math.max(1, (end.at - first.at) / 60000);
      limit.perHour = Math.round(perMinute * 60 * 10) / 10;
      if (perMinute > 0) {
        const runsOut = end.at + ((100 - end.used) / perMinute) * 60000;
        const reset = Date.parse(limit.resetsAt || "") || Infinity;
        limit.runsOutAt = runsOut < reset ? new Date(runsOut).toISOString() : null;
      }
    }
  }
  for (const id of Object.keys(history)) if (!(account.limits || []).some((l) => l.id === id)) delete history[id];
}

async function aiAccounts({ store: storeFile } = {}) {
  const store = loadStore(storeFile);
  const ides = [];
  for (const entry of ideCatalog) {
    const found = await findIde(entry);
    if (!found) continue;
    const account = entry.account
      ? readAccount(entry.id, entry.account)
      : entry.free
        ? { plan: { tier: "free", label: "Free", price: 0, status: null }, period: null, limits: [], credits: null, freshness: null, notes: [] }
        : { plan: null, period: null, limits: [], credits: null, freshness: null, notes: ["This IDE does not keep the account plan locally in a readable form."] };
    ides.push({ id: entry.id, kind: "ide", name: entry.name, ...found, ...mergeWithStore(store, "ide:" + entry.id, account) });
  }
  const clis = (
    await Promise.all(
      cliCatalog.map(async (entry) => {
        const file = await which(entry.bin);
        if (!file) return null;
        let account = entry.account ? readAccount(entry.id, entry.account) : { plan: null, period: null, limits: [], credits: null, freshness: null, notes: ["Account info is not read for this CLI."] };
        if (entry.id === "claude") {
          account.live = { enabled: !!store.prefs.claudeLive, available: true };
          if (store.prefs.claudeLive) {
            const live = await claudeLiveUsage();
            if (live.usage) {
              account.limits = claudeLimits(live.usage);
              account.credits = claudeCredits(live.usage);
              account.freshness = { source: "Anthropic (live)", at: live.at };
              account.notes = account.notes.filter((note) => !/Claude Code has not/.test(note));
            } else account.live.error = live.error;
          }
        }
        const merged = mergeWithStore(store, "cli:" + entry.id, account);
        trackLimits(store, "cli:" + entry.id, merged);
        return { id: entry.id, kind: "cli", name: entry.name, path: file, version: await versionOf(file), ...merged };
      }),
    )
  ).filter(Boolean);
  saveStore(storeFile, store);
  return { checkedAt: new Date().toISOString(), platform, ides, clis };
}
function setClaudeLive(storeFile, enabled) {
  const store = loadStore(storeFile);
  store.prefs.claudeLive = !!enabled;
  claudeLive = { at: 0, result: null };
  saveStore(storeFile, store);
  return { claudeLive: store.prefs.claudeLive };
}

module.exports = { aiAccounts, setClaudeLive, dashboards };
