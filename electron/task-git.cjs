// Board ↔ Git: cards find their commits and branches by issue key (ARKE-12), like Jira's development panel.
// Automation stays on safe signals: work referencing a card moves it into progress, and a referencing
// commit that reached the default branch sets the card's "merged" flag. Done still needs a person.
const { execFile } = require("node:child_process"),
  { promisify } = require("node:util");
const board = require("./task-board.cjs");
const run = promisify(execFile);
const keyPattern = /\b([A-Za-z][A-Za-z0-9]{0,9}-\d+)\b/g;
const automationActor = "git (automatic)";
const startable = ["todo", "triage", "ready", "blocked"];

async function gitText(cwd, args) {
  return (await run("git", ["-c", "core.quotepath=false", ...args], { cwd, windowsHide: true, timeout: 30000, maxBuffer: 4e6 })).stdout;
}
function keysIn(text, known) {
  const found = new Set();
  for (const [, key] of String(text).matchAll(keyPattern)) if (known.has(key.toUpperCase())) found.add(key.toUpperCase());
  return found;
}
// Walks only transitions the board allows (todo → ready → in_progress), recording each step.
function moveIntoProgress(task, actor) {
  const path = { todo: ["ready", "in_progress"], triage: ["ready", "in_progress"], ready: ["in_progress"], blocked: ["in_progress"] }[task.status];
  if (!path) return false;
  for (const next of path) {
    board.assertTransition(task.status, next);
    board.recordHistory(task, actor, "status", task.status, next);
    task.status = next;
  }
  task.updatedAt = new Date().toISOString();
  return true;
}
// Jira cards are found by their Jira issue key (PROJ-123); local cards by their board key.
function cardKey(task) {
  if (task?.source === "jira" && typeof task.remoteId === "string" && task.remoteId.includes(":"))
    return task.remoteId.slice(task.remoteId.indexOf(":") + 1);
  return typeof task?.key === "string" ? task.key : null;
}
function branchSlug(task) {
  const slug = String(task.localTitle || task.title || "")
    .replace(/^[A-Z][A-Z0-9_]*-\d+ · /, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return cardKey(task).toLowerCase() + (slug ? "-" + slug : "");
}

module.exports = {
  branchSlug,
  cardKey,
  // writer: { comment(task, text), move(task, status) } supplied by the app so Jira cards go through Jira first.
  async taskGitLinks(projectId, { writer } = {}) {
    const project = this.project(projectId);
    const cwd = project.path;
    const tasks = this.data.tasks.filter((t) => t.projectId === projectId && cardKey(t));
    const known = new Set(tasks.map((t) => cardKey(t).toUpperCase()));
    try {
      await gitText(cwd, ["rev-parse", "--is-inside-work-tree"]);
    } catch {
      return { repository: false, byKey: {}, automation: project.gitAutomation !== false };
    }
    let currentBranch = null, defaultBranch = null;
    try {
      currentBranch = (await gitText(cwd, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
    } catch {}
    const refs = (await gitText(cwd, ["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes"]).catch(() => ""))
      .split("\n")
      .filter((name) => name && !/\/HEAD$/.test(name));
    try {
      defaultBranch = (await gitText(cwd, ["rev-parse", "--abbrev-ref", "origin/HEAD"])).trim();
    } catch {
      defaultBranch = ["main", "master"].find((name) => refs.includes(name)) || null;
    }
    const merged = new Set(
      defaultBranch ? (await gitText(cwd, ["rev-list", "-5000", defaultBranch]).catch(() => "")).split("\n").filter(Boolean) : [],
    );
    const byKey = {};
    const entry = (key) => (byKey[key] ||= { commits: [], branches: [], merged: false });
    const log = await gitText(cwd, ["log", "--all", "-1500", "--format=%H%x09%h%x09%an%x09%aI%x09%s"]).catch(() => "");
    for (const line of log.split("\n").filter(Boolean)) {
      const [hash, shortHash, author, date, subject = ""] = line.split("\t");
      for (const key of keysIn(subject, known)) {
        const item = entry(key);
        if (item.commits.length < 30) item.commits.push({ hash, shortHash, author, date, subject, merged: merged.has(hash) });
        if (merged.has(hash)) item.merged = true;
      }
    }
    for (const name of refs) for (const key of keysIn(name, known)) entry(key).branches.push({ name, current: name === currentBranch });
    let changed = false;
    const notes = [];
    if (project.gitAutomation !== false)
      for (const task of tasks) {
        const link = byKey[cardKey(task).toUpperCase()];
        if (!link) continue;
        // Each new commit of the card is noted on it once (the SHA), oldest first, a few per pass.
        if (writer) {
          const posted = new Set(task.gitPosted || []);
          const fresh = link.commits.filter((c) => !posted.has(c.hash) && (!task.createdAt || c.date >= task.createdAt)).reverse().slice(0, 5);
          for (const commit of fresh) {
            try {
              await writer.comment(task, "Commit " + commit.shortHash + " · " + commit.subject + (commit.merged ? " (on the main branch)" : ""));
              task.gitPosted = [...(task.gitPosted || []), commit.hash].slice(-200);
              changed = true;
            } catch (error) {
              notes.push(cardKey(task) + ": could not write the commit comment (" + error.message + ")");
              break;
            }
          }
        }
        if (link.merged && task.merged !== true) {
          board.recordHistory(task, automationActor, "merged", task.merged ?? null, true);
          task.merged = true;
          task.updatedAt = new Date().toISOString();
          changed = true;
          // Work that reached the default branch goes to review; Done stays a person's call.
          if (writer && ["in_progress", "in_test"].includes(task.status)) {
            try {
              await writer.move(task, "in_review");
            } catch (error) {
              notes.push(cardKey(task) + ": could not move to review (" + error.message + ")");
            }
          }
        }
        // Jira owns a Jira card's status; only the local merged flag is set for it.
        if (task.source === "jira") continue;
        // Only work newer than the card counts as a start signal, so old history never drags cards along.
        const fresh =
          link.branches.length || link.commits.some((commit) => !task.createdAt || commit.date >= task.createdAt);
        if (fresh && startable.includes(task.status) && !link.merged) changed = moveIntoProgress(task, automationActor) || changed;
      }
    if (changed) this.save();
    return { repository: true, currentBranch, defaultBranch, byKey, changed, notes, automation: project.gitAutomation !== false };
  },
  async taskStartBranch(taskId, name, actor, { writer } = {}) {
    const task = this.data.tasks.find((t) => t.id === taskId);
    if (!task) throw Error("Task not found");
    const key = cardKey(task);
    if (!key) throw Error("The card has no key");
    const branch = typeof name === "string" && name.trim() ? name.trim() : branchSlug(task);
    if (!keysIn(branch, new Set([key.toUpperCase()])).size) throw Error(`The branch name must contain the ${key} key; that is the only way the card recognizes the branch`);
    const cwd = this.project(task.projectId).path;
    const current = (await gitText(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]).catch(() => "")).trim();
    if (current !== branch) {
      // Unrelated uncommitted work would follow the switch into the task branch, so it has to be settled first.
      const dirty = (await gitText(cwd, ["status", "--porcelain", "--untracked-files=no"]).catch(() => "")).trim();
      if (dirty) throw Error("There are uncommitted changes in the workspace; commit or stash them before switching to the " + key + " branch");
      const exists = await gitText(cwd, ["rev-parse", "--verify", "--quiet", "refs/heads/" + branch]).then(() => true, () => false);
      await this.git(task.projectId, exists ? "switch" : "branch-create", branch);
    }
    // A Jira card's status moves through Jira transitions, not here.
    if (task.source !== "jira" && startable.includes(task.status)) moveIntoProgress(task, actor || null);
    this.save();
    if (writer) await writer.comment(task, "Work started · branch " + branch + (actor ? " · " + actor : "")).catch(() => {});
    return { branch, task, existed: current === branch };
  },
  setTaskSource(projectId, source) {
    if (!["local", "jira", "mixed"].includes(source)) throw Error("Invalid task source");
    this.project(projectId).taskSource = source;
    return this.save();
  },
  setGitAutomation(projectId, enabled) {
    const project = this.project(projectId);
    project.gitAutomation = !!enabled;
    return this.save();
  },
};
