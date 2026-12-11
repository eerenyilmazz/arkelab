// Transport-neutral contract for the native mobile client. Network adapters
// must call this gateway; they must not access Services or the PTY supervisor.
const requirements = {
  "status.read": "read",
  "agent.start": "start",
  "agent.stop": "stop",
  "session.write": "interact",
  "session.key": "interact",
  "session.read": "interact",
  "project.read": "interact",
  "jira.read": "read",
  "jira.types": "read",
  "jira.create": "start",
  "chat.read": "interact",
  "chat.send": "interact",
  "approval.respond": "respond",
  "project.create": "start",
  "project.remove": "start",
  "activity.read": "read",
  "github.manage": "read",
  // Checked after authentication so a phone without screen access gets a readable reason, not "pair again".
  "screen.frame": "read",
  "screen.input": "read",
};
const projectActions = new Set(["agent.start", "project.read", "project.remove", "jira.read", "jira.types", "jira.create", "chat.read", "chat.send"]);

// Error raised after the device was authenticated; its message is safe to show on the phone.
function visible(error) {
  const wrapped = error instanceof Error ? error : Error(String(error));
  wrapped.mobileVisible = true;
  return wrapped;
}

// live: the profile's running terminals (the source of truth; stored records can be stale after a crash),
// shells included, each with the agent CLI found running inside it.
function mobileProjects(services) {
  return (services.visibleProjects?.() || services.data.projects).filter(project => project.mobileAccess !== false);
}

function mobileState(services, live = []) {
  const projects = mobileProjects(services);
  const ids = new Set(projects.map(project => project.id));
  return {
    projects: projects.map(({ id, name }) => ({ id, name })),
    sessions: live.filter(session => ids.has(session.projectId)).map(({ id, name, provider, cli, projectId, taskId, startedAt }) => ({ id, name: name || null, provider, cli: cli || null, projectId, taskId: taskId || null, status: "running", startedAt })),
    agents: services.data.agentSessions
      .filter((agent) => ids.has(agent.projectId) && ["connecting", "idle", "starting", "running", "waiting-approval", "limit-waiting"].includes(agent.status))
      .map(({ id, provider, projectId, taskId, status, model, connectedAt }) => ({ id, provider, projectId, taskId, status, model: model || null, connectedAt: connectedAt || null })),
    approvals: services.data.approvals
      .filter((approval) => approval.status === "pending" && ids.has(services.data.agentSessions.find(agent => agent.id === approval.sessionId)?.projectId))
      .map(({ id, sessionId, hash, payload, createdAt }) => ({
        id,
        agentId: sessionId,
        hash,
        type: payload?.method || "unknown",
        // What is being approved, so the phone never approves blind; questions are answered on the desktop.
        summary: [payload?.params?.command ?? payload?.params?.reason ?? ""].flat().join(" ").slice(0, 400),
        answerable: payload?.method !== "item/tool/requestUserInput",
        createdAt,
      })),
  };
}

class MobileGateway {
  constructor(access, handlers) {
    this.access = access;
    this.handlers = handlers;
  }

  async request(services, profileId, credentials, action, args = {}) {
    const required = requirements[action];
    if (!required) throw Error("Mobile operation not supported");
    const device = this.access.authenticate(services, credentials?.deviceId, credentials?.token, required);
    try {
      const visibleIds = new Set(mobileProjects(services).map(project => project.id));
      if (projectActions.has(action) && !visibleIds.has(args?.projectId)) throw Error("Mobile project not found");
      if (action.startsWith("screen.") && !device.capabilities.includes("screen")) throw Error("This phone's screen permission is off. On the computer, turn on Screen for this phone in ArkeLab → Connections → Mobile.");
      switch (action) {
        case "status.read": {
          const live = (await this.handlers.live?.()) || [];
          const chats = (await this.handlers.chats?.(live)) || [];
          const state = mobileState(services, live);
          const ids = new Set(state.projects.map(project => project.id));
          return { ...state, githubAllowed: device.capabilities.includes("github"), chats: chats.filter(chat => ids.has(chat.projectId)) };
        }
        case "jira.read":
          if (!visibleIds.has(args.projectId)) throw Error("Mobile project not found");
          return await this.handlers.jira(profileId, args);
        case "jira.types":
        case "jira.create":
          return await this.handlers.jiraWrite(profileId, args, action);
        case "project.read":
          return await this.handlers.project(profileId, args);
        case "chat.read":
          return await this.handlers.chat(profileId, args);
        case "chat.send":
          return await this.handlers.send(profileId, args);
        case "agent.start":
          return await this.handlers.start(profileId, args);
        case "agent.stop":
          return await this.handlers.stop(profileId, args);
        case "session.write":
          return await this.handlers.write(profileId, args);
        case "session.key":
          return await this.handlers.key(profileId, args);
        case "session.read":
          return await this.handlers.read(profileId, args);
        case "approval.respond":
          return await this.handlers.respond(profileId, args);
        case "project.remove":
          return await this.handlers.removeProject(profileId, args);
        case "project.create":
          return await this.handlers.createProject(profileId, args);
        case "activity.read":
          return await this.handlers.activity(visibleIds);
        case "github.manage":
          if (!device.capabilities.includes("github")) throw Error("This phone was not given GitHub management permission");
          return await this.handlers.github(profileId, args, device.id);
        case "screen.frame":
          return await this.handlers.screenFrame(device, args);
        case "screen.input":
          return await this.handlers.screenInput(device, args);
      }
    } catch (error) {
      throw visible(error);
    }
  }
}

module.exports = { MobileGateway, mobileState, mobileProjects, requirements };
