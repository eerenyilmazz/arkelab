const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
class Bridge {
  constructor(
    cliPath = require("node:path").join(__dirname, "cli.cjs"),
    authorize = () => true,
    stateDir = null,
  ) {
    this.cliPath = cliPath;
    this.authorize = authorize;
    this.tokens = new Map();
    // Terminals outlive an app restart (supervisor), so their endpoint and token must too.
    this.stateDir = stateDir;
    this.kept = new Map();
  }
  readState() {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.stateDir, "bridge-state.json"), "utf8"));
    } catch {
      return {};
    }
  }
  writeState() {
    if (!this.stateDir) return;
    try {
      fs.mkdirSync(this.stateDir, { recursive: true });
      const port = this.server?.address()?.port;
      fs.writeFileSync(
        path.join(this.stateDir, "bridge-state.json"),
        JSON.stringify({ port, sessions: Object.fromEntries(this.kept) }),
        { mode: 0o600 },
      );
      fs.writeFileSync(path.join(this.stateDir, "bridge-endpoint.json"), JSON.stringify({ endpoint: this.endpoint }), { mode: 0o600 });
    } catch {
      /* the bridge keeps working in memory; only survival across a restart is lost */
    }
  }
  async start() {
    const saved = this.stateDir ? this.readState() : {};
    const sessions = saved.sessions && typeof saved.sessions === "object" ? saved.sessions : {};
    for (const [id, entry] of Object.entries(sessions))
      if (entry && /^[a-f0-9]{64}$/.test(entry.token || "") && typeof entry.projectId === "string") {
        this.kept.set(id, {
          token: entry.token,
          projectId: entry.projectId,
          projectPath: entry.projectPath,
          permissions: Array.isArray(entry.permissions) ? entry.permissions : [],
        });
      }
    this.server = http.createServer((req, res) => this.handle(req, res));
    const listen = (port) =>
      new Promise((resolve, reject) => {
        const failed = (error) => reject(error);
        this.server.once("error", failed);
        this.server.listen(port, "127.0.0.1", () => {
          this.server.off("error", failed);
          resolve();
        });
      });
    // The previous port keeps every surviving terminal's environment valid; a busy port falls back to a new one.
    try {
      await listen(Number.isInteger(saved.port) && saved.port > 1024 && saved.port < 65536 ? saved.port : 0);
    } catch {
      await listen(0);
    }
    this.endpoint = "http://127.0.0.1:" + this.server.address().port;
    this.writeState();
    return this;
  }
  // Remember the token of a live terminal so the next app start can accept it again.
  keep(sessionId, token, projectId) {
    const grant = this.tokens.get(token);
    if (!grant || grant.projectId !== projectId || !sessionId) return;
    grant.sessionId = sessionId;
    if (!this.stateDir) return;
    this.kept.set(sessionId, {
      token, projectId, projectPath: grant.projectPath, permissions: grant.permissions,
    });
    this.writeState();
  }
  // A terminal that survived a restart presents its old token; accept it again with the current permissions.
  adopt(sessionId, services, projectId, sourcePath) {
    const entry = this.kept.get(sessionId);
    if (!entry || entry.projectId !== projectId) return null;
    let project;
    try {
      project = services.project(projectId);
    } catch {
      return null;
    }
    const originalPath = entry.projectPath || sourcePath;
    if (!services.data.preferences.agentTools || !this.authorize(services) ||
        (originalPath && originalPath !== project.path)) return null;
    this.tokens.set(entry.token, {
      services,
      projectId,
      sessionId,
      projectPath: project.path,
      permissions: entry.permissions,
      createdAt: Date.now(),
    });
    return entry.token;
  }
  // After a restart the first adopt runs before anyone has signed in and is refused; retry once the sign-in is done.
  readopt(terminals, services) {
    let count = 0;
    for (const [id, terminal] of terminals) {
      if (terminal.owner !== services) continue;
      const token = terminal.toolToken && this.tokens.has(terminal.toolToken) ? terminal.toolToken : this.adopt(id, services, terminal.session.projectId, terminal.session.sourcePath);
      if (token && token !== terminal.toolToken) terminal.toolToken = token;
      if (token) count++;
    }
    return count;
  }
  // Drop remembered tokens whose terminal no longer exists.
  prune(liveIds) {
    let changed = false;
    for (const id of [...this.kept.keys()])
      if (!liveIds.has(id)) {
        this.kept.delete(id);
        changed = true;
      }
    if (changed) this.writeState();
  }
  grant(services, projectId, provider) {
    const project = services.project(projectId);
    // Policy paths are a restriction, not a capability: they go to the terminal even without bridge tools.
    const policy = require("./agent-policy.cjs").env(services, projectId, provider);
    if (!services.data.preferences.agentTools || !this.authorize(services))
      return policy;
    const token = randomBytes(32).toString("hex");
    this.tokens.set(token, {
      services,
      projectId,
      projectPath: project.path,
      permissions: [...(services.data.preferences.agentToolPermissions || [])],
      createdAt: Date.now(),
    });
    return {
      ...policy,
      ARKELAB_ENDPOINT: this.endpoint,
      ARKELAB_TOKEN: token,
      ARKELAB_PROJECT_ID: projectId,
      ARKELAB_CLI_PATH: this.cliPath,
      ...(this.stateDir ? { ARKELAB_ENDPOINT_FILE: path.join(this.stateDir, "bridge-endpoint.json") } : {}),
    };
  }
  revoke(token) {
    if (!token) return;
    this.tokens.delete(token);
    for (const [id, entry] of this.kept)
      if (entry.token === token) {
        this.kept.delete(id);
        this.writeState();
      }
  }
  // Board history names agent edits apart from the person's own clicks.
  boardAgent() {
    return (this.identityName?.() || "local") + " (agent)";
  }
  // Work needs a scanned board and a claimed, unfinished task in this terminal session.
  gateState(context) {
    // A verified GitHub repository admin (or the local admin when there is no GitHub remote) is never held by the gate.
    if (this.gateAdmin()) return null;
    if (!context.checked)
      return "The board must be scanned with task.start {title} (or task.check) first";
    const task = context.gate && context.services.data.tasks.find((t) => t.id === context.gate.taskId);
    if (!task) return "Claim a task first with task.create/task.claim";
    if (task.status === "done") return `${task.key || task.id} is completed; do task.check/create/claim for new work`;
    if (!task.assignee) return `${task.key || task.id} is not assigned to you; run task.claim`;
    return null;
  }
  gateAdmin() {
    try { return this.branches?.identity?.isAdmin?.() === true; } catch { return false; }
  }
  // Refreshes the short-lived GitHub permission cache; a failed query simply leaves the gate in force.
  async refreshGateAdmin() {
    await this.branches?.identity?.refreshRepositoryAccess?.().catch(() => {});
  }
  requireGate(context) {
    if (!this.taskGate) return;
    const reason = this.gateState(context);
    if (reason) throw Error("Task gate: " + reason);
  }
  // Token reports attribute turns to the task an agent claimed last in that project folder.
  recordActivation(services, projectId, taskId) {
    const task = services.taskForProject(taskId, projectId);
    const list = (services.data.taskActivations ||= []);
    list.push({ taskId, key: task.key || task.id, project: path.basename(services.project(projectId).path), at: new Date().toISOString() });
    if (list.length > 300) list.splice(0, list.length - 300);
    services.save();
  }
  taskWorkflow(services) {
    return new (require("./task-workflow.cjs").TaskWorkflow)(
      services,
      this.safeStorage,
      this.identityName?.(),
    );
  }
  async handle(req, res) {
    res.setHeader("Content-Type", "application/json");
    const reply = (status, data) => {
      res.writeHead(status);
      res.end(JSON.stringify(data));
    };
    if (req.method !== "POST" || req.url !== "/action" || req.headers.origin)
      return reply(403, { error: "Local app tool access denied" });
    const token = (req.headers.authorization || "").replace(/^Bearer /, "");
    const context = this.tokens.get(token);
    const denied = !context
      ? "Tool token not recognized (the app may have restarted); reopen the terminal"
      : !this.authorize(context.services)
        ? "Not signed in to ArkeLab or the profile changed; tools come back once you sign in"
        : !context.services.data.preferences.agentTools
          ? "Agent tools are turned off in ArkeLab settings"
          : Date.now() - context.createdAt > 24 * 3600000
            ? "The tool token expired (24 hours idle); open a new terminal"
            : null;
    // A detached terminal (unknown or idle-expired token) is no longer an ArkeLab session; the hook treats it like an outside agent.
    const detached = !context || (this.authorize(context.services) && context.services.data.preferences.agentTools && !!denied);
    if (denied) return reply(403, { error: "No valid project tool permission: " + denied, ...(detached ? { code: "session-detached" } : {}) });
    // A token in use stays valid; only an idle one expires.
    context.createdAt = Date.now();
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (data) => {
      body += data;
      if (Buffer.byteLength(body) > 256 * 1024) req.destroy();
    });
    req.on("end", async () => {
      try {
        const { action, args = {} } = JSON.parse(body),
          { services: s, projectId } = context;
        if (!this.authorize(s) || !s.data.preferences.agentTools || this.tokens.get(token) !== context)
          return reply(403, { error: "No valid project tool permission" });
        if (s.project(projectId).path !== context.projectPath)
          return reply(403, { error: "The project location changed; open a new terminal" });
        let result;
        // The CLI the agents run, wherever it is: a packaged app keeps it outside app.asar (arke-tools).
        const specs = require(this.cliPath).tools;
        const permitted = (spec) =>
          !spec.permission ||
          (context.permissions.includes(spec.permission) &&
            s.data.preferences.agentToolPermissions?.includes(spec.permission));
        if (action !== "tools.list") {
          const spec = specs.find((t) => t.name.replace("_", ".") === action);
          if (!spec || !permitted(spec))
            throw Error("This tool needs an explicit permission in a new terminal");
        }
        switch (action) {
          case 'company.catalog':
            result=s.companyIndex();break;
          case 'company.suggest':
            result=require('./company-system.cjs').suggest(s,args.description);break;
          case 'company.projectPlan':
            result=require('./company-system.cjs').projectPlan(s,args);(context.companyProjectPlans ||= new Set()).add(result.id);break;
          case 'company.projectApply':
            this.requireGate(context);
            if(!context.companyProjectPlans?.has(args.id))throw Error('The project plan does not belong to this agent session');
            result=require('./company-system.cjs').projectApply(s,args.id,args.hash);context.companyProjectPlans.delete(args.id);break;
          case 'company.record':
            result=s.companyRecord(args.kind,args.id,args.doc);break;
          case 'company.brief':
            result={summary:s.companyMarkdown(projectId,typeof args.roleId==='string'?args.roleId:null),resources:s.companyBrief(projectId).resources};break;
          case 'company.review':
            if (!this.companyReview) throw Error('The manager report is unavailable');
            result=this.companyReview(context);break;
          case 'company.sessions':
            if (!this.companySessions) throw Error('Live team monitoring is unavailable');
            result=this.companySessions(context);break;
          case 'company.dispatch':
            if (!this.companyDispatch) throw Error('Team routing is unavailable');
            result=await this.companyDispatch(context,args);break;
          case 'company.report':
            if (!this.companyReport) throw Error('The team report is unavailable');
            result=await this.companyReport(context,args);break;
          case 'company.plan':
            if(args.kind==='project-team'&&args.values?.projectId!==projectId)throw Error('This token can only configure the linked project');
            result=s.companyPlan(args);(context.companyPlans ||= new Set()).add(result.id);break;
          case 'company.apply':
            this.requireGate(context);
            if(!context.companyPlans?.has(args.id))throw Error('The plan does not belong to this agent session');
            result=s.companyApply(args.id,args.hash);context.companyPlans.delete(args.id);break;
          case 'routine.list':
            result=s.routineBrief(projectId);break;
          case 'routine.get': {
            const found=s.routineGet(projectId,args.id),wanted=args.version?found.revisions.find(v=>v.version===args.version):found.revisions.at(-1);
            if(!wanted)throw Error('Workflow version not found');
            result={id:found.id,templateId:found.templateId,versions:found.revisions.length,revision:wanted};break;
          }
          case 'routine.run':
            this.requireGate(context);result=await s.routineAgentRun(projectId,args.id,args.values,args.waitSeconds);break;
          case 'routine.result':
            result=await s.routineAgentResult(projectId,args.runId,args.waitSeconds);break;
          case 'routine.cancel':
            result=await s.routineCancel(projectId,args.runId);break;
          case 'routine.save':
            result=s.routineSave(projectId,args);break;
          case "definition.plan": {
            const plan = s.definitionPlan(
              projectId,
              args.values,
              args.provider || "all",
            );
            context.packagePlans ||= new Set();
            context.packagePlans.add(plan.id);
            result = plan;
            break;
          }
          case "reuse.save": {
            if (!context.reuseProposals?.has(args.id))
              throw Error("No template draft found for this session");
            const proposal = s
              .reuseProposals(projectId)
              .find((p) => p.proposalId === args.id);
            if (!proposal) throw Error("The draft was removed or saved");
            s.reuseAccept(projectId, args.id);
            context.reuseProposals.delete(args.id);
            result = {
              saved: true,
              id: proposal.draft.id,
              version: proposal.draft.version,
              name: proposal.draft.name,
              parameters: proposal.draft.parameters,
            };
            break;
          }
          case "reuse.export":
            result = {
              script: s.reuseScript(args.bundleId, args.version),
              runtime: "Node.js 22+",
              model: false,
            };
            break;
          case "development.worktree": {
            if (
              typeof args.branch !== "string" ||
              !/^[a-zA-Z0-9_-]{1,30}$/.test(args.branch)
            )
              throw Error(
                "Worktree name must be 1–30 letters, digits, hyphens or underscores",
              );
            result = await s.devWorktree(
              projectId,
              (this.identityName?.() || "local") + "-" + args.branch,
            );
            break;
          }
          case "reuse.propose":
            result = s.reusePropose(projectId, args);
            context.reuseProposals ||= new Set();
            context.reuseProposals.add(result.proposalId);
            break;
          case "service.list":
            result = await s.servicesSnapshot(projectId);
            break;
          case "service.plan": {
            result = s.servicePlan(projectId, args.script, args.port);
            context.servicePlans ||= new Set();
            context.servicePlans.add(result.id);
            break;
          }
          case "service.start": {
            if (!context.servicePlans?.has(args.id))
              throw Error("No server plan found for this token");
            const plan = s._servicePlans?.get(args.id);
            if (plan?.projectId !== projectId)
              throw Error("The server plan belongs to another project");
            await s.serviceStart(args.id, args.hash);
            context.servicePlans.delete(args.id);
            result = await s.servicesSnapshot(projectId);
            break;
          }
          case "service.stop":
            await s.serviceStop(projectId, args.id);
            result = await s.servicesSnapshot(projectId);
            if (result.find((r) => r.id === args.id)?.status === "stop-failed")
              throw Error(
                "Could not verify that the server stopped; try again and check the status",
              );
            break;
          case "workflow.list":
            result = s.data.workflows
              .filter((w) => w.projectId === projectId)
              .map(({ reviewToken, reviewSignature, ...w }) => w);
            break;
          case "workflow.create": {
            if (
              !Array.isArray(args.scripts) ||
              !args.scripts.length ||
              args.scripts.length > 19
            )
              throw Error("Choose 1–19 npm scripts");
            const scripts = s.projectScan(projectId).scripts;
            if (
              args.scripts.some(
                (name) =>
                  typeof name !== "string" || !Object.hasOwn(scripts, name),
              )
            )
              throw Error("npm script not found");
            if (
              (args.automatic !== undefined &&
                typeof args.automatic !== "boolean") ||
              (args.humanReview !== undefined &&
                typeof args.humanReview !== "boolean")
            )
              throw Error("Invalid workflow options");
            s.workflowCreate(
              args.name,
              projectId,
              [
                ...args.scripts.map((script) => ({ type: "recipe", script })),
                ...(args.humanReview ? [{ type: "review" }] : []),
              ],
              { automatic: args.automatic === true },
            );
            result = {
              id: s.data.workflows.at(-1).id,
              created: true,
              started: false,
            };
            break;
          }
          case "workflow.next": {
            const w = s.data.workflows.find(
              (w) => w.id === args.id && w.projectId === projectId,
            );
            if (!w) throw Error("No workflow found for this project");
            if (w.steps[w.cursor]?.type === "review")
              throw Error(
                "Approve the human review under Terminals > Background jobs",
              );
            await s.workflowNext(w.id);
            result = { id: w.id, status: w.status, cursor: w.cursor };
            break;
          }
          case "tools.list":
            result = specs.filter(permitted).map((t) => t.name);
            break;
          case "git.status":
            result = await s.git(projectId, "status");
            break;
          case "git.diff":
            result = await s.git(projectId, "diff");
            break;
          case "runs.list":
            result = s.data.runs.filter((r) => r.projectId === projectId);
            break;
          case "recipe.plan": {
            const manifest = s.fileRead(projectId, "package.json"),
              scripts = JSON.parse(manifest.content).scripts || {};
            if (
              typeof args.script !== "string" ||
              !/^[a-zA-Z0-9:_-]{1,80}$/.test(args.script) ||
              typeof scripts[args.script] !== "string"
            )
              throw Error("Project recipe not found");
            const plan = {
              id: require("node:crypto").randomUUID(),
              script: args.script,
              command: scripts[args.script],
              pre: scripts["pre" + args.script] || null,
              post: scripts["post" + args.script] || null,
              manifestHash: manifest.hash,
              createdAt: Date.now(),
            };
            context.recipePlans ||= new Map();
            context.recipePlans.set(plan.id, plan);
            result = plan;
            break;
          }
          case "recipe.run": {
            const plan = context.recipePlans?.get(args.planId);
            if (
              !plan ||
              Date.now() - plan.createdAt > 15 * 60000 ||
              s.fileRead(projectId, "package.json").hash !== plan.manifestHash
            )
              throw Error(
                "The recipe plan is stale or used; review it again",
              );
            context.recipePlans.delete(plan.id);
            result = await s.recipeRun(projectId, plan.script, args.taskId);
            break;
          }
          case "packages.list":
            result = s.data.filePackages.map((p) => ({
              id: p.id,
              version: p.version,
              name: p.name,
              parameters: p.parameters,
              dependencies: p.dependencies,
              effects: p.effects,
            }));
            break;
          case "extension.list":
            result = require("./tool-catalog.cjs").view(s, "project", projectId);
            break;
          case "extension.set": {
            const catalog = require("./tool-catalog.cjs"),
              levels = catalog.view(s, "project", projectId).chain,
              level = levels.find((l) => l.type === args.scope);
            if (!level) throw Error("The scope is not in this project's chain");
            catalog.setState(s, level.type, level.id, args.toolId, args.state);
            result = catalog.view(s, "project", projectId);
            break;
          }
          case "extension.add": {
            const author = this.branches?.identity?.session?.username,
              catalog = require("./tool-catalog.cjs"),
              entry = args.manifest?.link ? await catalog.addLinked(s, author, args.manifest) : catalog.addCustom(s, author, args.manifest, args.content);
            result = { id: entry.id, title: entry.title, mode: entry.mode, trigger: entry.trigger, state: "off", next: "Turn it on in a scope with extension.set (or give enable), then extension.plan; to reach everyone, extension.share" };
            // enable: set it up for the user now (turn on in scope, download content, write to project).
            if (args.enable) {
              const sync = await catalog.enableIn(s, projectId, entry.id, args.enable);
              result = { ...result, state: "on", scope: args.enable, installed: sync.installed, downloaded: sync.fetched, failed: sync.failed, next: "For others extension.share, then publish" };
            }
            break;
          }
          case "extension.share": {
            const plan = require("./tool-catalog.cjs").sharePlan(s, args.id);
            context.packagePlans ||= new Set();
            context.packagePlans.add(plan.id);
            result = plan;
            break;
          }
          case "extension.remove":
            require("./tool-catalog.cjs").removeCustom(s, this.branches?.identity?.session?.username, args.id);
            result = require("./tool-catalog.cjs").view(s, "project", projectId);
            break;
          case "extension.plan": {
            await require("./tool-catalog.cjs").prefetch(s, projectId);
            const plan = require("./tool-catalog.cjs").plan(s, projectId, args.providers);
            if (plan.id) {
              context.packagePlans ||= new Set();
              context.packagePlans.add(plan.id);
            }
            result = plan;
            break;
          }
          case "package.plan": {
            const plan = await s.bundlePlan(
              projectId,
              args.bundleId,
              args.version,
              args.parameters || {},
            );
            context.packagePlans ||= new Set();
            context.packagePlans.add(plan.id);
            result = plan;
            break;
          }
          case "migration.plan":
          case "dependency.plan": {
            const plan =
              action === "migration.plan"
                ? s.migrationPlan(projectId, args.manifest)
                : s.dependencyPlan(
                    projectId,
                    args.name,
                    args.from,
                    args.to,
                    args.section,
                  );
            context.packagePlans ||= new Set();
            context.packagePlans.add(plan.id);
            result = plan;
            break;
          }
          case "package.apply": {
            const plan = s._filesPlans?.get(args.id);
            if (
              !context.packagePlans?.has(args.id) ||
              plan?.projectId !== projectId
            )
              throw Error("No project file plan found for this token");
            result = s.filesApply(args.id, args.hash, args.resolutions || {});
            context.packagePlans.delete(args.id);
            result = {
              applied: true,
              projectId,
              transactionId: result.fileTransactions.at(-1)?.id,
            };
            break;
          }
          case "project.info": {
            const p = s.project(projectId);
            result = {
              id: p.id,
              name: p.name,
              scope:require('./scope-notes.cjs').chain(s,projectId),
              scripts: s.projectScan(projectId).scripts,
              definition: s.definitionRead(projectId).definition,
              jira: s.data.integrations
                .filter((c) => c.projectId === projectId && c.type === "jira" && c.ui)
                .map((c) => ({ site: c.site, projectKey: c.projectKey, accountName: c.accountName || null, verifiedAt: c.verifiedAt || null })),
            };
            break;
          }
          case "tasks.list": {
            const board = require("./task-board.cjs");
            result = (await this.taskWorkflow(s).list(projectId)).tasks;
            if (args.status !== undefined) {
              const status = board.migrateStatus(args.status);
              if (!board.columns.includes(status)) throw Error("Invalid status");
              result = result.filter((t) => t.status === status);
            }
            break;
          }
          case "task.check":
            result = await this.taskWorkflow(s).check(projectId, args.title);
            context.checked = true;
            break;
          case "task.create":
            result = await this.taskWorkflow(s).create(
              projectId,
              args.title,
              {
                priority: args.priority,
                labels: args.labels,
                description: args.description,
                assignee: args.assignee,
                issueType: args.issueType,
                dueAt: args.dueAt,
                status: args.status,
                sprintId: args.sprintId,
                sprintName: args.sprintName,
                storyPoints: args.storyPoints,
              },
              this.boardAgent(),
            );
            if (result.created) result = result.sprint ? { ...result.task, sprint: result.sprint } : result.task;
            break;
          case "task.start": {
            // One round trip for check, create, claim and "In Progress"; every guard of the separate calls still applies.
            const workflow = this.taskWorkflow(s);
            let task, sprint;
            if (args.id) task = s.taskForProject(args.id, projectId);
            else {
              if (typeof args.title !== "string" || !args.title.trim()) throw Error("Title required");
              const created = await workflow.create(
                projectId,
                args.title,
                {
                  priority: args.priority,
                  labels: args.labels,
                  description: args.description,
                  issueType: args.issueType,
                  dueAt: args.dueAt,
                  sprintId: args.sprintId,
                  sprintName: args.sprintName,
                  storyPoints: args.storyPoints,
                },
                this.boardAgent(),
              );
              context.checked = true;
              if (!created.created) { result = { started: false, ...created }; break; }
              task = created.task;
              sprint = created.sprint;
            }
            context.checked = true;
            const claim = await workflow.claim(projectId, task.id);
            if (!claim.claimed) { result = { started: false, id: task.id, key: task.key, assignee: claim.assignee }; break; }
            context.gate = { taskId: task.id };
            this.recordActivation(s, projectId, task.id);
            let transition;
            try {
              const moved = await workflow.transition(projectId, task.id, { status: "in_progress" }, this.boardAgent());
              transition = { completed: !!moved.completed, ...(moved.completed ? {} : { message: moved.message || moved.operation?.message }) };
            } catch (e) {
              transition = { completed: false, message: e.message };
            }
            const fresh = s.taskForProject(task.id, projectId);
            result = { started: true, id: fresh.id, key: fresh.key, title: fresh.title, status: fresh.status, assignee: fresh.assignee, ...(sprint ? { sprint } : {}), transition };
            break;
          }
          case "task.claim":
            result = await this.taskWorkflow(s).claim(projectId, args.id);
            if (result.claimed) {
              context.gate = { taskId: args.id };
              this.recordActivation(s, projectId, args.id);
            }
            break;
          case "task.gate": {
            await this.refreshGateAdmin();
            const reason = this.gateState(context);
            result = { open: !reason, reason, ...(this.gateAdmin() ? { admin: true } : {}) };
            break;
          }
          case "task.transitions":
            result = await this.taskWorkflow(s).transitions(projectId, args.id);
            break;
          case "task.transition":
            result = await this.taskWorkflow(s).transition(projectId, args.id, args, this.boardAgent());
            break;
          case "task.get": {
            const task = s.taskForProject(args.id, projectId);
            const runs = s.data.runs
              .filter((r) => r.taskId === task.id)
              .slice(-10)
              .map((r) => ({
                id: r.id,
                status: r.status,
                finishedAt: r.finishedAt || null,
              }));
            result = { ...task, runs };
            break;
          }
          case "task.move": {
            const moved = s.taskForProject(args.id, projectId);
            if (moved.source === "jira") {
              result = await this.taskWorkflow(s).transition(projectId, args.id, args, this.boardAgent());
              break;
            }
            s.moveTask(args.id, args.status, this.boardAgent());
            result = s.taskForProject(args.id, projectId);
            break;
          }
          case "task.update": {
            s.taskForProject(args.id, projectId);
            const updated = await this.taskWorkflow(s).update(projectId, args.id, args.changes || {}, this.boardAgent());
            result = { ...s.taskForProject(args.id, projectId), ...(updated.jira ? { jira: updated.jira } : {}) };
            break;
          }
          case "task.comment": {
            s.taskForProject(args.id, projectId);
            const commented = await this.taskWorkflow(s).comment(projectId, args.id, args.text, args.author || this.boardAgent());
            result = { comment: commented.comment, task: s.taskForProject(args.id, projectId), ...(commented.jira ? { jira: commented.jira } : {}) };
            break;
          }
          case "context.search":
            result = await s.contextSearchAsync(projectId, args.query);
            break;
          case "file.read":
            result = s.fileRead(projectId, args.path);
            break;
          case "file.write":
            this.requireGate(context);
            result = s.fileWrite(projectId, args.path, args.content, args.hash);
            break;
          case "template.plan":
            result = s.templatePlan(args.name);
            break;
          case "template.create":
            this.requireGate(context);
            result = s.createTemplate(s.project(projectId).path, args.name);
            break;
          default:
            throw Error("This operation is not open to agent tools");
        }
        this.changed?.();
        reply(200, { result });
      } catch (e) {
        reply(400, { error: e.message });
      }
    });
  }
  close() {
    this.tokens.clear();
    this.server?.close();
  }
}
module.exports = { Bridge };
