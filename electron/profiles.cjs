const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { Services } = require("./services.cjs");
const { findSourceRoot } = require("./self-project.cjs");
function label(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 80)
    throw Error("Name must be 1–80 characters");
  return value.trim();
}
function atomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify(data, null, 2));
  fs.renameSync(file + ".tmp", file);
}
class Profiles {
  constructor(root, sourceRoot, workspaceRoot = null) {
    this.root = root;
    this.sourceRoot = sourceRoot;
    this.workspaceRoot = workspaceRoot;
    this.file = path.join(root, "profiles.json");
    this.registry = fs.existsSync(this.file)
      ? JSON.parse(fs.readFileSync(this.file, "utf8"))
      : {
          schema: 1,
          activeId: "default",
          profiles: [
            {
              id: "default",
              name: "Personal profile",
              createdAt: new Date().toISOString(),
            },
          ],
        };
    this.open(this.registry.activeId);
    atomic(this.file, this.registry);
  }
  open(id) {
    if (!this.registry.profiles.some((p) => p.id === id))
      throw Error("Profile not found");
    const file =
      id === "default"
        ? path.join(this.root, "state.json")
        : path.join(this.root, "profiles", id, "state.json");
    this.services = new Services(file);
    this.services.privateRoot = this.root;
    for (const session of this.services.data.agentSessions)
      session.status = "disconnected";
    for (const run of this.services.data.modelRuns)
      if (run.status === "running") run.status = "interrupted";
    for(const run of this.services.data.branchReviews||[])if(run.status==='running'){run.status='interrupted';run.error='The review was interrupted because the app closed';}
    for(const run of this.services.data.dailyBriefings||[])if(run.status==='running'){run.status='interrupted';run.error='The briefing was interrupted because the app closed';}
    for (const approval of this.services.data.approvals)
      if (["pending", "responding"].includes(approval.status))
        approval.status = "expired";
    for (const service of this.services.data.localServices)
      if (
        ["starting", "running", "stopping", "stop-failed"].includes(
          service.status,
        )
      ) {
        service.status = "interrupted";
        service.error =
          "The previous app process ended; a saved PID is not proof of liveness or ownership";
      }
    for (const r of this.services.data.runs)
      if (r.status === "running") r.status = "interrupted";
    for (const s of this.services.data.sessions)
      if (["running", "disconnected"].includes(s.status))
        s.status = "interrupted";
    for (const w of this.services.data.workflows)
      if (["running", "waiting-agent"].includes(w.status)) {
        w.status = "failed";
        w.events.push({
          at: new Date().toISOString(),
          type: "process-interrupted-manual-review-required",
        });
      }
    const savedSource=this.services.data.branchSourcePath;
    const relativeSource=savedSource&&path.relative(path.join(path.dirname(file),'worktrees'),savedSource);
    const externalRelative=savedSource&&this.workspaceRoot&&path.relative(this.workspaceRoot,savedSource);
    if(externalRelative&&!externalRelative.startsWith('..'+path.sep)&&externalRelative!=='..'&&!path.isAbsolute(externalRelative)&&findSourceRoot(savedSource)===savedSource)this.services.ensureSelfProject(savedSource);
    else if(relativeSource&&!relativeSource.startsWith('..'+path.sep)&&relativeSource!=='..'&&!path.isAbsolute(relativeSource)&&findSourceRoot(savedSource)===savedSource)
      this.services.ensureSelfProject(savedSource);
    else if (this.sourceRoot && findSourceRoot(this.sourceRoot) === this.sourceRoot)
      this.services.ensureSelfProject(this.sourceRoot);
    this.registry.activeId = id;
    atomic(this.file, this.registry);
    return this.services;
  }
  create(name) {
    const p = {
      id: randomUUID(),
      name: label(name),
      createdAt: new Date().toISOString(),
    };
    this.registry.profiles.push(p);
    atomic(this.file, this.registry);
    return p;
  }
  rename(id, name) {
    const p = this.registry.profiles.find((p) => p.id === id);
    if (!p) throw Error("Profile not found");
    p.name = label(name);
    atomic(this.file, this.registry);
  }
  state() {
    const { removedProjects, ...data } = this.services.data;
    const projects = this.services.visibleProjects();
    const projectIds = new Set(projects.map(project => project.id));
    const view = projects.length === data.projects.length ? data : Object.fromEntries(
      Object.entries(data).map(([key, value]) => [
        key, Array.isArray(value) ? value.filter(item => !item?.projectId || projectIds.has(item.projectId)) : value,
      ]),
    );
    return {
      ...view,
      projects,
      profile: this.registry.profiles.find(
        (p) => p.id === this.registry.activeId,
      ),
      profiles: this.registry.profiles,
    };
  }
  backup() {
    const { removedProjects, ...active } = this.services.data;
    const data = JSON.parse(JSON.stringify(active));
    data.sessions = [];
    data.localServices = [];
    data.agentSessions = [];
    data.approvals = [];
    data.fileTransactions = [];
    data.templateUpdates = [];
    data.runs = data.runs.map(({ output, ...r }) => r);
    data.integrations = [];
    data.scans = {};
    return {
      format: "arkelab-personal-backup",
      schema: 1,
      profileName: this.state().profile.name,
      createdAt: new Date().toISOString(),
      data,
    };
  }
  restore(snapshot) {
    if (
      snapshot?.format !== "arkelab-personal-backup" ||
      snapshot.schema !== 1 ||
      !snapshot.data ||
      ![2, 3].includes(snapshot.data.schema)
    )
      throw Error("Backup format not supported");
    for (const key of [
      "projects",
      "tasks",
      "sessions",
    ])
      if (
        !Array.isArray(snapshot.data[key]) ||
        snapshot.data[key].length > 10000
      )
        throw Error("Invalid backup record structure");
    const { removedProjects, ...active } = snapshot.data;
    const data = require("./backup-validation.cjs").validateBackup(
      JSON.parse(JSON.stringify(active)),
    );
    data.sessions = [];
    data.localServices = [];
    data.agentSessions = [];
    data.approvals = [];
    data.fileTransactions = [];
    data.templateUpdates = [];
    data.integrations = [];
    data.scans = {};
    data.runs = [];
    data.preferences = {
      ...data.preferences,
      agentTools: false,
      agentToolPermissions: [],
      sharedFilePackages: [],
      retention: { ...(data.preferences?.retention || {}), enabled: false },
    };
    data.workflows = (data.workflows || []).map((w) => ({
      ...w,
      automatic: false,
      status: ["running", "waiting-agent"].includes(w.status)
        ? "failed"
        : w.status,
      reviewToken: undefined,
    }));
    const p = this.create(
      label(snapshot.profileName || "Restored profile").slice(0, 60) +
        " (restored)",
    );
    atomic(path.join(this.root, "profiles", p.id, "state.json"), data);
    return p;
  }
}
module.exports = { Profiles, atomic, label };
