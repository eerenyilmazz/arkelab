// Agent tool policy (ADR-006): the AGT PreToolUse hook for Claude terminals that ArkeLab starts.
// The hook entry holds this machine's install path, so it lives in the personal
// .claude/settings.local.json (kept out of Git) and is written and removed only through the ai-tools
// plan/apply flow. Policy and audit paths reach the hook through the terminal environment,
// so nothing is written under the provider's global ~/.claude folder.
const fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process"),
  { pathToFileURL } = require("node:url");

const HOOK_FILE = "agent-policy-hook.mjs";
const LOCAL_FILE = ".claude/settings.local.json";
const MATCHER = "Bash|PowerShell|Edit|MultiEdit|Write|Read|WebFetch";

// The hook runs in its own Node process, which cannot read app.asar; a packaged app ships these
// files as extra resources next to arke-tools/cli.cjs.
function toolRoot() {
  return /[\\/]app\.asar[\\/]/.test(__dirname)
    ? path.join(process.resourcesPath, "arke-tools")
    : __dirname;
}
const hookPath = () => path.join(toolRoot(), HOOK_FILE);
const policyPath = () => path.join(toolRoot(), "agent-policy.json");
const auditModule = () =>
  path.join(toolRoot(), "..", "vendor", "agt-claude-code", "lib", "audit.mjs");
const hookCommand = () => `node "${hookPath().split(path.sep).join("/")}"`;

function auditPath(services, projectId) {
  if (typeof projectId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(projectId))
    throw Error("Invalid project");
  return path.join(
    services.privateRoot || path.dirname(services.file),
    "agent-policy",
    projectId + ".audit.json",
  );
}

// Terminal environment for a Claude session; empty for other providers or when the setting is off.
function env(services, projectId, provider) {
  if (provider !== "claude" || services.data.preferences.agentToolPolicy !== true) return {};
  return {
    AGT_CLAUDE_POLICY_PATH: policyPath(),
    AGT_CLAUDE_AUDIT_PATH: auditPath(services, projectId),
  };
}

// Hook groups ArkeLab added: a PreToolUse group whose only command runs agent-policy-hook.mjs.
// A group someone else edited to hold more commands is left alone. Scope "project" is the shared
// .claude/settings.json, where an earlier build wrote the entry; it is only ever cleaned up there.
function entries(services, projectId, scope = "local") {
  return services
    .aiToolsList(projectId, "claude", scope)
    .hooks.filter(
      (h) =>
        h.event === "PreToolUse" &&
        h.commands.length === 1 &&
        typeof h.commands[0] === "string" &&
        h.commands[0].includes(HOOK_FILE),
    );
}

function apply(services, plan) {
  services.aiToolsApply(plan.id, plan.hash);
}

const git = (cwd, args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();

// The local settings file must stay out of commits. In a Git project it is refused when tracked and,
// when not ignored yet, listed in the repository's own .git/info/exclude (never a committed .gitignore).
function keepOutOfGit(services, projectId) {
  const root = fs.realpathSync(services.project(projectId).path),
    file = LOCAL_FILE;
  try {
    if (git(root, ["rev-parse", "--is-inside-work-tree"]) !== "true") return;
  } catch {
    return; // Not a Git project (or no Git): nothing can commit the file.
  }
  if (git(root, ["ls-files", "--", file])) throw Error(file + " is tracked by Git; the agent tool policy was not added");
  try {
    git(root, ["check-ignore", "-q", "--", file]);
    return;
  } catch {
    /* Not ignored yet. */
  }
  const exclude = path.resolve(root, git(root, ["rev-parse", "--git-path", "info/exclude"]));
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  const before = fs.existsSync(exclude) ? fs.readFileSync(exclude, "utf8") : "";
  fs.writeFileSync(exclude, before + (before && !before.endsWith("\n") ? "\n" : "") + "/" + file + "\n");
}

// Brings the project's hook entry in line with the setting. Each change is its own plan/apply,
// so the usual fingerprint check and backup apply. Returns true when a file was written.
function sync(services, projectId, enabled) {
  const command = hookCommand();
  let changed = removeAll(services, projectId, "project");
  if (enabled) keepOutOfGit(services, projectId);
  for (let round = 0; round < 10; round++) {
    const rows = entries(services, projectId);
    const current = (r) => r.matcher === MATCHER && r.commands[0] === command;
    const keep = enabled ? rows.find(current) : null;
    const stale = rows.find((r) => r !== keep);
    if (!stale) {
      if (enabled && !keep) {
        apply(
          services,
          services.aiToolsPlan(projectId, {
            provider: "claude",
            kind: "hook",
            scope: "local",
            event: "PreToolUse",
            matcher: MATCHER,
            command,
          }),
        );
        changed = true;
      }
      return changed;
    }
    apply(
      services,
      services.aiToolsPlan(projectId, {
        provider: "claude",
        kind: "hook",
        scope: "local",
        event: "PreToolUse",
        remove: true,
        index: stale.index,
      }),
    );
    changed = true;
  }
  throw Error("The agent tool policy hook could not be updated");
}

// Removes every ArkeLab entry from one hook file, highest index first so earlier indexes stay valid.
function removeAll(services, projectId, scope) {
  const rows = entries(services, projectId, scope).sort((a, b) => b.index - a.index);
  for (const row of rows)
    apply(
      services,
      services.aiToolsPlan(projectId, {
        provider: "claude",
        kind: "hook",
        ...(scope === "local" ? { scope } : {}),
        event: "PreToolUse",
        remove: true,
        index: row.index,
      }),
    );
  return rows.length > 0;
}

// Removes the hook from every project that still has it, after the setting is turned off.
// A project that cannot be read now is cleaned up the next time a Claude terminal opens there.
function removeEverywhere(services) {
  const failed = [];
  for (const project of services.data.projects || [])
    try {
      sync(services, project.id, false);
    } catch {
      failed.push(project.id);
    }
  return failed;
}

// Decision counts for one project, read from its hash-chained AGT audit log.
async function stats(services, projectId) {
  const file = auditPath(services, projectId);
  let installed = false;
  try {
    installed = entries(services, projectId).length > 0;
  } catch {
    /* An unreadable settings file shows as not installed. */
  }
  const result = {
    enabled: services.data.preferences.agentToolPolicy === true,
    installed,
    allow: 0,
    ask: 0,
    deny: 0,
    total: 0,
    valid: true,
    since: null,
    until: null,
  };
  if (!fs.existsSync(file)) return result;
  const audit = await import(pathToFileURL(auditModule()).href);
  const { seamHash, entries: rows } = await audit.loadAuditFile(file);
  result.valid = audit.verifyAuditEntries(rows, seamHash);
  for (const row of rows) {
    if (typeof row?.action !== "string" || !row.action.startsWith("tool.")) continue;
    const key = row.decision === "review" ? "ask" : row.decision;
    if (key !== "allow" && key !== "ask" && key !== "deny") continue;
    result[key]++;
    result.total++;
    result.since ??= row.timestamp;
    result.until = row.timestamp;
  }
  return result;
}

module.exports = {
  HOOK_FILE,
  LOCAL_FILE,
  MATCHER,
  hookPath,
  policyPath,
  hookCommand,
  auditPath,
  env,
  sync,
  removeEverywhere,
  stats,
};
