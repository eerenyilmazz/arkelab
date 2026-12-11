#!/usr/bin/env node
const tools = [
  {
    name: "project_info",
    description: "Returns the identity of the allowed project",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "tasks_list",
    description: "If Jira is connected, syncs remote tasks first; returns the allowed project's tasks",
    inputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: [
            "todo",
            "triage",
            "ready",
            "in_progress",
            "in_review",
            "in_test",
            "blocked",
            "done",
            "cancelled",
          ],
        },
      },
    },
  },
  {
    name: "task_check",
    description: "Before starting work, scans the current Jira or local board for similar open work and item numbers",
    inputSchema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
  },
  {
    name: "task_create",
    description: "If there is no similar open work, creates a Jira task when Jira is connected, a local task in other projects; does not start an agent",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        priority: {
          type: "string",
          enum: ["low", "medium", "high", "critical"],
        },
        labels: { type: "array", items: { type: "string" } },
        description: { type: "string" },
        assignee: { type: "string" },
        issueType: {
          type: "string",
          enum: ["task", "bug", "story", "epic"],
        },
        dueAt: { type: "string" },
        status: {
          type: "string",
          enum: [
            "todo",
            "triage",
            "ready",
            "in_progress",
            "in_review",
            "in_test",
            "blocked",
            "done",
            "cancelled",
          ],
        },
        sprintId: { type: "string" },
        sprintName: { type: "string" },
        storyPoints: { type: "number" },
      },
      required: ["title"],
    },
  },
  {
    name: "task_start",
    description: "In one call: similar work scan, task creation, claim and In Progress transition; stops on similar work or an assignment conflict. Give an id to continue with an existing task",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        id: { type: "string" },
        description: { type: "string" },
        priority: { type: "string", enum: ["low", "medium", "high", "critical"] },
        labels: { type: "array", items: { type: "string" } },
        issueType: { type: "string", enum: ["task", "bug", "story", "epic"] },
        dueAt: { type: "string" },
        sprintId: { type: "string" },
        sprintName: { type: "string" },
        storyPoints: { type: "number" },
      },
    },
  },
  {
    name: "task_claim",
    description: "Assigns the open task to the current user; returns the conflict if it is assigned to someone else",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    name: "task_gate",
    description: "Returns whether the session is ready to write code (task.check done and the task claimed)",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "task_transitions",
    description: "Returns the task's current Jira transitions or local states",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    name: "task_transition",
    description: "Sends the Jira transition with the verified plan; changes the status for a local task",
    inputSchema: { type: "object", properties: { id: { type: "string" }, status: { type: "string" }, planId: { type: "string" }, transitionId: { type: "string" } }, required: ["id"] },
  },
  {
    name: "task_get",
    description:
      "Returns the task in the allowed project and the last run summary; does not write to Jira",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "task_move",
    description:
      "Changes a local task's column using a whitelist; does not start an agent. Errors on a Jira card",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        status: {
          type: "string",
          enum: [
            "todo",
            "triage",
            "ready",
            "in_progress",
            "in_review",
            "in_test",
            "blocked",
            "done",
            "cancelled",
          ],
        },
      },
      required: ["id", "status"],
    },
  },
  {
    name: "task_update",
    description:
      "Updates task fields (type, roles, SP, sprint, label…); use task.move for status; does not write back to Jira",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        changes: {
          type: "object",
          properties: {
            priority: {
              type: "string",
              enum: ["low", "medium", "high", "critical"],
            },
            labels: { type: "array", items: { type: "string" } },
            assignee: { type: ["string", "null"] },
            description: { type: "string" },
            acceptance: { type: "string" },
            nextStep: { type: "string" },
            issueType: {
              type: "string",
              enum: ["task", "bug", "story", "epic"],
            },
            dueAt: { type: ["string", "null"] },
            sprintId: { type: ["string", "null"] },
            sprintName: { type: ["string", "null"] },
            storyPoints: { type: ["number", "null"] },
            effortMinutes: { type: ["integer", "null"] },
            roles: { type: "object" },
            links: { type: "array" },
            agentFinished: { type: "boolean" },
            testsPassed: { type: "boolean" },
            humanReviewed: { type: "boolean" },
            merged: { type: "boolean" },
          },
        },
      },
      required: ["id", "changes"],
    },
  },
  {
    name: "task_comment",
    description: "Adds a comment to the task; does not start an agent; does not write to Jira",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        text: { type: "string" },
        author: { type: "string" },
      },
      required: ["id", "text"],
    },
  },
  {
    name: "context_search",
    description: "Model-free text search in the allowed project only",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  {
    name: "file_read",
    description: "Reads an allowed project text file and its hash",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    },
  },
  {
    name: "file_write",
    description:
      "Writes to the allowed project with a hash check; a hash is required for an existing file",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
        hash: { type: "string" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "template_plan",
    description: "Returns the model-free template file plan",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
  },
  {
    name: "template_create",
    description:
      "Generates a template into a new subfolder inside the allowed project; does not overwrite an existing folder",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
  },
];
for (const [name, permission, description, properties, required = []] of [
  [
    "definition_plan",
    "packages",
    "Prepares project commands and agent rules as a file plan; apply separately with package.apply",
    {
      values: { type: "object" },
      provider: { type: "string", enum: ["all", "codex", "claude", "gemini"] },
    },
    ["values"],
  ],
  [
    "reuse_save",
    "packages",
    "Saves the template this session suggested to the local library; use when the user asks and after reviewing the variables",
    { id: { type: "string" } },
    ["id"],
  ],
  [
    "reuse_export",
    "packages",
    "Returns the model-free Node.js generator script of a saved template; does not run it",
    { bundleId: { type: "string" }, version: { type: "string" } },
    ["bundleId", "version"],
  ],
  [
    "development_worktree",
    "development",
    "Creates a separate profile-specific Git worktree for this project; does not change the main source",
    { branch: { type: "string" } },
    ["branch"],
  ],
  [
    "team_list",
    "team",
    "Lists developer changes with verified signatures; does not apply them",
    {},
  ],
  [
    "team_publish",
    "team",
    "Writes the selected project files with your signature to the local team Git folder as a share record. Does not commit/push",
    {
      projectKey: { type: "string" },
      summary: { type: "string" },
      paths: { type: "array", items: { type: "string" } },
    },
    ["projectKey", "summary", "paths"],
  ],
  [
    "team_preview",
    "team",
    "Compares a signed change with this project; does not write",
    { id: { type: "string" } },
    ["id"],
  ],
  [
    "team_plan",
    "team",
    "Plans another developer's explicitly selected files for this project; applying is done with package.apply",
    {
      id: { type: "string" },
      projectKey: { type: "string" },
      paths: { type: "array", items: { type: "string" } },
    },
    ["id", "projectKey", "paths"],
  ],
  [
    "team_sync",
    "team",
    "Does an ff-only pull on the team Git repository and re-verifies membership and change signatures; use on explicit request",
    {},
  ],
  ['branch_permissions','team','Live-verifies the GitHub session\'s permission on this repository; returns login, repository, verified, admin and push. Does not guess the username.',{}],
  ['branch_list','team','Lists users\' personal ArkeLab branches and main sync status',{}],
  ['branch_compare','team','Reads the code diff between your own ArkeLab branch and the selected profile\'s published commits; does not merge',{username:{type:'string'}},['username']],
  ['branch_publish','team','Publishes your own branch on the user\'s explicit share request. Only saves and commits the managed personal layout file; does not stage/commit app code and does not push to main or another profile. With forMain:true + taskKey it publishes a main candidate: the personal layout is not saved and arkelab-profile and arkelab-team are reverted to their origin/main state',{forMain:{type:'boolean'},taskKey:{type:'string'}}],
  [
    "reuse_propose",
    "packages",
    "On the user's request to turn it into a template, converts the source files and AI-chosen variables into a review draft. Does not save or run. Save with reuse.save after the agent review; the user may also review it on the Templates screen.",
    {
      name: { type: "string" },
      mode: { type: "string", enum: ["snapshot", "template"] },
      paths: { type: "array", items: { type: "string" } },
      parameters: {
        type: "object",
        description:
          "Variable name -> {type: string, default: the current value in the source file}. Don't add secrets.",
      },
    },
    ["name", "mode", "paths"],
  ],
  [
    "service_list",
    "recipes",
    "Returns this project's development servers managed by ArkeLab",
    {},
  ],
  [
    "service_plan",
    "recipes",
    "Shows the command and port of a long-running npm development server without running it",
    { script: { type: "string" }, port: { type: "integer" } },
    ["script"],
  ],
  [
    "service_start",
    "recipes",
    "Starts this token's current server plan",
    { id: { type: "string" }, hash: { type: "string" } },
    ["id", "hash"],
  ],
  [
    "service_stop",
    "recipes",
    "Stops only this project's ArkeLab-managed server",
    { id: { type: "string" } },
    ["id"],
  ],
  [
    "workflow_list",
    "recipes",
    "Returns this project's workflow states; does not share human review tokens",
    {},
  ],
  ['routine_list','recipes','Returns this project\'s workflows (name, purpose, variables, step types, last result) and ready-made templates briefly. Check here first for standard work.',{}],
  ['routine_get','recipes','Returns the latest version of a workflow (older with version); this project only',{id:{type:'string'},version:{type:'integer'}},['id']],
  ['routine_run','recipes','Runs the workflow without waiting for approval and waits at most waitSeconds (default 20, at most 25) then returns a short result. If a ready-made workflow exists, use this instead of doing the steps yourself; you spend no tokens. Workflows with a publish/push step are only run by the user. If not finished, call routine_result with the runId.',{id:{type:'string'},values:{type:'object',additionalProperties:{type:'string'}},waitSeconds:{type:'integer',minimum:0,maximum:25}},['id']],
  ['routine_result','recipes','Returns a short result of a workflow run; can wait up to waitSeconds (at most 25) for it to finish',{runId:{type:'string'},waitSeconds:{type:'integer',minimum:0,maximum:25}},['runId']],
  ['routine_cancel','recipes','Stops the running workflow',{runId:{type:'string'}},['runId']],
  ['routine_save','recipes','Saves a reusable workflow version; does not run it. For a ready-made template give only templateId (routine.list templates; saves tokens, the same template is not added twice). When editing keep the latest version with id/expectedVersion. Steps: npm(script), git-status/fetch/pull, git-switch(branch), git-merge(source), git-stage-tracked, git-commit(message), git-push, personal-publish; app steps: task-transition(task,to; no Done), task-comment(task,text), approval(message; the user approves), notify(text), service-start(script,port?), service-stop(script), check-preflight, check-version, check-conflicts, cleanup-builds(keep), report-handoff, report-usage, report-team. Variable: {{name}}; {{@branch}}, {{@commit}}, {{@workflow}} can be used in text. Do not bypass the ArkeLab main/other-profile publishing boundary with a script.',{id:{type:'string'},templateId:{type:'string'},expectedVersion:{type:'integer'},name:{type:'string'},purpose:{type:'string'},parameters:{type:'array',items:{type:'object',properties:{name:{type:'string'},label:{type:'string'},default:{type:'string'},required:{type:'boolean'}},required:['name','label']}},steps:{type:'array',items:{type:'object',properties:{timeoutSeconds:{type:'integer',minimum:1,maximum:3600},needs:{type:'array',maxItems:8,items:{type:'integer',minimum:0},description:'The order of earlier steps that must finish before this step (starts at 0). If not given, the previous step; an empty array forks from the start. Steps run in order.'},type:{type:'string',enum:['npm','git-status','git-fetch','git-pull','git-switch','git-merge','git-stage-tracked','git-commit','git-push','personal-publish','task-transition','task-comment','approval','notify','service-start','service-stop','check-preflight','check-version','check-conflicts','cleanup-builds','report-handoff','report-usage','report-team']},script:{type:'string'},branch:{type:'string'},source:{type:'string'},message:{type:'string'},task:{type:'string',description:'Task key or {{variable}} (e.g. ARKE-12)'},to:{type:'string',enum:['in_progress','in_test','in_review','blocked'],description:'task-transition target status (no Done)'},text:{type:'string'},port:{type:'integer'},keep:{type:'integer',minimum:1,maximum:5}},required:['type']}}},[]],
  [
    "workflow_create",
    "recipes",
    "Creates an npm script sequence. If automatic=true it advances in the background; humanReview=true adds a separate human review at the end",
    {
      name: { type: "string" },
      scripts: { type: "array", items: { type: "string" } },
      automatic: { type: "boolean" },
      humanReview: { type: "boolean" },
    },
    ["name", "scripts"],
  ],
  [
    "workflow_next",
    "recipes",
    "Advances the project's workflow step; cannot approve a human review",
    { id: { type: "string" } },
    ["id"],
  ],
  [
    "git_status",
    "git-read",
    "Returns the project's actual Git status, read-only",
    {},
  ],
  [
    "git_diff",
    "git-read",
    "Returns the project's unstaged Git diff, read-only",
    {},
  ],
  [
    "runs_list",
    "recipes",
    "Returns this project's recipe results; output stays private",
    {},
  ],
  [
    "recipe_plan",
    "recipes",
    "Shows an npm recipe's command and pre/post effects without running it",
    { script: { type: "string" } },
    ["script"],
  ],
  [
    "recipe_run",
    "recipes",
    "Runs an npm recipe with a single-use current plan; does not call a model",
    { planId: { type: "string" }, taskId: { type: "string" } },
    ["planId"],
  ],
  [
    "extension_list",
    "packages",
    "Returns the ArkeLab-wide catalog of ready-made skills/extensions and their per-scope status in this project (ponytail, i-have-adhd, context-mode)",
    {},
  ],
  [
    "extension_set",
    "packages",
    "Turns a catalog record on, off or back to inherit in this project's scope chain (global, project); does not write to project files, extension.plan is needed to apply",
    {
      scope: { type: "string", enum: ["global", "project"] },
      toolId: { type: "string" },
      state: { type: "string", enum: ["on", "off", "inherit"] },
    },
    ["scope", "toolId", "state"],
  ],
  [
    "extension_add",
    "packages",
    "Adds a new personal tool (skill, document, hook or MCP). If you need to change someone else's role/template/add-on package or ArkeLab content, don't change the record: use this tool with manifest.target {kind: role|template|addon, id} (summary, pros, cons, trigger required; your own extension is on for you automatically), then extension_share and publish; it shows on the Ready-made tools screen and starts off. For a skill on GitHub don't give content, give manifest.link {repo, ref, path} (path can be a file or folder; a folder for a multi-file skill). Classify: mode always (a behavior rule valid in every session only) or on-demand (default) and write a concrete trigger; if unsure ask the user. runs and a command are required for hook/MCP",
    {
      manifest: { type: "object", description: "{id,name,type:doc|skill|hook|mcp,summary,trigger,mode?,pros,cons,file,target?:{kind,id},runs?,hook?,mcp?}" },
      content: { type: "string", description: "The content of the file in the file field (skill/document text or hook/MCP description). Leave empty if manifest.link is given" },
      enable: { type: "string", enum: ["project", "global"], description: "If given, turns the tool on in this scope immediately, downloads the content and writes it to the project (installs for the user)" },
    },
    ["manifest"],
  ],
  [
    "extension_share",
    "packages",
    "Prepares a file plan that writes a personal tool as plugins/<author>/<id>/ files into the ArkeLab source project to reach everyone; apply separately with package.apply, then the normal publish flow",
    { id: { type: "string" } },
    ["id"],
  ],
  [
    "extension_remove",
    "packages",
    "Deletes a personal tool you added and clears its state in scopes",
    { id: { type: "string" } },
    ["id"],
  ],
  [
    "extension_plan",
    "packages",
    "Prepares the active catalog state as a file plan for project files (.claude/settings.local.json, arkelab-scope.md); apply separately with package.apply",
    { providers: { type: "array", items: { type: "string", enum: ["claude", "codex", "gemini"] } } },
  ],
  [
    "packages_list",
    "packages",
    "Returns the parameter schemas of reviewed local file packages",
    {},
  ],
  [
    "package_plan",
    "packages",
    "Prepares the project file diff with the selected version and schema parameters",
    {
      bundleId: { type: "string" },
      version: { type: "string" },
      parameters: { type: "object" },
    },
    ["bundleId", "version"],
  ],
  [
    "package_apply",
    "packages",
    "Applies this token's project plan with a hash check; existing conflicts need a decision",
    {
      id: { type: "string" },
      hash: { type: "string" },
      resolutions: { type: "object" },
    },
    ["id", "hash"],
  ],
  [
    "migration_plan",
    "packages",
    "Plans a command-free JSON/text migration in the project scope; applied separately with package.apply",
    { manifest: { type: "string" } },
    ["manifest"],
  ],
  [
    "dependency_plan",
    "packages",
    "Plans a package.json version diff; does no install or lock update",
    {
      name: { type: "string" },
      from: { type: "string" },
      to: { type: "string" },
      section: { type: "string" },
    },
    ["name", "from", "to"],
  ],
])
  tools.push({
    name,
    permission,
    description,
    inputSchema: { type: "object", properties, required },
  });
tools.push(
  { name: 'company_catalog', description: 'Returns the role, template and add-on package name/ID index; does not read the full rules', inputSchema: { type: 'object', properties: {} } },
  { name: 'company_suggest', description: 'Suggests editable product parts, templates and roles from the project definition; does not save', inputSchema: { type: 'object', properties: { description: { type: 'string' } }, required: ['description'] } },
  { name: 'company_projectPlan', permission: 'team', description: 'Previews the plan to add a new project from an existing folder or create it in a parent folder; does not change anything yet', inputSchema: { type: 'object', properties: { mode: { type: 'string', enum: ['attach', 'create'] }, folder: { type: 'string' }, name: { type: 'string' }, purpose: { type: 'string' }, selection: { type: 'object' } }, required: ['mode', 'folder', 'name', 'selection'] } },
  { name: 'company_projectApply', permission: 'team', description: 'Applies the project setup plan reviewed in the same agent session', inputSchema: { type: 'object', properties: { id: { type: 'string' }, hash: { type: 'string' } }, required: ['id', 'hash'] } },
  { name: 'company_record', description: 'Returns a single role, template, add-on package or company record chosen from the index; md documents come as a name list, read one document\'s content with doc', inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['company', 'role', 'template', 'addon'] }, id: { type: 'string' }, doc: { type: 'string', description: 'Name or ID of the md document to read' } }, required: ['kind'] } },
  { name: 'company_brief', description: 'Returns this project\'s company, template, add-on package, role and resource links; if roleId is given the md list is narrowed to that role', inputSchema: { type: 'object', properties: { roleId: { type: 'string', description: 'ARKELAB_ROLE_ID value' } } } },
  { name: 'company_review', permission: 'team', description: 'PM only: the project\'s team report. Roles, measured tokens, sample task scores, stale md, conflicts, prompt size, task states, recent reports and the derived gap list', inputSchema: { type: 'object', properties: {} } },
  { name: 'company_sessions', description: 'Returns the live role terminals in the project and short recent output for the PM', inputSchema: { type: 'object', properties: {} } },
  { name: 'company_dispatch', permission: 'team', description: 'Sends work to a linked specialist role only from the project PM session. Uses the live terminal of the same role or opens one with the preferred Codex/Claude model. Review and security audit should only be routed on user request.', inputSchema: { type: 'object', properties: { roleId: { type: 'string' }, instruction: { type: 'string' }, taskId: { type: 'string', description: 'The task card the work is linked to (Jira key or ID); details and the handoff note are kept there' }, distribution: { type: 'string', enum: ['auto', 'codex', 'claude', 'balanced'], description: 'Provider choice for this job: auto by remaining limit, codex/claude that one only, balanced even split. If not given, the project default' } }, required: ['roleId', 'instruction'] } },
  { name: 'company_report', permission: 'team', description: 'Reports the specialist role\'s work result to the same project\'s PM terminal; the PM summarizes for the user', inputSchema: { type: 'object', properties: { status: { type: 'string', enum: ['done', 'blocked', 'findings', 'handoff'] }, summary: { type: 'string' } }, required: ['status', 'summary'] } },
  { name: 'company_plan', permission: 'team', description: 'Prepares a company/role/template/add-on package/project team change as a preview plan; does not save. A new record is saved under your name. Someone else\'s record cannot be changed: for that, give an extension with a target via extension_add', inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['company', 'role', 'template', 'addon', 'project-team'] }, action: { type: 'string', enum: ['save', 'remove'] }, values: { type: 'object' } }, required: ['kind', 'values'] } },
  { name: 'company_apply', permission: 'team', description: 'Applies the company plan previewed in this session with a hash', inputSchema: { type: 'object', properties: { id: { type: 'string' }, hash: { type: 'string' } }, required: ['id', 'hash'] } },
);
// The app may restart on another port while this terminal lives on; the pointer file always holds the current address.
function currentEndpoint() {
  const file = process.env.ARKELAB_ENDPOINT_FILE;
  if (file) {
    try {
      const saved = JSON.parse(require("node:fs").readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
      if (typeof saved.endpoint === "string") return saved.endpoint;
    } catch {
      /* fall back to the address this terminal was started with */
    }
  }
  return process.env.ARKELAB_ENDPOINT;
}
async function call(action, args) {
  if (!process.env.ARKELAB_ENDPOINT || !process.env.ARKELAB_TOKEN)
    throw Error(
      "Enable agent tools in the ArkeLab profile and open a new terminal",
    );
  const endpoint = new URL(currentEndpoint());
  if (endpoint.hostname !== "127.0.0.1" || endpoint.protocol !== "http:")
    throw Error("Invalid local bridge address");
  const response = await fetch(endpoint.origin + "/action", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + process.env.ARKELAB_TOKEN,
    },
    body: JSON.stringify({ action, args }),
  });
  const data = await response.json();
  if (!response.ok || data.error)
    throw Object.assign(Error(data.error || "Tool request failed"), data.code ? { code: data.code } : {});
  return data.result;
}
async function main() {
  const command = process.argv[2];
  if (command === "mcp") {
    const readline = require("node:readline").createInterface({
      input: process.stdin,
      crlfDelay: Infinity,
    });
    let initialized = false;
    for await (const line of readline) {
      let req;
      try {
        if (Buffer.byteLength(line) > 256 * 1024)
          throw Error("Request too large");
        req = JSON.parse(line);
        if (req.id === undefined) continue;
        let result;
        if (req.method === "initialize") {
          initialized = true;
          result = {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "arkelab-scoped-tools", version: "0.8.0" },
          };
        } else if (!initialized) throw Error("initialize required first");
        else if (req.method === "ping") result = {};
        else if (req.method === "tools/list") {
          const allowed = await call("tools.list", {});
          result = {
            tools: tools
              .filter((t) => allowed.includes(t.name))
              .map(({ permission, ...tool }) => tool),
          };
        } else if (req.method === "tools/call") {
          const tool = tools.find((t) => t.name === req.params?.name);
          if (!tool) throw Error("Unknown tool");
          try {
            const data = await call(
              tool.name.replace("_", "."),
              req.params.arguments || {},
            );
            result = {
              content: [{ type: "text", text: JSON.stringify(data) }],
            };
          } catch (e) {
            result = {
              isError: true,
              content: [{ type: "text", text: e.message }],
            };
          }
        } else throw Error("Unsupported MCP method");
        process.stdout.write(
          JSON.stringify({ jsonrpc: "2.0", id: req.id, result }) + "\n",
        );
      } catch (e) {
        if (req?.id !== undefined)
          process.stdout.write(
            JSON.stringify({
              jsonrpc: "2.0",
              id: req.id,
              error: { code: -32602, message: e.message },
            }) + "\n",
          );
      }
    }
  } else if (command === "hook.gate") {
    // PreToolUse/BeforeTool hook: exit 2 blocks the tool call and shows stderr to the agent.
    if (!process.env.ARKELAB_ENDPOINT || !process.env.ARKELAB_TOKEN) return;
    let raw = "";
    for await (const chunk of process.stdin) raw += chunk;
    let input = {};
    try { input = JSON.parse(raw || "{}"); } catch { /* unparseable input is treated as a write below */ }
    if (!require("./task-gate-hook.cjs").isMutating(input) && Object.keys(input).length) return;
    let gate;
    try { gate = await call("task.gate", {}); }
    catch (e) {
      // The app no longer knows this terminal (restart, idle expiry) or is not running: the terminal is
      // detached from ArkeLab and is treated like an outside agent, which the gate does not cover.
      if (e.code === "session-detached" || e.cause?.code === "ECONNREFUSED") {
        process.stderr.write("ArkeLab task gate not applied: the terminal is not linked to an ArkeLab session (" + e.message + "). External agent rules apply.\n");
        return;
      }
      gate = { open: false, reason: "Could not verify the task gate: " + e.message };
    }
    if (!gate.open) {
      process.stderr.write(
        "ArkeLab task gate: " + gate.reason + "."+"\n"+"A single call before writing code: task.start {title} (similar work scan, create, claim and In Progress transition). Separate steps: task.check, task.create, task.claim, task.transition."+"\n",
      );
      process.exitCode = 2;
    }
  } else if (command === "help" || !command) {
    process.stdout.write(
      'ArkeLab CLI\nnode "$ARKELAB_CLI_PATH" <action> <JSON args>\nBasic: project.info, tasks.list, task.start, task.check, task.create, task.claim, task.gate, task.transitions, task.transition, task.get, task.move, task.update, task.comment, context.search, file.read, file.write, template.plan, template.create\nWith extra explicit permission: git.status, git.diff, runs.list, recipe.plan, recipe.run, packages.list, package.plan, package.apply, extension.list, extension.set, extension.plan\npackages.list returns parameter schemas. recipe.run takes a single-use planId; package.apply requires the reviewed id/hash and conflict decisions.\nNew flow: tools.list, definition.plan, reuse.propose/save/export, service.list/plan/start/stop, workflow.create/list/next, development.worktree. Local profile permissions are required.\nMCP stdio: node "$ARKELAB_CLI_PATH" mcp\nTool permission must be on in the profile preference; a new terminal is needed for extra permissions.\n',
    );
  } else
    process.stdout.write(
      JSON.stringify(
        await call(command, process.argv[3] ? JSON.parse(process.argv[3]) : {}),
        null,
        2,
      ) + "\n",
    );
}
if (require.main === module)
  main().catch((e) => {
    process.stderr.write(e.message + "\n");
    process.exitCode = 1;
  });
module.exports = { call, tools };
