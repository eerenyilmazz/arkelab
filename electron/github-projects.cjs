const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const exec = require("node:util").promisify(require("node:child_process").execFile);
const { githubRepo } = require("./git-pr.cjs");

const api = "https://api.github.com";
const repoName = /^[a-z\d][a-z\d-]{0,38}\/[\w.-]{1,100}$/i;
const loginName = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
const accessLevels = new Set(["pull", "push"]);
const projectSyncs = new WeakMap();
const teamSyncs = new WeakMap();
// Organization-managed project (auto-clone of a shared private repository). Off unless set, e.g. ARKELAB_TEAM_REPO=my-org/my-repo.
const TEAM_REPO = process.env.ARKELAB_TEAM_REPO || "";
const TEAM_ORG = TEAM_REPO.split("/")[0];

function repoInfo(repo) {
  if (!repoName.test(repo?.full_name || "") || !Number.isSafeInteger(repo.id))
    throw Error("Invalid GitHub repository");
  return {
    id: repo.id, name: repo.full_name, owner: repo.owner?.login,
    organization: repo.owner?.type === "Organization",
    visibility: repo.visibility || (repo.private ? "private" : "public"),
    admin: repo.permissions?.admin === true,
  };
}

async function git(args, { cwd, token } = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(GIT_(CONFIG|DIR$|COMMON_DIR$|WORK_TREE$|INDEX_FILE$|OBJECT_DIRECTORY$|ALTERNATE_OBJECT_DIRECTORIES$|TRACE|CURL_VERBOSE$|SSL_NO_VERIFY$)|GH_TOKEN$|GITHUB_TOKEN$)/i.test(key)) delete env[key];
  }
  Object.assign(env, { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" });
  const options = [
    "-c", "credential.helper=", "-c", "http.followRedirects=false",
    "-c", "http.https://github.com/.sslVerify=true",
    "-c", "protocol.allow=never", "-c", "protocol.https.allow=always",
    "-c", "protocol.ext.allow=never", "-c", "protocol.file.allow=never",
    "-c", "protocol.ssh.allow=never", "-c", "protocol.http.allow=never",
  ];
  if (token) {
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "http.https://github.com/.extraHeader";
    env.GIT_CONFIG_VALUE_0 = "Authorization: Basic " + Buffer.from("x-access-token:" + token).toString("base64");
  }
  const { stdout } = await exec("git", [...options, ...args], {
    cwd, env, windowsHide: true, timeout: 120000, maxBuffer: 4 * 1024 * 1024,
  }).catch(() => { throw Error("The Git operation could not complete. Check the repository permission, remote address and connection."); });
  return stdout.trim();
}

class GithubProjects {
  constructor(services, safeStorage, { fetcher = fetch, runGit = git, active = () => true } = {}) {
    this.s = services;
    this.safe = safeStorage;
    this.fetch = fetcher;
    this.git = runGit;
    this.active = active;
    this.file = path.join(path.dirname(services.file), "credentials", "github-account.bin");
  }
  checkActive() {
    if (!this.active()) throw Error("The active profile changed");
  }
  status() {
    const account = this.s.data.githubAccount;
    if (!account || !fs.existsSync(this.file)) return { connected: false };
    return {
      connected: true,
      login: account.login,
      avatarUrl: Number.isSafeInteger(account.id) && account.id > 0
        ? `https://avatars.githubusercontent.com/u/${account.id}?v=4&s=64`
        : null,
    };
  }
  token() {
    if (!this.status().connected) throw Error("Connect the GitHub account from My account");
    if (!this.safe.isEncryptionAvailable() || this.safe.getSelectedStorageBackend?.() === "basic_text")
      throw Error("The operating system's secure password store is unavailable");
    return this.safe.decryptString(fs.readFileSync(this.file));
  }
  async request(route, token, method = "GET", body) {
    this.checkActive();
    const response = await this.fetch(api + route, {
      method, redirect: "error", signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    this.checkActive();
    if (!response.ok) throw Object.assign(
      Error("GitHub rejected the request (HTTP " + response.status + "). Check the account and repository permissions."),
      { status: response.status },
    );
    return response.status === 204 ? null : response.json();
  }
  async pages(route, token) {
    const records = [];
    for (let page = 1; page <= 20; page++) {
      const rows = await this.request(route + (route.includes("?") ? "&" : "?") + "per_page=100&page=" + page, token);
      if (!Array.isArray(rows)) throw Error("Invalid GitHub catalog reply");
      records.push(...rows);
      if (rows.length < 100) return records;
    }
    throw Error("The GitHub catalog is too large. Limit the access key to the repositories you need.");
  }
  async connect(value, signal) {
    const token = typeof value === "string" ? value.trim() : "";
    if (!/^[A-Za-z0-9_]{20,512}$/.test(token)) throw Error("Could not verify the GitHub session info");
    if (!this.safe.isEncryptionAvailable() || this.safe.getSelectedStorageBackend?.() === "basic_text")
      throw Error("The operating system's secure password store is unavailable");
    const account = await this.request("/user", token);
    signal?.throwIfAborted();
    this.checkActive();
    if (!loginName.test(account?.login || "") || !Number.isSafeInteger(account.id)) throw Error("Could not verify the GitHub account");
    const bound = this.s.data.githubAccount;
    if (bound?.id !== undefined && bound.id !== account.id && this.s.data.projects.some(p => p.github))
      throw Error("To switch to another GitHub account, remove the GitHub project links in this profile");
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + "." + randomUUID() + ".tmp";
    try {
      fs.writeFileSync(tmp, this.safe.encryptString(token), { flag: "wx", mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } finally { fs.rmSync(tmp, { force: true }); }
    this.s.data.githubAccount = { id: account.id, login: account.login };
    this.s.save();
    return this.status();
  }
  disconnect() {
    this.checkActive();
    fs.rmSync(this.file, { force: true });
    delete this.s.githubTeamAccess;
    return this.status();
  }
  teamStatus() {
    const state = this.s.githubTeamStatus;
    if (state?.state === "ready" && (this.s.githubTeamAccess?.expiresAt || 0) <= Date.now()) return { state: "idle" };
    return state || { state: "idle" };
  }
  async syncOrganizationProject(workspace) {
    if (!this.status().connected) return this.teamStatus();
    if (!teamSyncs.has(this.s)) {
      this.s.githubTeamStatus = { state: "checking" };
      const work = this.checkOrganizationProject(workspace).catch(error => {
        if (this.active()) this.s.githubTeamStatus = { state: "error", message: error.message };
        return this.teamStatus();
      }).finally(() => teamSyncs.delete(this.s));
      teamSyncs.set(this.s, work);
    }
    return teamSyncs.get(this.s);
  }
  async checkOrganizationProject(workspace) {
    if (!TEAM_REPO) return this.s.githubTeamStatus = { state: "unavailable" };
    const token = this.token();
    const matches = await this.pages("/user/repos?affiliation=organization_member&visibility=private", token);
    this.checkActive();
    if (token !== this.token()) throw Error("The GitHub session changed");
    const entry = matches.find(repo => repo.full_name?.toLowerCase() === TEAM_REPO.toLowerCase()
      && repo.owner?.type === "Organization" && repo.permissions?.pull === true
      && (repo.visibility === "private" || (repo.visibility === undefined && repo.private === true)));
    if (!entry) {
      delete this.s.githubTeamAccess;
      return this.s.githubTeamStatus = { state: "unavailable" };
    }
    const repo = repoInfo(entry);
    this.s.githubTeamAccess = { repoId: repo.id, expiresAt: Date.now() + 6 * 60000 };
    let project = this.s.data.projects.find(item => item.github?.id === repo.id);
    if (!project && this.s.data.githubTeamProjectId) return this.s.githubTeamStatus = { state: "detached" };
    if (!project) {
      const imported = await this.cloneRepository(repo, workspace, false, token, { organizationManaged: true, sync: true });
      project = this.s.data.projects.find(item => item.id === imported.projectId);
    } else if (!project.github.organizationManaged) {
      project.github.organizationManaged = true;
      this.s.save();
    }
    this.checkActive();
    if (token !== this.token()) throw Error("The GitHub session changed");
    if (this.s.data.githubTeamProjectId !== project.id) {
      this.s.data.githubTeamProjectId = project.id;
      this.s.save();
    }
    return this.s.githubTeamStatus = { state: "ready", projectId: project.id, sync: project.github.sync };
  }
  async signedTeamFile(token) {
    const file = await this.request("/repos/" + TEAM_REPO + "/contents/arkelab-team/members.json?ref=main", token);
    if (file?.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string" || file.content.length > 2800000)
      throw Error("Could not get the GitHub signed team record");
    return Buffer.from(file.content, "base64");
  }
  async catalog(mobile = false) {
    const token = this.token();
    const [repos, orgs] = await Promise.all([
      this.pages("/user/repos?affiliation=owner,collaborator,organization_member&sort=updated", token),
      this.pages("/user/orgs", token).catch(() => []),
    ]);
    const linked = new Map(this.s.data.projects.filter(p => p.github).map(p => [p.github.id, p]));
    const repositories = repos.map(repoInfo).filter(repo => !mobile || linked.get(repo.id)?.mobileAccess !== false);
    return {
      ...this.status(),
      organizations: [...new Set([...orgs.map(o => o.login), ...repositories.filter(r => r.organization).map(r => r.owner)])].sort(),
      repositories: repositories.map(repo => ({
        ...repo,
        projectId: linked.get(repo.id)?.id || null,
        sync: linked.get(repo.id)?.github.sync === true,
      })),
    };
  }
  async repository(name, token) {
    if (typeof name !== "string" || !repoName.test(name) || name.split("/")[1].split(".").every(part => !part))
      throw Error("The GitHub repository must be in owner/repo format");
    return repoInfo(await this.request("/repos/" + name, token));
  }
  record(project, repo, mobile, options = {}) {
    project.github = { id: repo.id, name: repo.name, visibility: repo.visibility, sync: false, ...options };
    if (project.mobileAccess === undefined && !mobile) project.mobileAccess = false;
    this.s.save();
    return { projectId: project.id, name: project.name };
  }
  async import(name, workspace, mobile = false) {
    const token = this.token();
    const repo = await this.repository(name, token);
    return this.cloneRepository(repo, workspace, mobile, token);
  }
  async cloneRepository(repo, workspace, mobile, token, options) {
    if (this.s.data.projects.some(p => p.github?.id === repo.id))
      throw Error("This GitHub repository is already linked in the profile");
    if (!repoName.test(repo.name)) throw Error("Invalid GitHub repository name");
    const [owner, namePart] = repo.name.split("/");
    const container = path.join(workspace, "github");
    fs.mkdirSync(container, { recursive: true });
    const folder = fs.mkdtempSync(path.join(container, owner + "-" + namePart + "-"));
    try {
      await this.git(["clone", "--", this.url(repo), folder], { token });
      this.checkActive();
      if (token !== this.token()) throw Error("The GitHub session changed");
      if (this.s.data.projects.some(p => p.github?.id === repo.id)) throw Error("This GitHub repository is already linked in the profile");
      const project = this.s.addProject(folder);
      project.name = namePart;
      return this.record(project, repo, mobile, options);
    } catch (error) {
      if (!this.s.data.projects.some(p => p.path === folder)) fs.rmSync(folder, { recursive: true, force: true });
      throw error;
    }
  }
  async link(id) {
    const project = this.s.project(id);
    const cwd = project.path;
    const origin = await this.git(["remote", "get-url", "origin"], { cwd });
    const name = githubRepo(origin);
    if (!name) throw Error("The local project's GitHub origin address is required");
    const repo = await this.repository(name, this.token());
    if (this.s.project(id).path !== cwd) throw Error("The project's source folder changed");
    if (this.s.data.projects.some(p => p.id !== id && p.github?.id === repo.id))
      throw Error("This GitHub repository is already linked in the profile");
    return project.github?.id === repo.id ? { projectId: id, name: project.name } : this.record(this.s.project(id), repo, false);
  }
  project(id, mobile = false) {
    const project = this.s.project(id);
    if (!project.github || (mobile && project.mobileAccess === false)) throw Error("No GitHub access to this project");
    return project;
  }
  setSync(id, enabled, mobile) {
    if (typeof enabled !== "boolean") throw Error("Invalid sync selection");
    const project = this.project(id, mobile);
    project.github.sync = enabled;
    if (this.s.githubTeamStatus?.projectId === id) this.s.githubTeamStatus.sync = enabled;
    this.s.save();
    return { sync: enabled };
  }
  unlink(id) {
    const project = this.project(id);
    delete project.github;
    this.s.save();
    return { unlinked: true };
  }
  url(repo) { return "https://github.com/" + repo.name + ".git"; }
  async checkedRepo(id, mobile) {
    const project = this.project(id, mobile);
    const token = this.token();
    const repo = await this.repository(project.github.name, token);
    if (this.project(id, mobile) !== project || project.github.id !== repo.id) throw Error("The project's repository link changed");
    return { project, repo, token };
  }
  async sync(id, mobile) {
    if (!this.project(id, mobile).github.sync) throw Error("GitHub sync is off for this project");
    let pending = projectSyncs.get(this.s);
    if (!pending) projectSyncs.set(this.s, pending = new Map());
    if (!pending.has(id)) {
      const work = this.fetchProject(id, mobile).finally(() => pending.delete(id));
      pending.set(id, work);
    }
    const result = await pending.get(id);
    this.checkActive();
    this.project(id, mobile);
    return result;
  }
  async fetchProject(id, mobile) {
    const { project, repo, token } = await this.checkedRepo(id, mobile);
    const cwd = project.path;
    const origin = githubRepo(await this.git(["remote", "get-url", "origin"], { cwd }));
    this.checkActive();
    if (origin?.toLowerCase() !== repo.name.toLowerCase() || this.project(id, mobile).path !== cwd || !project.github.sync)
      throw Error("The project's GitHub sync settings changed");
    await this.git(["fetch", "--no-tags", "--", this.url(repo), "+refs/heads/*:refs/remotes/origin/*"], { cwd, token });
    this.checkActive();
    this.project(id, mobile);
    return { synced: true };
  }
  async autoSync() {
    if (!this.status().connected) return;
    for (const project of this.s.data.projects.filter(item => item.github?.sync)) {
      if (!this.active()) return;
      await this.sync(project.id, false).catch(() => {});
    }
  }
  async team(id, action, args, mobile) {
    const { repo, token } = await this.checkedRepo(id, mobile);
    if (repo.visibility !== "private" || !repo.admin) throw Error("Team management needs GitHub admin permission on a private repository");
    const base = "/repos/" + repo.name;
    if (action === "team") {
      const [people, invitations] = await Promise.all([
        this.pages(base + "/collaborators", token),
        this.pages(base + "/invitations", token),
      ]);
      return {
        organization: repo.organization,
        members: people.map(user => ({ login: user.login, role: user.role_name })),
        invitations: invitations.map(invite => ({ id: invite.id, login: invite.invitee?.login, role: invite.permissions })),
      };
    }
    if (action === "cancelInvite") {
      if (!Number.isSafeInteger(args.inviteId) || args.inviteId < 1) throw Error("Invalid invitation");
      await this.request(base + "/invitations/" + args.inviteId, token, "DELETE");
    } else {
      if (typeof args.login !== "string" || !loginName.test(args.login) || args.login.toLowerCase() === this.status().login.toLowerCase())
        throw Error("Enter a different GitHub username");
      const target = base + "/collaborators/" + args.login;
      if (action === "invite") {
        if (!accessLevels.has(args.role) || (!repo.organization && args.role !== "push")) throw Error("Invalid team role for the repository");
        await this.request(target, token, "PUT", { permission: args.role });
      } else await this.request(target, token, "DELETE");
    }
    return { changed: true };
  }
  async requireOrganizationOwner(token) {
    const account = this.s.data.githubAccount;
    const membership = await this.request("/user/memberships/orgs/" + TEAM_ORG, token);
    if (membership?.state !== "active" || membership.role !== "admin" ||
        membership.organization?.login?.toLowerCase() !== TEAM_ORG.toLowerCase() ||
        membership.user?.id !== account?.id || this.token() !== token) {
      throw Error("This operation requires a verified organization owner");
    }
  }
  async organizationDirectory() {
    const token = this.token();
    await this.requireOrganizationOwner(token);
    const [members, repos] = await Promise.all([
      this.pages("/orgs/" + TEAM_ORG + "/members", token),
      this.pages("/orgs/" + TEAM_ORG + "/repos?type=private", token),
    ]);
    if (this.token() !== token) throw Error("The GitHub session changed");
    return {
      members: members.filter(member => loginName.test(member.login)).map(({ id, login }) => ({ id, login })),
      repositories: repos.map(repoInfo).filter(repo => this.isManagedOrganizationRepo(repo)),
    };
  }
  isManagedOrganizationRepo(repo) {
    return repo.organization && repo.admin && repo.visibility === "private" &&
      repo.name.split("/")[0].toLowerCase() === TEAM_ORG.toLowerCase();
  }
  async organizationRepositoryAccess(args, change = false) {
    if (typeof args.login !== "string" || !loginName.test(args.login) ||
        typeof args.repo !== "string" || !repoName.test(args.repo) ||
        args.repo.split("/")[0].toLowerCase() !== TEAM_ORG.toLowerCase())
      throw Error("Choose an organization repository and member");
    if (change && !["pull", "push", "remove"].includes(args.permission)) throw Error("Invalid repository permission");
    const token = this.token();
    await this.requireOrganizationOwner(token);
    const [repo, member] = await Promise.all([
      this.repository(args.repo, token),
      this.request("/orgs/" + TEAM_ORG + "/memberships/" + args.login, token),
    ]);
    if (!this.isManagedOrganizationRepo(repo) || repo.name.toLowerCase() !== args.repo.toLowerCase() ||
        member?.state !== "active" || member.user?.login?.toLowerCase() !== args.login.toLowerCase())
      throw Error("Could not verify the repository or the active organization member");
    if (this.token() !== token) throw Error("The GitHub session changed");
    const route = "/repos/" + repo.name + "/collaborators/" + args.login;
    if (change) {
      if (member.role !== "member" || args.login.toLowerCase() === this.status().login.toLowerCase())
        throw Error("Organization owners' repository permission cannot be changed");
      if (args.permission === "remove") await this.request(route, token, "DELETE");
      else await this.request(route, token, "PUT", { permission: args.permission });
    }
    const effective = await this.request(route + "/permission", token).catch(error => {
      if (error.status === 404) return { permission: "unknown" };
      throw error;
    });
    return { permission: effective.permission, role: effective.role_name || null, editable: member.role === "member" };
  }
  async makePrivate(id, mobile) {
    const { project, repo, token } = await this.checkedRepo(id, mobile);
    if (!repo.admin) throw Error("GitHub admin permission is required for repository visibility");
    if (repo.visibility !== "private") {
      const updated = repoInfo(await this.request("/repos/" + repo.name, token, "PATCH", { private: true }));
      if (updated.id !== repo.id || updated.visibility !== "private") throw Error("GitHub did not confirm the repository visibility");
    }
    if (this.project(id, mobile).github.id === repo.id) {
      project.github.visibility = "private";
      this.s.save();
    }
    return { visibility: "private" };
  }
}

module.exports = { GithubProjects, TEAM_REPO };
