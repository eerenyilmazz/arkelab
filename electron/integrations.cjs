const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
function jiraConfig(a) {
  const url = new URL(a.site);
  if (
    url.protocol !== "https:" || url.username || url.password || url.port ||
    !url.hostname.endsWith(".atlassian.net") || url.pathname !== "/" ||
    url.search || url.hash
  ) throw Error("The Jira Cloud site address must be in the form https://team.atlassian.net");
  if (!/^[A-Z][A-Z0-9_]{0,30}$/.test(a.projectKey) ||
      typeof a.email !== "string" || !a.email.includes("@"))
    throw Error("Invalid Jira project key or email");
  return { site: url.origin, email: a.email, projectKey: a.projectKey };
}
class Integrations {
  constructor(services, safeStorage, fetcher = fetch) {
    this.s = services;
    this.safe = safeStorage;
    this.fetch = fetcher;
  }
  save(a) {
    this.s.project(a.projectId);
    if (!["jira", "github"].includes(a.type))
      throw Error("Invalid connection type");
    if (typeof a.token !== "string" || !a.token.trim() || a.token.length > 2000)
      throw Error("API token required");
    if (!this.safe.isEncryptionAvailable())
      throw Error(
        "The operating system's secure storage is unavailable; the token was not saved",
      );
    const id = randomUUID();
    let config;
    if (a.type === "jira") {
      config = jiraConfig(a);
    } else {
      if (
        typeof a.repo !== "string" ||
        !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(a.repo)
      )
        throw Error("Use the owner/repo format");
      config = { repo: a.repo };
    }
    const folder = path.join(path.dirname(this.s.file), "credentials");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, id + ".bin"),
      this.safe.encryptString(a.token.trim()),
      { flag: "wx" },
    );
    this.s.data.integrations.push({
      id,
      type: a.type,
      projectId: a.projectId,
      ...config,
      ui: true,
      agent: false,
      automation: false,
      background: false,
      cache: null,
      lastSync: null,
      error: null,
    });
    // A local-only board would hide the issues this connection brings in, so it starts showing both.
    const project = this.s.project(a.projectId);
    if (a.type === "jira" && !["jira", "mixed"].includes(project.taskSource)) project.taskSource = "mixed";
    return this.s.save();
  }
  async verifyJira(a) {
    this.s.project(a.projectId);
    const config = jiraConfig(a);
    if (typeof a.token !== "string" || !a.token.trim() || a.token.length > 2000)
      throw Error("API token required");
    const auth = "Basic " + Buffer.from(config.email + ":" + a.token.trim()).toString("base64");
    const read = async (endpoint) => {
      const response = await this.fetch(config.site + endpoint, {
        method: "GET",
        headers: { Accept: "application/json", Authorization: auth, "User-Agent": "ArkeLab/0.2" },
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw Error(`Could not verify the Atlassian account or project access (HTTP ${response.status})`);
      return response.json();
    };
    const account = await read("/rest/api/3/myself");
    if (!account.accountId) throw Error("Could not verify the Atlassian account ID");
    if (account.emailAddress && account.emailAddress.toLowerCase() !== config.email.toLowerCase())
      throw Error("The token belongs to a different Atlassian email account");
    const project = await read(`/rest/api/3/project/${encodeURIComponent(config.projectKey)}`);
    if (project.key !== config.projectKey || !project.id)
      throw Error("Could not verify the Jira project on this account");
    return {
      site: config.site,
      email: config.email,
      accountId: account.accountId,
      accountName: account.displayName || config.email,
      projectKey: project.key,
      projectName: project.name || project.key,
      projectId: String(project.id),
    };
  }
  async connect(a) {
    if (a.type !== "jira") return this.save(a);
    if (this.s.data.integrations.some((c) => c.projectId === a.projectId && c.type === "jira" && c.ui))
      throw Error("This project has an active Jira connection; close it first");
    const verified = await this.verifyJira(a);
    if (a.expectedAccountId && a.expectedAccountId !== verified.accountId)
      throw Error("The Atlassian account changed after verification; verify again");
    if (a.expectedProjectId && a.expectedProjectId !== verified.projectId)
      throw Error("The Jira project changed after verification; verify again");
    this.save(a);
    Object.assign(this.s.data.integrations.at(-1), {
      accountId: verified.accountId,
      accountName: verified.accountName,
      projectName: verified.projectName,
      remoteProjectId: verified.projectId,
      verifiedAt: new Date().toISOString(),
    });
    return this.s.save();
  }
  async verifyConnected(id) {
    const c = this.connection(id);
    if (c.type !== "jira" || !c.ui) throw Error("An active Jira connection is required");
    const [account, project] = await Promise.all([
      this.request(c, "/rest/api/3/myself"),
      this.request(c, `/rest/api/3/project/${encodeURIComponent(c.projectKey)}`),
    ]);
    if (!account.accountId || project.key !== c.projectKey || !project.id)
      throw Error("Could not verify the Atlassian account or Jira project");
    Object.assign(c, {
      accountId: account.accountId,
      accountName: account.displayName || c.email,
      projectName: project.name || project.key,
      remoteProjectId: String(project.id),
      verifiedAt: new Date().toISOString(),
    });
    return this.s.save();
  }
  connection(id) {
    const c = this.s.data.integrations.find((c) => c.id === id);
    if (!c) throw Error("Connection not found");
    this.s.project(c.projectId);
    return c;
  }
  async request(c, endpoint, options = {}) {
    const token = this.safe.decryptString(
      fs.readFileSync(
        path.join(path.dirname(this.s.file), "credentials", c.id + ".bin"),
      ),
    );
    const base = c.type === "jira" ? c.site : "https://api.github.com";
    const headers = { Accept: "application/json", "User-Agent": "ArkeLab/0.2" };
    headers.Authorization =
      c.type === "jira"
        ? "Basic " + Buffer.from(c.email + ":" + token).toString("base64")
        : "Bearer " + token;
    if (c.type === "github") headers["X-GitHub-Api-Version"] = "2022-11-28";
    if (options.body) headers["Content-Type"] = "application/json";
    if (options.form) headers["X-Atlassian-Token"] = "no-check";
    const method = options.method || "GET";
    const jiraRead = c.type === "jira" && method === "GET";
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await this.fetch(base + endpoint, {
          method,
          body: options.form || (options.body ? JSON.stringify(options.body) : undefined),
          headers,
          redirect: "error",
          signal: AbortSignal.timeout(jiraRead ? 8000 : 20000),
        });
      } catch (error) {
        if (!jiraRead || error.name !== "TimeoutError") throw error;
        if (!attempt) continue;
        throw Error("Jira did not respond. The last sync is kept.", { cause: error });
      }
      if (response.ok) return response.status === 204 ? null : response.json();

      const retryHeader = response.headers?.get("retry-after");
      const retry = /^\d+$/.test(retryHeader || "")
        ? Number(retryHeader)
        : (Date.parse(retryHeader) - Date.now()) / 1000;
      const unavailable = c.type === "jira" && response.status === 503;
      const delay = Math.max(retry > 0 ? retry * 1000 : 0, 300 * 2 ** attempt + Math.random() * 150);
      if (unavailable && method === "GET" && attempt < 2 && delay <= 5000) {
        await response.body?.cancel();
        await wait(delay);
        continue;
      }
      const hint = unavailable ? "Jira is temporarily unable to respond"
        : response.status === 401 || response.status === 403 ? "Identity/permission check required"
        : response.status === 429 ? "Service limit" : "";
      const e = Error(`Service HTTP ${response.status}${hint ? " · " + hint : ""}`);
      e.status = response.status;
      if (Number.isFinite(retry) && retry > 0) e.retryAfter = Math.min(retry, 3600);
      throw e;
    }
  }
  async sync(id, { partial = false } = {}) {
    const c = this.connection(id);
    if (!c.ui) throw Error("The connection's UI access is off");
    try {
      if (c.type === "jira") {
        partial = partial && !!c.cache?.issues && !c.cache.incomplete && !!c.lastSync &&
          (!c.boardId || c.cache.boardFilterId > 0);
        let filterId = c.boardId && partial ? c.cache.boardFilterId : c.filterId;
        let board;
        if (c.boardId && !partial) {
          board = await this.request(
            c,
            `/rest/agile/1.0/board/${c.boardId}/configuration`,
          );
          filterId = Number(board.filter?.id);
          if (!Number.isSafeInteger(filterId) || filterId < 1)
            throw Error("Could not verify the board filter");
        }
        let next = null,
          issues = [],
          incomplete = false;
        for (let page = 0; page < 20; page++) {
          const query = new URLSearchParams({
            jql: `project = "${c.projectKey}"${filterId ? " AND filter = " + filterId : ""}${partial ? " AND updated >= -10m" : ""} ORDER BY updated DESC`,
            fields: "summary,status,updated,assignee,created,duedate",
            maxResults: "100",
          });
          if (next) query.set("nextPageToken", next);
          const data = await this.request(c, "/rest/api/3/search/jql?" + query);
          issues.push(...(data.issues || []));
          next = data.nextPageToken;
          if (!next) break;
          if (page === 19) incomplete = true;
        }
        const boardColumns = !partial && await require("./jira-board-columns.cjs").readJiraColumns(this.request.bind(this), c, board);
        if (!this.s.data.projects.some(project => project.id === c.projectId)) return c;
        if (boardColumns) c.jiraColumns = boardColumns;
        const records = issues
            .filter(
              (i) =>
                typeof i.key === "string" &&
                i.key.startsWith(c.projectKey + "-") &&
                /^\w+-[1-9][0-9]*$/.test(i.key),
            )
            .map((i) => ({
              key: i.key,
              title: i.fields?.summary || i.key,
              status: i.fields?.status?.name || "Unknown",
              statusId: i.fields?.status?.id || null,
              category: i.fields?.status?.statusCategory?.key || "undefined",
              updated: i.fields?.updated,
              created: i.fields?.created,
              due: i.fields?.duedate || null,
              assignee: i.fields?.assignee?.displayName || null,
              assigneeId: i.fields?.assignee?.accountId || null,
            }));
        const byKey = new Map(records.map(issue => [issue.key, issue]));
        if (partial) {
          for (const issue of c.cache.issues) {
            if (!byKey.has(issue.key)) byKey.set(issue.key, issue);
          }
        }
        c.cache = { issues: [...byKey.values()], incomplete, boardFilterId: c.boardId ? filterId : undefined };
        const tasksByRemoteId = new Map(this.s.data.tasks.filter(task => task.integrationId === c.id || task.remoteId?.startsWith(c.id + ":")).map(task => [task.remoteId, task]));
        for (const issue of records) {
          const remoteId = c.id + ":" + issue.key;
          let task = tasksByRemoteId.get(remoteId);
          if (task?.remoteUpdatedAt && Date.parse(task.remoteUpdatedAt) > Date.parse(issue.updated)) continue;
          if (task?.jiraAcceptedFromUpdated && task.jiraAcceptedFromUpdated === issue.updated &&
            task.remoteStatusId !== String(issue.statusId)) continue;
          if (task) delete task.jiraAcceptedFromUpdated;
          if (!task) {
            task = {
              id: randomUUID(),
              projectId: c.projectId,
              source: "jira",
              remoteId,
              integrationId: c.id,
              createdAt: new Date().toISOString(),
            };
            this.s.data.tasks.push(task);
          }
          Object.assign(task, {
            key: issue.key,
            title: issue.key + " · " + issue.title,
            status: require("./task-board.cjs").migrateStatus(
              require("./task-board.cjs").columnForJiraStatus(issue.status) ||
                c.statusMapping?.[issue.category] ||
                (issue.category === "done"
                  ? "done"
                  : issue.category === "indeterminate"
                    ? "in_progress"
                    : "todo"),
            ),
            remoteStatus: issue.status,
            remoteStatusId: issue.statusId ? String(issue.statusId) : null,
            remoteUpdatedAt: issue.updated,
            dueAt: issue.due,
            ...(issue.created ? { createdAt: issue.created } : {}),
            assignee: issue.assignee,
            remoteAssigneeId: issue.assigneeId,
          });
        }
      } else {
        const repo = c.repo.split("/").map(encodeURIComponent).join("/");
        const [pulls, runs] = await Promise.all([
          this.request(c, `/repos/${repo}/pulls?state=open&per_page=50`),
          this.request(c, `/repos/${repo}/actions/runs?per_page=20`),
        ]);
        c.cache = {
          pulls: pulls.map((p) => ({
            number: p.number,
            title: p.title,
            state: p.state,
            url: p.html_url,
            draft: p.draft,
          })),
          runs: (runs.workflow_runs || []).map((r) => ({
            id: r.id,
            name: r.name,
            status: r.status,
            conclusion: r.conclusion,
            url: r.html_url,
          })),
          incomplete: pulls.length === 50,
        };
      }
      c.lastSync = new Date().toISOString();
      c.error = null;
    } catch (e) {
      if (partial && (e.cause?.name === "TimeoutError" || (e.status === 503 && !e.retryAfter)))
        return this.sync(id);
      c.error = {
        message: e.message,
        at: new Date().toISOString(),
        temporary: !e.status || e.status === 429 || e.status >= 500,
        retryAfter: e.retryAfter,
      };
    }
    this.s.save();
    return c;
  }
  toggle(id, enabled) {
    const c = this.connection(id);
    c.ui = !!enabled;
    return this.s.save();
  }
}
Object.assign(Integrations.prototype, require("./jira-outbox.cjs"));
Object.assign(Integrations.prototype, require("./jira-tasks.cjs"));
module.exports = { Integrations };
