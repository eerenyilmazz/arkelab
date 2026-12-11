// Model-free workflow steps that talk to the app itself (board, services, checks, reports) instead of running a shell.
// Every step is deterministic: it reads local state or uses an existing, already-guarded app action.
const fs = require("node:fs");
const path = require("node:path");

const types = [
  "task-transition", "task-comment", "approval", "notify", "service-start", "service-stop",
  "check-preflight", "check-version", "check-conflicts", "cleanup-builds",
  "report-handoff", "report-usage", "report-team",
];
// Steps that read the Git repository; they need the project folder to be the repository root.
const needsGit = new Set(["check-preflight", "check-version", "check-conflicts", "report-handoff", "report-team"]);
// The board never moves to Done from a workflow: the person accepts the work.
const statuses = ["in_progress", "in_test", "in_review", "blocked"];
const builtins = new Set(["@branch", "@commit", "@workflow"]);
const taskKey = /^[A-Z][A-Z0-9]{1,9}-\d{1,6}$/;
const scriptName = /^[a-zA-Z0-9:_-]{1,80}$/;

// Fields a step may carry beyond `type`; `text` is the definition's variable-aware validator.
function normalize(step, text) {
  switch (step.type) {
    case "task-transition":
      // `to`, not `status`: a step's own `status` is its run state.
      if (!statuses.includes(step.to))
        throw Error("Task status (to) can only be in_progress, in_test, in_review or blocked; the user sets Done");
      return { task: text(step.task, 40), to: step.to };
    case "task-comment":
      return { task: text(step.task, 40), text: text(step.text, 1000) };
    case "approval":
      return { message: text(step.message, 300) };
    case "notify":
      return { text: text(step.text, 200) };
    case "service-start": {
      const out = { script: text(step.script, 80) };
      if (step.port !== undefined) {
        if (!Number.isInteger(step.port) || step.port < 1024 || step.port > 65535) throw Error("Port must be 1024–65535");
        out.port = step.port;
      }
      return out;
    }
    case "service-stop":
      return { script: text(step.script, 80) };
    case "cleanup-builds": {
      const keep = step.keep === undefined ? 2 : step.keep;
      if (!Number.isInteger(keep) || keep < 1 || keep > 5) throw Error("The number of builds to keep must be 1–5");
      return { keep };
    }
    default:
      return {};
  }
}
// Values are final here (variables resolved); reject anything that would make a later action unsafe.
function validateResolved(step) {
  if (["task-transition", "task-comment"].includes(step.type) && !taskKey.test(step.task)) throw Error("Invalid task key (e.g. ARKE-12)");
  if (["service-start", "service-stop"].includes(step.type) && !scriptName.test(step.script)) throw Error("Invalid service script name");
}
function compareVersions(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
// The Jira key (remote id or title prefix) wins over the local board key, which can number differently.
const taskLabel = (t) => String(t.remoteId || "").split(":").at(-1).match(taskKey)?.[0] || String(t.title || "").match(/^[A-Z][A-Z0-9]+-\d+/)?.[0] || t.key || "";
function findTask(services, projectId, key) {
  const mine = services.data.tasks.filter((t) => t.projectId === projectId);
  const task = mine.find((t) => String(t.remoteId || "").endsWith(":" + key)) || mine.find((t) => String(t.title || "").startsWith(key + " ")) || mine.find((t) => t.key === key);
  if (!task) throw Error(`${key} not found in this project`);
  return task;
}
const lines = () => {
  const list = [];
  return { list, ok: (text) => list.push("✓ " + text), bad: (text) => list.push("✗ " + text), note: (text) => list.push("• " + text) };
};

async function preflight(h) {
  const out = lines();
  let red = 0;
  const status = (await h.optional(["status", "--porcelain=v1"])) || "";
  const dirty = status.split("\n").filter(Boolean);
  if (dirty.length) { red++; out.bad(`The working tree is not clean (${dirty.length} changes)`); } else out.ok("Working tree clean");
  if (await h.optional(["rev-parse", "--verify", "refs/remotes/origin/main"])) {
    const [ahead, behind] = ((await h.optional(["rev-list", "--left-right", "--count", "HEAD...origin/main"])) || "0 0").split(/\s+/).map(Number);
    if (behind) { red++; out.bad(`origin/main’in ${behind} commits behind`); } else out.ok(`Up to date with origin/main (${ahead} commits ahead)`);
    if (await h.optional(["diff", "--name-only", "HEAD", "origin/main", "--", "package-lock.json"])) out.note("package-lock.json changed on main; npm ci is needed after updating");
  } else out.note("origin/main not found; run fetch first");
  const branch = await h.optional(["symbolic-ref", "--short", "HEAD"]);
  if (branch) out.ok("Branch: " + branch); else { red++; out.bad("Not on a branch (detached HEAD)"); }
  if (red) throw Error(out.list.join("\n"));
  return out.list.join("\n");
}
async function checkVersion(h) {
  const head = JSON.parse(await h.git(["show", "HEAD:package.json"])).version;
  const mainText = await h.optional(["show", "origin/main:package.json"]);
  if (!mainText) return "origin/main not found; could not compare versions";
  const main = JSON.parse(mainText).version;
  const ahead = Number(await h.git(["rev-list", "--count", "origin/main..HEAD"]));
  if (!ahead) return `No changes ahead of main (version ${head})`;
  if (compareVersions(head, main) > 0) return `Version bumped: ${main} → ${head}`;
  throw Error(`The package.json version (${head}) main’dekinden (${main}) is not greater; an update does not reach anyone without a version bump`);
}
async function checkConflicts(h) {
  if (!(await h.optional(["rev-parse", "--verify", "refs/remotes/origin/main"]))) return "origin/main not found; could not check for conflicts";
  try {
    await h.git(["merge-tree", "--write-tree", "--name-only", "--no-messages", "HEAD", "refs/remotes/origin/main"]);
    return "No conflicts when merging with main";
  } catch (error) {
    if (error.code !== 1) throw Error("The conflict check did not run (Git 2.38 or newer required): " + String(error.message).slice(0, 300));
    const files = String(error.stdout || "").split("\n").slice(1).map((l) => l.trim()).filter(Boolean);
    throw Error("Files conflicting with main:\n" + files.map((f) => "✗ " + f).join("\n"));
  }
}
async function handoff(services, record, h) {
  const project = services.project(record.projectId);
  const section = async (args, max = 40) => ((await h.optional(args)) || "").split("\n").slice(0, max).join("\n");
  const open = services.data.tasks.filter((t) => t.projectId === record.projectId && !["done", "cancelled"].includes(t.status)).slice(0, 15);
  const runs = (services.data.dailyRoutineRuns || []).filter((r) => r.projectId === record.projectId && r.id !== record.id).slice(-5).reverse();
  const text = [
    `# Handoff note · ${project.name || path.basename(project.path)}`,
    `Created: ${new Date().toISOString()}`,
    `Branch: ${(await h.optional(["symbolic-ref", "--short", "HEAD"])) || "-"} · Commit: ${(await h.optional(["log", "-1", "--pretty=%h %s"])) || "-"}`,
    "", "## Working tree", "```", (await section(["status", "--short", "--branch"])) || "clean", "```",
    "", "## Change summary (relative to HEAD)", "```", (await section(["diff", "--stat", "HEAD"])) || "no changes", "```",
    "", "## Son commit’ler", ...((await section(["log", "-5", "--pretty=- %h %s (%ar)"])).split("\n")),
    "", "## Open tasks", ...(open.length ? open.map((t) => `- ${taskLabel(t)} ${String(t.title || "").replace(/^[A-Z][A-Z0-9]+-\d+ · /, "")} · ${t.status}${t.assignee ? " · " + t.assignee : ""}`) : ["- none"]),
    "", "## Recent workflow runs", ...(runs.length ? runs.map((r) => `- ${r.name} · ${r.status} · ${r.startedAt}`) : ["- none"]),
    "",
  ].join("\n").slice(0, 12000);
  const dir = path.join(project.path, ".arkelab");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "handoff.md");
  fs.writeFileSync(file, text);
  // Keep the note out of Git status so it never counts as a project change nor gets committed.
  try {
    const exclude = path.resolve(project.path, await h.git(["rev-parse", "--git-path", "info/exclude"]));
    const current = fs.existsSync(exclude) ? fs.readFileSync(exclude, "utf8") : "";
    if (!/^\.arkelab\/?$/m.test(current)) {
      fs.mkdirSync(path.dirname(exclude), { recursive: true });
      fs.appendFileSync(exclude, (current && !current.endsWith("\n") ? "\n" : "") + ".arkelab/\n");
    }
  } catch { /* the note still exists; Git just shows it as untracked */ }
  return `Handoff note written: .arkelab/handoff.md (${text.length} characters). A new agent session can read it first.`;
}
function usageReport(services, projectId) {
  const now = Date.now(), windows = [["Last 24 hours", 24 * 3600000], ["Last 7 days", 7 * 24 * 3600000]];
  const rows = (services.data.usage || []).filter((u) => (!u.projectId || u.projectId === projectId) && u.at);
  const out = [];
  for (const [label, span] of windows) {
    const totals = new Map();
    for (const u of rows) {
      if (now - new Date(u.at).getTime() > span) continue;
      const key = `${u.provider || "?"} · ${u.model || "?"}`, row = totals.get(key) || { input: 0, output: 0, events: 0, unknown: 0 };
      row.events++;
      if (Number.isFinite(u.input) && Number.isFinite(u.output)) { row.input += u.input; row.output += u.output; } else row.unknown++;
      totals.set(key, row);
    }
    out.push(label + ":");
    if (!totals.size) out.push("  no records");
    for (const [key, row] of [...totals].sort((a, b) => b[1].input + b[1].output - (a[1].input + a[1].output)))
      out.push(`  ${key}: ${row.input.toLocaleString("en-US")} in · ${row.output.toLocaleString("en-US")} out · ${row.events} records${row.unknown ? ` (${row.unknown} unmeasured)` : ""}`);
  }
  return out.join("\n");
}
async function teamReport(h) {
  const main = await h.optional(["rev-parse", "--verify", "refs/remotes/origin/main"]);
  if (!main) return "origin/main not found; could not compute the team diff";
  const mine = new Set(((await h.optional(["diff", "--name-only", "origin/main...HEAD"])) || "").split("\n").filter(Boolean));
  const self = await h.optional(["symbolic-ref", "--short", "HEAD"]);
  const heads = ((await h.optional(["for-each-ref", "--format=%(refname:short)", "refs/remotes/origin"])) || "").split("\n").filter((n) => n && n !== "origin/HEAD" && n !== "origin/main" && n !== "origin/" + self);
  const out = [`My changes: ${mine.size} files (relative to origin/main)`];
  for (const name of heads) {
    const theirs = ((await h.optional(["diff", "--name-only", "origin/main..." + name])) || "").split("\n").filter(Boolean);
    const shared = theirs.filter((f) => mine.has(f));
    out.push(shared.length ? `✗ ${name}: ${shared.length} shared files → ${shared.slice(0, 8).join(", ")}${shared.length > 8 ? " …" : ""}` : `✓ ${name}: no shared files (${theirs.length} files changed)`);
  }
  if (!heads.length) out.push("No other profile branch to compare");
  return out.join("\n");
}
const fill = async (value, record, h) => {
  if (typeof value !== "string" || !value.includes("{{@")) return value;
  const get = async (name) => (name === "@workflow" ? record.name : name === "@branch" ? (await h.optional(["symbolic-ref", "--short", "HEAD"])) || "-" : (await h.optional(["rev-parse", "--short", "HEAD"])) || "-");
  let result = value;
  for (const name of builtins) if (result.includes("{{" + name + "}}")) result = result.split("{{" + name + "}}").join(await get(name));
  return result;
};

// Runs every step except `approval`, which the engine handles because it pauses the whole run.
async function run(services, record, step, h) {
  const app = services._routineApp || {};
  switch (step.type) {
    case "task-transition": {
      const task = findTask(services, record.projectId, step.task);
      if (!app.tasks) throw Error("No task connection");
      const result = await app.tasks().transition(record.projectId, task.id, { status: step.to }, "workflow (" + record.name + ")");
      if (result.completed === false) throw Error(result.message || "The task transition did not complete");
      return `${step.task} → ${step.to}${result.unchanged ? " (already in this state)" : ""}`;
    }
    case "task-comment": {
      const task = findTask(services, record.projectId, step.task);
      if (!app.tasks) throw Error("No task connection");
      await app.tasks().comment(record.projectId, task.id, await fill(step.text, record, h), "workflow (" + record.name + ")");
      return `${step.task} comment written on the task`;
    }
    case "notify":
      if (!app.notify) return "No notification connection; skipped";
      app.notify(record.name, await fill(step.text, record, h));
      return "Notification sent";
    case "service-start": {
      const plan = services.servicePlan(record.projectId, step.script, step.port);
      await services.serviceStart(plan.id, plan.hash);
      return `${step.script} service started${step.port ? " (port " + step.port + ")" : ""}`;
    }
    case "service-stop": {
      const service = services.data.localServices.find((r) => r.projectId === record.projectId && r.script === step.script && ["starting", "running"].includes(r.status));
      if (!service) return `${step.script} is not running; no service to stop`;
      await services.serviceStop(record.projectId, service.id);
      return `${step.script} service stopped`;
    }
    case "check-preflight": return preflight(h);
    case "check-version": return checkVersion(h);
    case "check-conflicts": return checkConflicts(h);
    case "cleanup-builds":
      if (!app.cleanupBuilds) throw Error("Update folder unknown");
      return app.cleanupBuilds(step.keep);
    case "report-handoff": return handoff(services, record, h);
    case "report-usage": return usageReport(services, record.projectId);
    case "report-team": return teamReport(h);
    default: throw Error("Unknown step: " + step.type);
  }
}
module.exports = { types, needsGit, statuses, builtins, normalize, validateResolved, run, compareVersions, usageReport };
