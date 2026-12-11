const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { createHash } = require("node:crypto");
const run = promisify(execFile);
const hash = (text) => createHash("sha256").update(text).digest("hex");
async function git(s, args) {
  const folder = s.data.team?.path;
  if (!folder) throw Error("Link the team Git repository first");
  const hooks = path.join(path.dirname(s.file), "disabled-git-hooks");
  fs.mkdirSync(hooks, { recursive: true });
  const r = await run(
    "git",
    ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=" + hooks, ...args],
    { cwd: folder, windowsHide: true, timeout: 60000, maxBuffer: 2e6 },
  );
  return r.stdout;
}
module.exports = {
  async teamConnect(folder, branch = "main") {
    if (
      typeof branch !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,100}$/.test(branch) ||
      branch.includes("..")
    )
      throw Error("Invalid remote branch");
    const real = fs.realpathSync(folder);
    const result = await run("git", ["rev-parse", "--show-toplevel"], {
      cwd: real,
      windowsHide: true,
      timeout: 10000,
    });
    this.data.team = {
      path: fs.realpathSync(result.stdout.trim()),
      branch,
      lastFetched: null,
      remoteCommit: null,
    };
    return this.save();
  },
  async teamDownload() {
    await git(this, ["fetch", "origin"]);
    const ref = "origin/" + this.data.team.branch;
    const content = await git(this, ["show", ref + ":arkelab-catalog.json"]);
    if (Buffer.byteLength(content) > 2e6)
      throw Error("The catalog exceeds the 2MB limit");
    this.catalogPreview(JSON.parse(content));
    this.data.team.lastFetched = new Date().toISOString();
    this.data.team.remoteCommit = (await git(this, ["rev-parse", ref])).trim();
    return this.save();
  },
  teamPlan() {
    if (!this.data.team) throw Error("No team repository linked");
    const target = path.join(this.data.team.path, "arkelab-catalog.json");
    if (
      fs.existsSync(target) &&
      (fs.lstatSync(target).isSymbolicLink() || fs.statSync(target).size > 2e6)
    )
      throw Error("The catalog path or size is not safe");
    const previous = fs.existsSync(target)
      ? fs.readFileSync(target, "utf8")
      : null;
    const content = JSON.stringify(this.catalogExport(), null, 2);
    this._teamPlan = {
      hash: hash(content),
      previousHash: previous === null ? null : hash(previous),
      target,
      content,
    };
    return {
      file: "arkelab-catalog.json",
      previous,
      content,
      hash: this._teamPlan.hash,
      effects: [
        "Only the catalog file is written",
        "No commit/push and no hooks run",
        "Personal project mappings, task/usage/log and credential stores are not added; review the selected package contents separately",
      ],
    };
  },
  teamWrite(planHash) {
    const plan = this._teamPlan;
    if (
      !plan ||
      plan.hash !== planHash ||
      hash(JSON.stringify(this.catalogExport(), null, 2)) !== plan.hash
    )
      throw Error("The catalog plan changed; review it again");
    if (
      fs.existsSync(plan.target) &&
      (fs.lstatSync(plan.target).isSymbolicLink() ||
        fs.statSync(plan.target).size > 2e6)
    )
      throw Error("The catalog path or size changed");
    const current = fs.existsSync(plan.target)
      ? hash(fs.readFileSync(plan.target, "utf8"))
      : null;
    if (current !== plan.previousHash)
      throw Error("The team catalog file changed; compare again");
    const realParent = fs.realpathSync(path.dirname(plan.target));
    if (
      realParent !== fs.realpathSync(this.data.team.path) ||
      (fs.existsSync(plan.target) && fs.lstatSync(plan.target).isSymbolicLink())
    )
      throw Error("The catalog path is not safe");
    fs.writeFileSync(plan.target, plan.content, {
      flag: current === null ? "wx" : "w",
    });
    delete this._teamPlan;
    return this.save();
  },
};
