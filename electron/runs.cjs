const { execFile, spawn } = require("node:child_process");
const { killTree } = require("./process-utils.cjs");
const { promisify } = require("node:util");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const run = promisify(execFile);
module.exports = {
  async recipeRun(projectId, script, taskId, onStarted) {
    if([...(this._routineActive?.values()||[])].some(r=>require('./source-ownership.cjs').overlaps(this,r.projectId,projectId)))throw Error('Finish or stop the running workflow first');
    const p = this.project(projectId);
    if (typeof script !== "string" || !/^[a-zA-Z0-9:_-]{1,80}$/.test(script))
      throw Error("Invalid recipe name");
    const scripts = this.projectScan(projectId).scripts;
    if (typeof scripts[script] !== "string")
      throw Error("Recipe not found in package.json");
    if (
      this.data.runs.some(
        (r) => r.projectId === projectId && r.status === "running",
      )
    )
      throw Error("A recipe is already running in this project");
    if (taskId) this.taskForProject(taskId, projectId);
    const record = {
      id: randomUUID(),
      projectId,
      taskId: taskId || null,
      type: "recipe",
      name: script,
      command: scripts[script],
      status: "running",
      model: false,
      startedAt: new Date().toISOString(),
      output: "",
    };
    this.data.runs.push(record);
    this.save();
    if (onStarted) onStarted(record);
    this._children ||= new Map();
    const limit = this.executionLimit("maxRecipes");
    if (this._children.size >= limit) {
      record.status = "failed";
      record.output = `Concurrent recipe limit (${limit})`;
      this.save();
      return record;
    }
    const isWin = process.platform === "win32";
    const child = spawn(
      isWin ? "cmd.exe" : "npm",
      isWin ? ["/d", "/s", "/c", `npm run ${script}`] : ["run", script],
      {
        cwd: p.path,
        windowsHide: true,
        detached: !isWin,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    record.pid = child.pid;
    this._children.set(record.id, child);
    let reason = null,
      total = 0;
    const finish = new Promise((resolve) => {
      const done = (code, error) => {
        if (record.finishedAt) return;
        clearTimeout(timer);
        this._children.delete(record.id);
        record.exitCode = code;
        record.status =
          reason === "cancelled"
            ? "cancelled"
            : code === 0 && !reason && !error
              ? "passed"
              : "failed";
        if (reason) record.output += "\n" + reason;
        if (error) record.output += "\n" + error.message;
        record.finishedAt = new Date().toISOString();
        this.save();
        resolve(record);
      };
      const append = (chunk) => {
        const text = chunk.toString();
        total += Buffer.byteLength(text);
        record.output = (record.output + text).slice(-100000);
        if (total > 2 * 1024 * 1024 && !reason) {
          reason = "Output limit exceeded";
          killTree(child.pid);
        }
      };
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", append);
      child.stderr.on("data", append);
      child.once("error", (e) => done(null, e));
      child.once("close", (code) => done(code));
      const timer = setTimeout(() => {
        reason = "Time limit exceeded";
        killTree(child.pid);
      }, 120000);
      child.arkeCancel = () => {
        reason = "cancelled";
        return killTree(child.pid);
      };
    });
    await finish;
    return record;
  },
  async cancelRun(id) {
    const child = this._children?.get(id);
    if (!child) throw Error("No running recipe found");
    await child.arkeCancel();
    return this.data;
  },
  async devWorktree(projectId, branch) {
    const p = this.project(projectId);
    if (
      typeof branch !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,60}$/.test(branch)
    )
      throw Error("The branch name must contain letters, digits, hyphens or underscores");
    const destination = path.join(
      path.dirname(this.file),
      "worktrees",
      randomUUID(),
    );
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    await run(
      "git",
      ["worktree", "add", "-b", "arkelab/" + branch, destination],
      { cwd: p.path, windowsHide: true, timeout: 60000 },
    );
    const linked = this.addProject(destination);
    linked.name = p.name + " / " + branch;
    linked.parentProjectId = p.id;
    linked.branch = "arkelab/" + branch;
    this.save();
    return linked;
  },
};
