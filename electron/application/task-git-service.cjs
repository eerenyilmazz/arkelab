// @ts-check
// Board ↔ Git: cards find their commits and branches by issue key (ARKE-12), like Jira's development panel.
// Automation stays on safe signals: work referencing a card moves it into progress, and a referencing
// commit that reached the default branch sets the card's "merged" flag. Done still needs a person.
// Moved verbatim from task-git.cjs (ADR-007).
const { keysIn, cardKey, branchSlug, automationActor, startable, progressPath } = require("../domain/task-git.cjs");

class TaskGitService {
  /** `gitIn(cwd, args)` reads Git output; `switchBranch(projectId, action, branch)` runs the app's own Git action; `board` is the task board rules module. */
  constructor({ store, projects, gitIn, switchBranch, board, now = () => new Date().toISOString() }) {
    this.store = store;
    this.projects = projects;
    this.gitIn = gitIn;
    this.switchBranch = switchBranch;
    this.board = board;
    this.now = now;
  }

  // Walks only transitions the board allows (todo → ready → in_progress), recording each step.
  moveIntoProgress(task, actor) {
    const path = progressPath[task.status];
    if (!path) return false;
    for (const next of path) {
      this.board.assertTransition(task.status, next);
      this.board.recordHistory(task, actor, "status", task.status, next);
      task.status = next;
    }
    task.updatedAt = this.now();
    return true;
  }


  // writer: { comment(task, text), move(task, status) } supplied by the app so Jira cards go through Jira first.
  /** @param {string} projectId @param {{ writer?: { comment: Function, move: Function } }} [options] */
  async links(projectId, { writer } = {}) {
    const data = this.store.state();
    const project = this.projects.get(projectId);
    const cwd = project.path;
    const tasks = data.tasks.filter((t) => t.projectId === projectId && cardKey(t));
    const known = new Set(tasks.map((t) => cardKey(t).toUpperCase()));
    try {
      await this.gitIn(cwd, ["rev-parse", "--is-inside-work-tree"]);
    } catch {
      return { repository: false, byKey: {}, automation: project.gitAutomation !== false };
    }
    let currentBranch = null, defaultBranch = null;
    try {
      currentBranch = (await this.gitIn(cwd, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
    } catch {}
    const refs = (await this.gitIn(cwd, ["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes"]).catch(() => ""))
      .split("\n")
      .filter((name) => name && !/\/HEAD$/.test(name));
    try {
      defaultBranch = (await this.gitIn(cwd, ["rev-parse", "--abbrev-ref", "origin/HEAD"])).trim();
    } catch {
      defaultBranch = ["main", "master"].find((name) => refs.includes(name)) || null;
    }
    const merged = new Set(
      defaultBranch ? (await this.gitIn(cwd, ["rev-list", "-5000", defaultBranch]).catch(() => "")).split("\n").filter(Boolean) : [],
    );
    const byKey = {};
    const entry = (key) => (byKey[key] ||= { commits: [], branches: [], merged: false });
    const log = await this.gitIn(cwd, ["log", "--all", "-1500", "--format=%H%x09%h%x09%an%x09%aI%x09%s"]).catch(() => "");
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
          this.board.recordHistory(task, automationActor, "merged", task.merged ?? null, true);
          task.merged = true;
          task.updatedAt = this.now();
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
        if (fresh && startable.includes(task.status) && !link.merged) changed = this.moveIntoProgress(task, automationActor) || changed;
      }
    if (changed) this.store.save();
    return { repository: true, currentBranch, defaultBranch, byKey, changed, notes, automation: project.gitAutomation !== false };
  }

  /** @param {string} taskId @param {string} [name] @param {string | null} [actor] @param {{ writer?: { comment: Function } }} [options] */
  async startBranch(taskId, name, actor, { writer } = {}) {
    const data = this.store.state();
    const task = data.tasks.find((t) => t.id === taskId);
    if (!task) throw Error("Task not found");
    const key = cardKey(task);
    if (!key) throw Error("The card has no key");
    const branch = typeof name === "string" && name.trim() ? name.trim() : branchSlug(task);
    if (!keysIn(branch, new Set([key.toUpperCase()])).size) throw Error(`The branch name must contain the ${key} key; that is the only way the card recognizes the branch`);
    const cwd = this.projects.get(task.projectId).path;
    const current = (await this.gitIn(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]).catch(() => "")).trim();
    if (current !== branch) {
      // Unrelated uncommitted work would follow the switch into the task branch, so it has to be settled first.
      const dirty = (await this.gitIn(cwd, ["status", "--porcelain", "--untracked-files=no"]).catch(() => "")).trim();
      if (dirty) throw Error("There are uncommitted changes in the workspace; commit or stash them before switching to the " + key + " branch");
      const exists = await this.gitIn(cwd, ["rev-parse", "--verify", "--quiet", "refs/heads/" + branch]).then(() => true, () => false);
      await this.switchBranch(task.projectId, exists ? "switch" : "branch-create", branch);
    }
    // A Jira card's status moves through Jira transitions, not here.
    if (task.source !== "jira" && startable.includes(task.status)) this.moveIntoProgress(task, actor || null);
    this.store.save();
    if (writer) await writer.comment(task, "Work started · branch " + branch + (actor ? " · " + actor : "")).catch(() => {});
    return { branch, task, existed: current === branch };
  }

  setTaskSource(projectId, source) {
    if (!["local", "jira", "mixed"].includes(source)) throw Error("Invalid task source");
    this.projects.get(projectId).taskSource = source;
    return this.store.save();
  }

  setGitAutomation(projectId, enabled) {
    const project = this.projects.get(projectId);
    project.gitAutomation = !!enabled;
    return this.store.save();
  }
}

module.exports = { TaskGitService };
