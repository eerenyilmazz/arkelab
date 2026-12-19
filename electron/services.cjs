const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { normalizeTerminalPreferences } = require("./terminal-settings.cjs");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const exec = promisify(execFile);
const board = require("./task-board.cjs");
const columns = board.columns;
// Studios and workspaces were removed: tools turned on in parent scopes move to global, notes move to the related projects; shared layout records are deleted.
function dropStudios(data) {
  const old = data.studios || data.workspaces || (data.projects || []).some((p) => "workspaceId" in p);
  if (!old) return false;
  const notes = (data.scopeNotes ||= {});
  const parents = (project) => {
    const workspace = (data.workspaces || []).find((w) => w.id === project.workspaceId);
    return [notes["studio:" + workspace?.studioId], notes["workspace:" + workspace?.id]].filter((n) => n?.purpose || n?.rules);
  };
  for (const project of data.projects || []) {
    const parts = parents(project);
    if (parts.length) {
      const own = (notes["project:" + project.id] ||= { purpose: "", rules: "" });
      own.rules = [own.rules, ...parts.map((n) => [n.purpose, n.rules].filter(Boolean).join("\n"))].filter(Boolean).join("\n").slice(0, 6000);
    }
    delete project.workspaceId;
  }
  for (const [key, note] of Object.entries(notes)) {
    if (!/^(studio|workspace):/.test(key)) continue;
    const global = (notes["global:arkelab"] ||= { purpose: "", rules: "" });
    for (const [tool, state] of Object.entries(note.tools || {})) if (state === "on") (global.tools ||= {})[tool] ??= "on";
    for (const def of note.toolDefs || []) {
      global.toolDefs ||= [];
      if (!global.toolDefs.some((d) => d.manifest.id === def.manifest.id && d.manifest.author === def.manifest.author)) global.toolDefs.push(def);
    }
    delete notes[key];
  }
  for (const key of ["studios", "workspaces", "sharedLayoutBase", "profileLayoutHidden", "profileLayoutPrivateIds", "sharedProjectNotes", "projectNotesPending", "sharedReuseBase", "sharedReusePending", "reuseWorkspaceBindings"]) delete data[key];
  for (const item of data.nexusItems || []) if (String(item.board).startsWith("workspace:")) item.board = "all";
  for (const key of Object.keys(data.nexusLayouts || {})) if (key.startsWith("workspace:")) delete data.nexusLayouts[key];
  const layouts = data.preferences?.layouts;
  if (layouts) {
    const keep = layouts.default ?? layouts.development ?? Object.values(layouts)[0];
    for (const key of Object.keys(layouts)) delete layouts[key];
    if (keep) layouts.default = keep;
  }
  return true;
}
class Services {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.data = fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, "utf8"))
      : {
          schema: 1,
          projects: [],
          tasks: [],
          sprints: [],
          sessions: [],
        };
    if (![1, 2, 3].includes(this.data.schema))
      throw Error("This data store belongs to a newer ArkeLab version");
    if (
      this.data.schema === 1 &&
      fs.existsSync(file) &&
      !fs.existsSync(file + ".pre-v2.json")
    )
      fs.copyFileSync(file, file + ".pre-v2.json", fs.constants.COPYFILE_EXCL);
    if (
      this.data.schema < 3 &&
      fs.existsSync(file) &&
      !fs.existsSync(file + ".pre-v3.json")
    )
      fs.copyFileSync(file, file + ".pre-v3.json", fs.constants.COPYFILE_EXCL);
    this.data.schema = 3;
    dropStudios(this.data);
    for (const [key, value] of Object.entries({
      preferences: { inspector: false, defaultProvider: "shell" },
      scans: {},
      packages: [],
      runs: [],
      decisions: [],
      usage: [],
      catalogBase: {},
      catalogBaseSnapshots: {},
      catalogOverrides: {},
      incoming: [],
      integrations: [],
      workflows: [],
      localServices: [],
      agentSessions: [],
      approvals: [],
      fileTransactions: [],
      filePackages: [],
      storageHistory: [],
      taskAliases: {},
      taskLinkHistory: [],
      modelEndpoints: [],
      modelRuns: [],
      dailyRoutines: [],
      dailyRoutineRuns: [],
      sprints: [],
    })) {
      if (this.data[key] === undefined) this.data[key] = value;
    }
    require('./company-system.cjs').catalog(this);
    if (board.migrateTasks(this.data.tasks) && fs.existsSync(file)) this.save();
    for(const run of this.data.dailyRoutineRuns)if(['running','cancelling','waiting'].includes(run.status)){run.status='interrupted';run.error='The app reopened; operations with uncertain results were not retried automatically.';run.finishedAt=new Date().toISOString();for(const step of run.steps)if(step.status==='running')step.status='interrupted';}
  }
  save() {
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
    return this.data;
  }
  checkProjectFolder(folder) {
    if (!this.privateRoot) return;
    const inside = relative => !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep);
    const relative = path.relative(fs.realpathSync(this.privateRoot), folder);
    const own = path.relative(path.join(fs.realpathSync(path.dirname(this.file)), "worktrees"), folder);
    const area = relative.split(path.sep)[0].toLowerCase();
    if (inside(relative) && !inside(own) && (!relative || ["profiles", "worktrees", "credentials", "app-updates", "tailnet"].includes(area)))
      throw Error("This folder does not belong to the active profile's project area");
  }
  visibleProjects() {
    return this.data.projects.filter(project => {
      try {
        this.checkGithubTeamAccess(project);
        this.checkProjectFolder(fs.existsSync(project.path) ? fs.realpathSync(project.path) : project.path);
        return true;
      } catch {
        return false;
      }
    });
  }
  githubTeamProjectAllowed(project) {
    const access = this.githubTeamAccess;
    return !project?.github?.organizationManaged || (!!access && access.repoId === project.github.id && access.expiresAt > Date.now());
  }
  checkGithubTeamAccess(project) {
    if (!this.githubTeamProjectAllowed(project)) throw Error("Organization repository access must be verified again");
  }
  project(id) {
    const p = this.data.projects.find((p) => p.id === id);
    if (!p) throw Error("Project not found");
    this.checkGithubTeamAccess(p);
    let actual;
    try {
      actual = fs.realpathSync(p.path);
    } catch {
      throw Error(
        "Project folder not found; relink the folder",
      );
    }
    this.checkProjectFolder(actual);
    if (
      (process.platform === "win32" ? actual.toLowerCase() : actual) !==
      (process.platform === "win32" ? p.path.toLowerCase() : p.path)
    )
      throw Error(
        "The project root turned into a different link; verify the folder again",
      );
    return p;
  }
  relinkProject(id, folder) {
    const p = this.data.projects.find((p) => p.id === id);
    if (!p) throw Error("Project not found");
    const overlaps = (other) =>
      require("./source-ownership.cjs").overlaps(this, id, other);
    if (
      this.data.sessions.some(
        (s) =>
          ["running", "disconnected"].includes(s.status) &&
          overlaps(s.projectId),
      ) ||
      this.data.runs.some(
        (r) => r.status === "running" && overlaps(r.projectId),
      ) ||
      [...(this._agents?.clients.values() || [])].some((c) =>
        overlaps(c.record.projectId),
      ) ||
      [...(this._agents?.starting || [])].some(overlaps) ||
      this.data.localServices.some(
        (r) => this._serviceChildren?.has(r.id) && overlaps(r.projectId),
      )
    )
      throw Error(
        "Stop the related live terminals, agents, recipes and services before relinking the source",
      );
    const real = fs.realpathSync(folder);
    this.checkProjectFolder(real);
    if (!fs.statSync(real).isDirectory()) throw Error("Choose a project folder");
    if (
      this.data.projects.some(
        (other) =>
          other.id !== id &&
          (process.platform === "win32"
            ? other.path.toLowerCase() === real.toLowerCase()
            : other.path === real),
      )
    )
      throw Error("This folder is linked to another project record");
    if (
      p.kind === "arkelab-source" &&
      require("./self-project.cjs").findSourceRoot(real) !== real
    )
      throw Error("Choose the real source project for ArkeLab");
    p.path = real;
    delete this.data.scans[id];
    return this.save();
  }
  // Unregister the project without touching its files or discarding its records.
  removeProject(id) {
    const project = this.data.projects.find(item => item.id === id);
    if (!project) throw Error("Project not found");
    if (project.kind === "arkelab-source") throw Error("The ArkeLab source project cannot be removed");
    this.checkGithubTeamAccess(project);
    const belongs = item => item?.projectId === id;
    if (
      this.data.sessions.some(item => belongs(item) && ["running", "disconnected"].includes(item.status)) ||
      this.data.runs.some(item => belongs(item) && item.status === "running") ||
      this.data.localServices.some(item => belongs(item) && this._serviceChildren?.has(item.id)) ||
      [...(this._serviceStarting?.values() || [])].some(belongs) ||
      [...(this._agents?.clients.values() || [])].some(client => belongs(client.record)) ||
      this._agents?.starting.has(id) || this._routineStarting?.has(id) ||
      [...(this._routineActive?.values() || [])].some(belongs)
    ) throw Error("Stop this project's open terminals, agents, workflows and services first");

    const original = this.data;
    const records = {};
    const updated = { ...original, projects: original.projects.filter(item => item.id !== id) };
    for (const [key, items] of Object.entries(original)) {
      if (!Array.isArray(items) || key === "projects") continue;
      const own = items.filter(belongs);
      if (!own.length) continue;
      records[key] = own;
      updated[key] = items.filter(item => !belongs(item));
    }
    const tools = original.projectTools?.[id];
    const team = original.company?.projectTeams?.[id];
    if (original.scans?.[id]) {
      updated.scans = { ...original.scans };
      delete updated.scans[id];
    }
    if (tools) {
      updated.projectTools = { ...original.projectTools };
      delete updated.projectTools[id];
    }
    if (team) {
      updated.company = { ...original.company, projectTeams: { ...original.company.projectTeams } };
      delete updated.company.projectTeams[id];
    }
    updated.removedProjects = { ...original.removedProjects, [id]: { project, records, tools, team } };
    this.data = updated;
    try { return this.save(); }
    catch (error) { this.data = original; throw error; }
  }
  ensureSelfProject(folder) {
    const real = fs.realpathSync(folder);
    let project = this.data.projects.find((p) => p.kind === "arkelab-source");
    if (!project)
      project = this.data.projects.find((p) =>
        process.platform === "win32"
          ? p.path.toLowerCase() === real.toLowerCase()
          : p.path === real,
      );
    if (!project) {
      project = { id: "arkelab-source", createdAt: new Date().toISOString() };
      this.data.projects.unshift(project);
    }
    Object.assign(project, {
      name: "ArkeLab",
      path: real,
      kind: "arkelab-source",
      taskSource: ["local", "jira", "mixed"].includes(project.taskSource)
        ? project.taskSource
        : "local",
    });
    const company = require('./company-system.cjs').catalog(this);
    company.projectTeams[project.id] ||= { projectId: project.id, templateIds: ['desktop-product'], roleIds: ['project-manager', 'decision-maker', 'frontend-developer', 'backend-developer', 'qa-security', 'code-reviewer', 'security-reviewer'], addonIds: [], notes: 'ArkeLab is the source project developed from within itself. The existing task, worktree and test rules apply.' };
    if (!company.selfRoleVersion) {
      for (const id of ['code-reviewer', 'security-reviewer']) if (!company.projectTeams[project.id].roleIds.includes(id)) company.projectTeams[project.id].roleIds.push(id);
      company.selfRoleVersion = 1;
    }
    this.save();
    return project;
  }
  addProject(folder) {
    const real = fs.realpathSync(folder);
    this.checkProjectFolder(real);
    if (!fs.statSync(real).isDirectory()) throw Error("Choose a folder");
    const existing = this.data.projects.find((p) =>
      process.platform === "win32"
        ? p.path.toLowerCase() === real.toLowerCase()
        : p.path === real,
    );
    if (existing) return existing;
    const saved = Object.values(this.data.removedProjects || {}).find(({ project }) =>
      process.platform === "win32" ? project.path.toLowerCase() === real.toLowerCase() : project.path === real,
    );
    if (saved) {
      const original = this.data;
      const removedProjects = { ...original.removedProjects };
      delete removedProjects[saved.project.id];
      const updated = { ...original, removedProjects, projects: [...original.projects, saved.project] };
      for (const [key, items] of Object.entries(saved.records)) {
        const current = original[key];
        if (Array.isArray(current)) updated[key] = [...current, ...items];
      }
      if (saved.tools) updated.projectTools = { ...original.projectTools, [saved.project.id]: saved.tools };
      if (saved.team) updated.company = {
        ...original.company, projectTeams: { ...original.company?.projectTeams, [saved.project.id]: saved.team },
      };
      this.data = updated;
      try { this.save(); }
      catch (error) { this.data = original; throw error; }
      return saved.project;
    }
    const p = {
      id: randomUUID(),
      name: path.basename(real),
      path: real,
      createdAt: new Date().toISOString(),
    };
    this.data.projects.push(p);
    this.save();
    return p;
  }
  addTask(projectId, title, fields = {}, actor = null) {
    const project = this.project(projectId);
    if (typeof title !== "string" || !title.trim() || title.length > 300)
      throw Error("Task title must be 1–300 characters");
    if (fields.sprintId) fields = { ...fields, sprintName: this.sprintForProject(fields.sprintId, projectId).name };
    const task = board.buildTask(projectId, title, fields, this.data.tasks, project, actor);
    const number = Number(String(task.key).split("-").at(-1));
    if (Number.isInteger(number) && number > (project.lastIssueNumber || 0)) project.lastIssueNumber = number;
    this.data.tasks.push(task);
    return this.save();
  }
  deleteTask(id) {
    const index = this.data.tasks.findIndex((task) => task.id === id);
    if (index < 0) throw Error("Task not found");
    if (this.data.tasks[index].source === "jira") throw Error("A Jira card is deleted in Jira; ArkeLab only deletes local tasks");
    if (this.data.sessions.some((s) => s.taskId === id && s.status === "running")) throw Error("An open terminal is linked to this task; close the terminal first");
    this.data.tasks.splice(index, 1);
    for (const task of this.data.tasks) if (Array.isArray(task.links)) task.links = task.links.filter((link) => link.taskId !== id);
    return this.save();
  }
  sprintForProject(id, projectId) {
    const sprint = (this.data.sprints ||= []).find((item) => item.id === id);
    if (!sprint || (projectId && sprint.projectId !== projectId)) throw Error("Sprint not found");
    return sprint;
  }
  createSprint(projectId, fields = {}) {
    this.project(projectId);
    const values = board.normalizeSprint(fields, { creating: true });
    (this.data.sprints ||= []).push({ id: require("node:crypto").randomUUID(), projectId, status: "planned", goal: null, startAt: null, endAt: null, ...values, createdAt: new Date().toISOString() });
    return this.save();
  }
  updateSprint(id, fields = {}) {
    const sprint = this.sprintForProject(id);
    Object.assign(sprint, board.normalizeSprint(fields));
    for (const task of this.data.tasks) if (task.sprintId === id) task.sprintName = sprint.name;
    return this.save();
  }
  startSprint(id) {
    const sprint = this.sprintForProject(id);
    if (sprint.status !== "planned") throw Error("Only a planned sprint can be started");
    if (this.data.sprints.some((item) => item.projectId === sprint.projectId && item.status === "active")) throw Error("This project already has an active sprint; complete it first");
    sprint.status = "active";
    sprint.startAt ||= new Date().toISOString();
    return this.save();
  }
  // Unfinished work leaves a completed sprint for the backlog or the chosen next sprint, as in Jira.
  completeSprint(id, moveTo = null, actor = null) {
    const sprint = this.sprintForProject(id);
    if (sprint.status !== "active") throw Error("Only the active sprint can be completed");
    const target = moveTo ? this.sprintForProject(moveTo, sprint.projectId) : null;
    if (target && target.status === "completed") throw Error("Work cannot be moved to a completed sprint");
    for (const task of this.data.tasks) {
      if (task.sprintId !== id || ["done", "cancelled"].includes(task.status)) continue;
      board.recordHistory(task, actor, "sprintId", sprint.name, target?.name || null);
      task.sprintId = target?.id || null;
      task.sprintName = target?.name || null;
      task.updatedAt = new Date().toISOString();
    }
    sprint.status = "completed";
    sprint.completedAt = new Date().toISOString();
    sprint.endAt ||= sprint.completedAt;
    return this.save();
  }
  deleteSprint(id) {
    const sprint = this.sprintForProject(id);
    if (sprint.status === "active") throw Error("The active sprint cannot be deleted; complete it first");
    for (const task of this.data.tasks) if (task.sprintId === id) { task.sprintId = null; task.sprintName = null; }
    this.data.sprints = this.data.sprints.filter((item) => item.id !== id);
    return this.save();
  }
  moveTask(id, status, actor = null) {
    const t = this.data.tasks.find((task) => task.id === id);
    if (!t) throw Error("Task not found");
    if (t.source === "jira")
      throw Error(
        "A Jira card's status is managed by the remote source; use Jira sync first",
      );
    if (!board.columns.includes(status) && !Object.hasOwn(board.legacyStatusMap, status))
      throw Error("Invalid status");
    const next = board.migrateStatus(status);
    board.assertTransition(t.status, next);
    board.assertDoDForDone(t, next);
    if (t.status !== next) board.recordHistory(t, actor, "status", t.status, next);
    t.status = next;
    t.updatedAt = new Date().toISOString();
    return this.save();
  }
  updateTask(id, changes, actor = null) {
    const t = this.data.tasks.find((task) => task.id === id);
    if (!t) throw Error("Task not found");
    if (changes && typeof changes === "object" && changes.title !== undefined) {
      if (typeof changes.title !== "string" || !changes.title.trim() || changes.title.length > 300) throw Error("Task title must be 1–300 characters");
      if (t.source === "jira") throw Error("A Jira card's title is changed in Jira");
    }
    // Only a newly chosen sprint must exist; a card's legacy/Jira sprint id keeps saving.
    if (changes?.sprintId && changes.sprintId !== t.sprintId) {
      const sprint = this.sprintForProject(changes.sprintId, t.projectId);
      changes = { ...changes, sprintName: sprint.name };
    } else if (changes?.sprintId === null) changes = { ...changes, sprintName: null };
    const before = board.snapshotForHistory(t);
    const { title, ...rest } = changes || {};
    board.applyTaskUpdate(t, rest);
    if (title !== undefined) t.title = title.trim();
    board.recordChanges(t, before, actor);
    return this.save();
  }
  addTaskComment(id, text, author) {
    const t = this.data.tasks.find((task) => task.id === id);
    if (!t) throw Error("Task not found");
    const comment = board.addComment(t, text, author);
    board.recordHistory(t, author, "comment", null, comment.text.slice(0, 120));
    this.save();
    return comment;
  }
  taskForProject(taskId, projectId) {
    const aliasVisited = new Set();
    while (Object.hasOwn(this.data.taskAliases, taskId)) {
      if (aliasVisited.has(taskId)) throw Error("Task ID mapping cycle");
      aliasVisited.add(taskId);
      taskId = this.data.taskAliases[taskId];
    }
    let task = this.data.tasks.find((t) => t.id === taskId);
    let project = this.project(projectId);
    // Agents and people quote the board number (ARKE-42); resolve it to the card within this project chain.
    if (!task && /^[A-Z][A-Z0-9]*-\d+$/.test(String(taskId))) {
      const chain = new Set();
      for (let p = project; p && !chain.has(p.id); p = this.data.projects.find((x) => x.id === p.parentProjectId)) chain.add(p.id);
      task = this.data.tasks.find((t) => t.key === taskId && chain.has(t.projectId));
    }
    const visited = new Set();
    while (project && !visited.has(project.id)) {
      if (task?.projectId === project.id) return task;
      visited.add(project.id);
      project = this.data.projects.find(
        (p) => p.id === project.parentProjectId,
      );
    }
    throw Error("The task does not belong to this project or its parent source project");
  }
  // Project name and purpose/rule note; since studios and workspaces were removed, only the project is edited.
  organization(type, action, values) {
    if (type !== "project") throw Error("Invalid organization type");
    const name = values.name;
    if(values.purpose!==undefined)require('./scope-notes.cjs').validate({purpose:values.purpose,rules:values.rules||''});
    if(values.rules!==undefined)require('./scope-notes.cjs').validate({purpose:values.purpose||'',rules:values.rules});
    if (typeof name !== "string" || !name.trim() || name.length > 80)
      throw Error("Name must be 1–80 characters");
    const entity = this.data.projects.find((e) => e.id === values.id);
    if (!entity) throw Error("Record not found");
    entity.name = name.trim();
    if(values.purpose!==undefined){this.data.scopeNotes||={};this.data.scopeNotes[type+':'+entity.id]={purpose:values.purpose.trim(),rules:values.rules??this.data.scopeNotes[type+':'+entity.id]?.rules??''};}
    return this.save();
  }
  preferences(values) {
    if (
      values.sharedFilePackages !== undefined &&
      (!Array.isArray(values.sharedFilePackages) ||
        values.sharedFilePackages.length > 100 ||
        values.sharedFilePackages.some(
          (key) =>
            !this.data.filePackages.some((p) => p.id + "@" + p.version === key),
        ))
    )
      throw Error("Invalid file package version to share");
    if (
      values.agentToolPermissions !== undefined &&
      (!Array.isArray(values.agentToolPermissions) ||
        values.agentToolPermissions.some(
          (v) => !["git-read", "recipes", "packages", "development", "team"].includes(v),
        ))
    )
      throw Error("Invalid tool permission group");
    if (
      values.defaultProvider !== undefined &&
      !["shell", "claude", "codex"].includes(values.defaultProvider)
    )
      throw Error("Invalid default provider");
    if (
      values.keepTerminalsOnClose !== undefined &&
      typeof values.keepTerminalsOnClose !== "boolean"
    )
      throw Error("Invalid process preference");
    if (
      values.agentTools !== undefined &&
      typeof values.agentTools !== "boolean"
    )
      throw Error("Invalid agent tool preference");
    if (
      values.agentToolPolicy !== undefined &&
      typeof values.agentToolPolicy !== "boolean"
    )
      throw Error("Invalid agent tool policy preference");
    if (
      values.terminalSplit !== undefined &&
      typeof values.terminalSplit !== "boolean"
    )
      throw Error("Invalid terminal layout");
    const terminal = values.terminal === undefined ? undefined : normalizeTerminalPreferences(values.terminal, this.data.preferences.terminal);
    if (values.teamRoles !== undefined && typeof values.teamRoles !== "boolean")
      throw Error("Invalid team roles preference");
    if (
      values.sidebarCollapsed !== undefined &&
      typeof values.sidebarCollapsed !== "boolean"
    )
      throw Error("Invalid sidebar preference");
    for (const key of [
      "inspector",
      "defaultProvider",
      "keepTerminalsOnClose",
      "agentTools",
      "agentToolPermissions",
      "agentToolPolicy",
      "sharedFilePackages",
      "terminalSplit",
      "sidebarCollapsed",
      "teamRoles",
    ])
      if (values[key] !== undefined) this.data.preferences[key] = values[key];
    if (terminal !== undefined) this.data.preferences.terminal = terminal;
    // Turning the agent tool policy off removes ArkeLab's hook entry through the same plan/apply flow.
    if (values.agentToolPolicy === false)
      require("./agent-policy.cjs").removeEverywhere(this);
    return this.save();
  }
  async git(id, action, value) {
    const cwd = this.project(id).path;
    if (
      ["switch", "branch-create"].includes(action) &&
      (typeof value !== "string" ||
        !/^(?!-)(?!.*(?:\.\.|\/\/|@\{|[~^:?*\[\\\s]))[A-Za-z0-9._/-]+(?<![./])$/.test(value))
    )
      throw Error("Invalid Git branch name");
    if (action === "switch") {
      const list = (await exec("git", ["worktree", "list", "--porcelain"], { cwd, windowsHide: true })).stdout;
      const holder = list.split("\n\n").find((block) => block.split("\n").includes("branch refs/heads/" + value));
      const folder = holder?.match(/^worktree (.+)$/m)?.[1];
      const real = (dir) => { try { return fs.realpathSync(dir); } catch { return path.resolve(dir); } };
      if (folder && real(folder) !== real(cwd))
        throw Error(`'${value}' branch is checked out in another working tree (${folder}). Git does not allow the same branch in two places; work in that folder or create a new branch.`);
    }
    const commands = {
      status: ["status", "--short", "--branch"],
      diff: ["diff", "--no-ext-diff", "--no-textconv"],
      staged: ["diff", "--cached", "--no-ext-diff", "--no-textconv"],
      stage: ["add", "--", value],
      "stage-all": ["add", "-A"],
      "unstage-all": ["reset", "-q"],
      unstage: ["restore", "--staged", "--", value],
      commit: ["commit", "-m", value],
      fetch: ["fetch"],
      pull: ["pull", "--ff-only"],
      push: ["push"],
      switch: ["switch", value],
      "branch-create": ["switch", "-c", value],
    };
    if (
      !commands[action] ||
      (["stage", "unstage", "commit", "switch", "branch-create"].includes(action) &&
        (!value || typeof value !== "string"))
    )
      throw Error("Invalid Git operation");
    const r = await exec("git", commands[action], {
      cwd,
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return r.stdout + r.stderr;
  }
  templatePlan(name) {
    if (typeof name !== "string" || !/^[a-z0-9][a-z0-9-]{0,49}$/.test(name))
      throw Error(
        "The name must contain lowercase letters, digits and hyphens (at most 50 characters)",
      );
    return {
      id: "arke.landing",
      version: "1.0.0",
      name,
      model: false,
      idempotent: false,
      files: ["index.html", "README.md", "arkelab.project.json"],
      commands: [],
    };
  }
  createTemplate(parent, name) {
    const plan = this.templatePlan(name);
    const root = fs.realpathSync(parent);
    const destination = path.join(root, name);
    fs.mkdirSync(destination);
    try {
      fs.writeFileSync(
        path.join(destination, "index.html"),
        `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${name}</title><style>body{margin:0;background:#191918;color:#e9e6df;font:20px system-ui;display:grid;place-content:center;min-height:100vh}h1{font-size:64px;letter-spacing:-.04em}a{color:#d6a584}</style><main><p>A fresh start.</p><h1>${name}</h1><p>Made with ArkeLab. Bring your idea to life.</p></main></html>`,
        { flag: "wx" },
      );
      fs.writeFileSync(
        path.join(destination, "README.md"),
        `# ${name}\n\nOpen index.html in a browser. No model or dependencies required.\n`,
        { flag: "wx" },
      );
      fs.writeFileSync(
        path.join(destination, "arkelab.project.json"),
        JSON.stringify(
          {
            schema: 1,
            template: plan.id,
            version: plan.version,
            parameters: { name },
            commands: {},
            automation: false,
          },
          null,
          2,
        ),
        { flag: "wx" },
      );
      return this.addProject(destination);
    } catch (e) {
      throw Error(
        "The template could not complete; the created files were kept for your review: " +
          e.message,
      );
    }
  }
}
const tools = require("./project-tools.cjs");
for (const key of [
  "projectScan",
  "fileRead",
  "fileTarget",
  "fileWrite",
  "contextSearch",
  "contextIndex",
  "contextPrepare",
  "gitFiles",
])
  Services.prototype[key] = tools[key];
Object.assign(Services.prototype, require("./runs.cjs"));
Object.assign(Services.prototype, require("./workflow-engine.cjs"));
Object.assign(Services.prototype,Object.fromEntries(Object.entries(require('./daily-routines.cjs')).filter(([name])=>name.startsWith('routine'))));
Object.assign(Services.prototype, require("./local-services.cjs"));
Object.assign(Services.prototype, require('./ai-tools.cjs'));
// Facade methods for services that were moved out of the prototype mixins (ADR-007).
const { servicesStore } = require("./infrastructure/services-store.cjs");
const { LayoutService } = require("./application/layout-service.cjs");
Services.prototype.layoutService = function () {
  return (this._layoutService ||= new LayoutService({ store: servicesStore(this) }));
};
Services.prototype.layoutSave = function (key, values) {
  return this.layoutService().save(key, values);
};
const { ProjectPresentationService } = require("./application/project-presentation-service.cjs");
Services.prototype.projectPresentation = function (projectId, values) {
  this._projectPresentationService ||= new ProjectPresentationService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    columns: board.columns,
  });
  return this._projectPresentationService.save(projectId, values);
};
const { DecisionService } = require("./application/decision-service.cjs");
const { HistoryService } = require("./application/history-service.cjs");
Services.prototype.decisionSave = function (projectId, values) {
  this._decisionService ||= new DecisionService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    files: { read: (id, file) => this.fileRead(id, file), write: (id, file, content, hash) => this.fileWrite(id, file, content, hash) },
    newId: randomUUID,
  });
  return this._decisionService.save(projectId, values);
};
Services.prototype.recordsClear = function (type) {
  return (this._historyService ||= new HistoryService({ store: servicesStore(this) })).clear(type);
};
const { ScopeSearchService } = require("./application/scope-search-service.cjs");
Services.prototype.scopeSearch = function (scope, query) {
  this._scopeSearchService ||= new ScopeSearchService({
    projects: { get: (id) => this.project(id), all: () => this.data.projects },
    search: (projectId, text) => this.contextSearch(projectId, text),
  });
  return this._scopeSearchService.run(scope, query);
};
const { FilePackageService } = require("./application/file-package-service.cjs");
Services.prototype.filePackages = function () {
  return (this._filePackageService ||= new FilePackageService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    files: { read: (id, file) => this.fileRead(id, file), optional: (id, file) => this.fileOptional(id, file) },
    planFiles: (id, effects, source) => this.filesPlan(id, effects, source),
    merge: (local, base, incoming) => this.mergeText(path.join(path.dirname(this.file), "merge-temp"), local, base, incoming),
  }));
};
Services.prototype.bundleValidate = function (raw) { return this.filePackages().validate(raw); };
Services.prototype.bundleSave = function (raw) { return this.filePackages().save(raw); };
Services.prototype.bundleCapture = function (projectId, values) { return this.filePackages().capture(projectId, values); };
Services.prototype.bundlePlan = function (projectId, bundleId, version, input) { return this.filePackages().plan(projectId, bundleId, version, input); };
const { TaskGitService } = require("./application/task-git-service.cjs");
Services.prototype.taskGit = function () {
  return (this._taskGitService ||= new TaskGitService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    gitIn: require("./infrastructure/project-git.cjs").gitIn,
    switchBranch: (projectId, action, branch) => this.git(projectId, action, branch),
    board,
  }));
};
Services.prototype.taskGitLinks = function (projectId, options = {}) { return this.taskGit().links(projectId, options); };
Services.prototype.taskStartBranch = function (taskId, name, actor, options = {}) { return this.taskGit().startBranch(taskId, name, actor, options); };
Services.prototype.setTaskSource = function (projectId, source) { return this.taskGit().setTaskSource(projectId, source); };
Services.prototype.setGitAutomation = function (projectId, enabled) { return this.taskGit().setGitAutomation(projectId, enabled); };
const { GitWorkspaceService } = require("./application/git-workspace-service.cjs");
const { projectGit } = require("./infrastructure/project-git.cjs");
Services.prototype.gitWorkspace = function () {
  return (this._gitWorkspaceService ||= new GitWorkspaceService({
    git: projectGit((id) => this.project(id)),
    changedFiles: (id) => this.gitFiles(id),
    files: { read: (id, file) => this.fileRead(id, file) },
  }));
};
Services.prototype.gitSummary = function (id) { return this.gitWorkspace().summary(id); };
Services.prototype.gitCommitDetail = function (id, hash) { return this.gitWorkspace().commitDetail(id, hash); };
Services.prototype.gitCommitDiff = function (id, hash, relative) { return this.gitWorkspace().commitDiff(id, hash, relative); };
Services.prototype.gitFileDiff = function (id, relative, staged) { return this.gitWorkspace().fileDiff(id, relative, staged); };
const { ReuseService } = require("./application/reuse-service.cjs");
Services.prototype.reuse = function () {
  return (this._reuseService ||= new ReuseService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    scan: (id) => this.projectScan(id),
    files: { read: (id, file) => this.fileRead(id, file), optional: (id, file) => this.fileOptional(id, file) },
    planFiles: (id, effects, source) => this.filesPlan(id, effects, source),
    bundles: { save: (bundle) => this.bundleSave(bundle), capture: (id, values) => this.bundleCapture(id, values), validate: (bundle) => this.bundleValidate(bundle) },
    newId: randomUUID,
  }));
};
Services.prototype.reusePropose = function (projectId, values) { return this.reuse().propose(projectId, values); };
Services.prototype.reuseProposals = function (projectId) { return this.reuse().proposals(projectId); };
Services.prototype.reuseAccept = function (projectId, id) { return this.reuse().accept(projectId, id); };
Services.prototype.reuseDismiss = function (projectId, id) { return this.reuse().dismiss(projectId, id); };
Services.prototype.reuseCapture = function (projectId, values) { return this.reuse().capture(projectId, values); };
Services.prototype.reusePlan = function (projectId, bundleId, version, input = {}) { return this.reuse().planInstall(projectId, bundleId, version, input); };
Services.prototype.reuseScript = function (bundleId, version) { return this.reuse().script(bundleId, version); };
const { FeaturePackageService } = require("./application/feature-package-service.cjs");
Services.prototype.featurePackages = function () {
  return (this._featurePackageService ||= new FeaturePackageService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    files: { ...projectFiles(this), read: (id, file) => this.fileRead(id, file), write: (id, file, content, hash) => this.fileWrite(id, file, content, hash) },
    newId: randomUUID,
  }));
};
Services.prototype.featurePlan = function (projectId, type) { return this.featurePackages().plan(projectId, type); };
Services.prototype.featureApply = function (id, hash) { return this.featurePackages().apply(id, hash); };
Services.prototype.projectCheck = function (projectId) { return this.featurePackages().check(projectId); };
const { TeamCatalogService } = require("./application/team-catalog-service.cjs");
const { teamRepository } = require("./infrastructure/team-repository.cjs");
Services.prototype.teamCatalog = function () {
  return (this._teamCatalogService ||= new TeamCatalogService({
    store: servicesStore(this),
    repo: teamRepository(() => path.dirname(this.file)),
    catalog: { preview: (raw) => this.catalogPreview(raw), exportCatalog: () => this.catalogExport() },
  }));
};
Services.prototype.teamConnect = function (folder, branch = "main") { return this.teamCatalog().connect(folder, branch); };
Services.prototype.teamDownload = function () { return this.teamCatalog().download(); };
Services.prototype.teamPlan = function () { return this.teamCatalog().plan(); };
Services.prototype.teamWrite = function (planHash) { return this.teamCatalog().write(planHash); };
const { MigrationService } = require("./application/migration-service.cjs");
Services.prototype.migrations = function () {
  return (this._migrationService ||= new MigrationService({
    files: { optional: (id, file) => this.fileOptional(id, file), read: (id, file) => this.fileRead(id, file) },
    plan: (id, effects, source) => this.filesPlan(id, effects, source),
  }));
};
Services.prototype.migrationPlan = function (projectId, input) { return this.migrations().migration(projectId, input); };
Services.prototype.dependencyPlan = function (projectId, name, from, to, section = "dependencies") { return this.migrations().dependency(projectId, name, from, to, section); };
const { FileTransactionService } = require("./application/file-transaction-service.cjs");
const { projectFiles } = require("./infrastructure/project-files.cjs");
Services.prototype.fileTransactions = function () {
  return (this._fileTransactionService ||= new FileTransactionService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    files: projectFiles(this),
    newId: randomUUID,
  }));
};
Services.prototype.fileOptional = function (projectId, relative) { return this.fileTransactions().readOptional(projectId, relative); };
Services.prototype.filesPlan = function (projectId, effects, source) { return this.fileTransactions().plan(projectId, effects, source); };
Services.prototype.filesPlanPending = function (id) { return this.fileTransactions().pending(id); };
Services.prototype.filesApply = function (id, fingerprint, resolutions = {}) { return this.fileTransactions().apply(id, fingerprint, resolutions); };
Services.prototype.filesRollbackPlan = function (projectId, transactionId) { return this.fileTransactions().rollbackPlan(projectId, transactionId); };
const { TemplateUpdateService } = require("./application/template-update-service.cjs");
const { mergeText } = require("./infrastructure/git-merge-file.cjs");
Services.prototype.mergeText = function (folder, local, base, incoming) {
  return mergeText(folder, local, base, incoming);
};
Services.prototype.templateUpdates = function () {
  return (this._templateUpdateService ||= new TemplateUpdateService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    files: { read: (id, file) => this.fileRead(id, file), write: (id, file, content, hash) => this.fileWrite(id, file, content, hash) },
    merge: (local, base, incoming) => this.mergeText(path.join(path.dirname(this.file), "merge-temp"), local, base, incoming),
    newId: randomUUID,
  }));
};
Services.prototype.templateUpdatePlan = function (projectId) { return this.templateUpdates().plan(projectId); };
Services.prototype.templateUpdateApply = function (id, hash, resolutions = {}) { return this.templateUpdates().apply(id, hash, resolutions); };
Services.prototype.templateTransaction = function (projectId, changes, values) { return this.templateUpdates().transaction(projectId, changes, values); };
Services.prototype.templateRollbackPlan = function (projectId, updateId) { return this.templateUpdates().rollbackPlan(projectId, updateId); };
Services.prototype.templateRollbackApply = function (id, hash) { return this.templateUpdates().rollbackApply(id, hash); };
const { StorageService } = require("./application/storage-service.cjs");
const { privateDataFiles } = require("./infrastructure/private-data-files.cjs");
Services.prototype.storageService = function () {
  // Live process maps are read on every call: `_agents` and `_serviceChildren` are attached later.
  return (this._storageService ||= new StorageService({
    store: servicesStore(this),
    files: privateDataFiles(() => path.dirname(this.file)),
    live: {
      agentIds: () => [...(this._agents?.clients.keys() || [])],
      serviceIds: () => [...(this._serviceChildren?.keys() || [])],
      hasService: (id) => !!this._serviceChildren?.has(id),
      hasAgent: (id) => !!this._agents?.clients.has(id),
    },
    newId: randomUUID,
  }));
};
Services.prototype.retentionSave = function (values) { return this.storageService().saveRetention(values); };
Services.prototype.storagePlan = function (values) { return this.storageService().plan(values); };
Services.prototype.storageApply = function (id, fingerprint, automatic = false) { return this.storageService().apply(id, fingerprint, automatic); };
Services.prototype.retentionSweep = function () { return this.storageService().sweep(); };
const { KnowledgePackageService } = require("./application/knowledge-package-service.cjs");
const { CatalogService } = require("./application/catalog-service.cjs");
const { UsageService } = require("./application/usage-service.cjs");
const validateBundle = (bundle) => require("./file-packages.cjs").bundleValidate(bundle);
Services.prototype.knowledgePackages = function () {
  return (this._knowledgePackages ||= new KnowledgePackageService({ store: servicesStore(this), projects: { get: (id) => this.project(id) }, validateBundle, newId: randomUUID }));
};
Services.prototype.catalogService = function () {
  return (this._catalogService ||= new CatalogService({
    store: servicesStore(this),
    validateBundle,
    merge: (local, base, incoming) => this.mergeText(path.join(path.dirname(this.file), "merge-temp"), local, base, incoming),
    newId: randomUUID,
  }));
};
Services.prototype.packageSave = function (values) { return this.knowledgePackages().save(values); };
Services.prototype.packagePin = function (projectId, packageId) { return this.knowledgePackages().pin(projectId, packageId); };
Services.prototype.catalogExport = function () { return this.catalogService().exportCatalog(); };
Services.prototype.catalogPreview = function (raw) { return this.catalogService().preview(raw); };
Services.prototype.catalogAccept = function (id, resolution) { return this.catalogService().accept(id, resolution); };
Services.prototype.catalogMergePlan = function (id) { return this.catalogService().mergePlan(id); };
Services.prototype.catalogDefer = function (id) { return this.catalogService().defer(id); };
Services.prototype.usageAdd = function (event) {
  return (this._usageService ||= new UsageService({ store: servicesStore(this), projects: { get: (id) => this.project(id) } })).add(event);
};
const { ProjectDefinitionService } = require("./application/project-definition-service.cjs");
Services.prototype.projectDefinitionService = function () {
  return (this._projectDefinitionService ||= new ProjectDefinitionService({
    projects: { get: (id) => this.project(id) },
    files: { optional: (id, file) => this.fileOptional(id, file), read: (id, file) => this.fileRead(id, file) },
    scripts: (id) => this.projectScan(id).scripts,
    guidance: {
      scopeMarkdown: (id) => require("./scope-notes.cjs").markdown(this, id),
      agentEffects: (id) => require("./agent-guidance.cjs").effects(this, id),
      toolGuide: (id) => require("./tool-catalog.cjs").guideFor(this, id, require("./daily-agent-guide.cjs")),
      agentBlock: (id, provider) => require("./agent-block.cjs").build(this, id, provider),
      replaceBlock: (content, block) => require("./agent-block.cjs").replace(content, block),
    },
    plan: (id, effects, source) => this.filesPlan(id, effects, source),
  }));
};
Services.prototype.definitionRead = function (projectId) {
  return this.projectDefinitionService().read(projectId);
};
Services.prototype.definitionPlan = function (projectId, values, provider) {
  return this.projectDefinitionService().plan(projectId, values, provider);
};
const { HandoffRecordService } = require("./application/handoff-record-service.cjs");
Services.prototype.handoffContent = function (projectId, taskId, detail = {}) {
  return new HandoffRecordService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    tasks: { forProject: (id, project) => this.taskForProject(id, project) },
    gitStatus: (id) => this.git(id, "status"),
    sourceIndex: (id) => this.contextIndexAsync(id, true),
    fileHash: (id, file) => this.fileRead(id, file).hash,
  }).content(projectId, taskId, detail);
};
const { HandoffService } = require("./application/handoff-service.cjs");
const { overlaps } = require("./source-ownership.cjs");
Services.prototype.handoff = function (projectId, taskId) {
  // Agent runtime state is read on every call: `_agents` and `_agentPending` are attached later by main.
  return new HandoffService({
    store: servicesStore(this),
    projects: { get: (id) => this.project(id) },
    tasks: { forProject: (id, project) => this.taskForProject(id, project) },
    overlaps: (a, b) => overlaps(this, a, b),
    agents: {
      pending: () => this._agentPending?.() || [],
      starting: () => this._agents?.starting || [],
      clientProjects: () => [...(this._agents?.clients.values() || [])].map((c) => c.record.projectId),
    },
    content: (id, task) => this.handoffContent(id, task),
    files: { write: (id, file, text, hash) => this.fileWrite(id, file, text, hash) },
    newId: randomUUID,
  }).write(projectId, taskId);
};
Object.assign(Services.prototype, require("./async-index.cjs"));
const companySystem = require('./company-system.cjs');
Services.prototype.companyCatalog = function () { return companySystem.catalog(this); };
Services.prototype.companyIndex = function () { return companySystem.index(this); };
Services.prototype.companyRecord = function (kind, id, doc) { return companySystem.record(this, kind, id, doc); };
Services.prototype.companyPlan = function (input) { return companySystem.plan(this, input); };
Services.prototype.companyApply = function (id, hash, actor) { return companySystem.apply(this, id, hash, actor); };
Services.prototype.companyBrief = function (projectId) { return companySystem.brief(this, projectId); };
Services.prototype.companyMarkdown = function (projectId, roleId) { return companySystem.markdown(this, projectId, roleId); };
module.exports = { Services };
