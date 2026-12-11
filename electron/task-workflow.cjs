const { Integrations } = require("./integrations.cjs");
const board = require("./task-board.cjs");

function words(value) {
  return [...new Set(String(value || "").toLocaleLowerCase("tr").match(/[\p{L}\p{N}]{3,}/gu) || [])];
}

function similar(title, task) {
  const a = words(title), b = words(task.title);
  if (!a.length || !b.length) return false;
  if (a.join(" ") === b.join(" ")) return true;
  const overlap = a.filter((word) => b.includes(word)).length;
  return overlap >= Math.min(2, a.length, b.length) && overlap / Math.min(a.length, b.length) >= 0.6;
}

const norm = (value) => String(value || "").toLocaleLowerCase("tr").trim();

const statusAliases = board.jiraStatusAliases;

const jiraPriorities = { low: "Low", medium: "Medium", high: "High", critical: "Highest" };

const adf = (text) => ({
  type: "doc",
  version: 1,
  content: String(text).split(/\r?\n/).map((line) => ({
    type: "paragraph",
    ...(line ? { content: [{ type: "text", text: line }] } : {}),
  })),
});

function statusNames(status) {
  return new Set([status, norm(board.columnLabels[status]), ...(statusAliases[status] || [])].map(norm));
}

class TaskWorkflow {
  constructor(services, safeStorage, identityName) {
    this.s = services;
    this.jira = new Integrations(services, safeStorage);
    this.identityName = identityName || "local";
  }
  connection(projectId) {
    const connections = this.s.data.integrations.filter(
      (c) => c.projectId === projectId && c.type === "jira" && c.ui,
    );
    if (connections.length > 1) throw Error("The project has multiple Jira connections; choose a single connection first");
    return connections[0] || null;
  }
  async list(projectId) {
    const connection = this.connection(projectId);
    if (connection) {
      await this.jira.sync(connection.id);
      if (connection.error) throw Error("Could not read Jira tasks: " + connection.error.message);
    }
    return {
      source: connection ? "jira" : "local",
      projectKey: connection?.projectKey || null,
      incomplete: !!connection?.cache?.incomplete,
      tasks: this.s.data.tasks.filter((t) => t.projectId === projectId),
    };
  }
  async check(projectId, title) {
    if (typeof title !== "string" || !title.trim() || title.length > 300)
      throw Error("Task title must be 1–300 characters");
    const snapshot = await this.list(projectId);
    if (snapshot.incomplete) throw Error("The Jira scan is incomplete; the similar work check could not finish");
    let exact = null;
    if (snapshot.projectKey && new RegExp(`^${snapshot.projectKey}-[1-9][0-9]*$`).test(title.trim())) {
      const connection = this.connection(projectId);
      exact = await this.jira.jiraImportIssue(connection.id, title.trim());
    }
    const candidates = exact && !snapshot.tasks.some((task) => task.id === exact.id)
      ? [...snapshot.tasks, exact] : snapshot.tasks;
    const matches = candidates
      .filter((task) => task.id === exact?.id || (task.status !== "done" && similar(title, task)))
      .map((task) => ({
        id: task.id,
        key: task.remoteId?.split(":").at(-1) || null,
        title: task.title,
        status: task.remoteStatus || task.status,
        assignee: task.assignee || null,
      }));
    return { source: snapshot.source, projectKey: snapshot.projectKey, title: title.trim(), matches };
  }
  async claim(projectId, taskId) {
    const task = this.s.taskForProject(taskId, projectId);
    const connection = this.connection(projectId);
    if (task.source === "jira") {
      if (!connection || task.integrationId !== connection.id)
        throw Error("The task's Jira connection is unavailable");
      const key = task.remoteId.split(":").at(-1);
      const issue = await this.jira.request(connection, `/rest/api/3/issue/${this.jira.issueKey(connection, key)}?fields=assignee,project`);
      if (issue.key !== key || issue.fields?.project?.key !== connection.projectKey)
        throw Error("Could not verify the Jira task's project scope");
      const me = await this.jira.request(connection, "/rest/api/3/myself");
      if (!me.accountId) throw Error("Could not verify the Jira user ID");
      const assigned = issue.fields?.assignee;
      if (assigned?.accountId && assigned.accountId !== me.accountId)
        return { claimed: false, key, assignee: assigned.displayName || assigned.accountId };
      if (!assigned?.accountId)
        await this.jira.request(connection, `/rest/api/3/issue/${this.jira.issueKey(connection, key)}/assignee`, {
          method: "PUT", body: { accountId: me.accountId },
        });
      const verified = await this.jira.request(connection, `/rest/api/3/issue/${this.jira.issueKey(connection, key)}?fields=assignee,project`);
      if (verified.fields?.assignee?.accountId !== me.accountId)
        throw Error("Could not verify the Jira assignment; read the task again");
      task.assignee = verified.fields.assignee.displayName || this.identityName;
      task.remoteAssigneeId = me.accountId;
      this.s.save();
      return { claimed: true, key, assignee: task.assignee };
    }
    if (task.assignee && task.assignee !== this.identityName)
      return { claimed: false, id: task.id, assignee: task.assignee };
    task.assignee = this.identityName;
    this.s.save();
    return { claimed: true, id: task.id, assignee: task.assignee };
  }
  async transitions(projectId, taskId) {
    const task = this.s.taskForProject(taskId, projectId);
    if (task.source !== "jira")
      return { source: "local", statuses: board.columns };
    const connection = this.connection(projectId);
    if (!connection || task.integrationId !== connection.id)
      throw Error("The task's Jira connection is unavailable");
    return this.jira.jiraTransitions(connection.id, task.remoteId.split(":").at(-1));
  }
  async transition(projectId, taskId, args, agent) {
    const task = this.s.taskForProject(taskId, projectId);
    if (task.source !== "jira") {
      this.s.moveTask(task.id, args.status, agent);
      return { completed: true, source: "local", status: task.status };
    }
    const connection = this.connection(projectId);
    if (!connection || task.integrationId !== connection.id)
      throw Error("The task's Jira connection is unavailable");
    const key = task.remoteId.split(":").at(-1);
    let { planId, transitionId } = args;
    if (!planId && args.status !== undefined) {
      // Board status → Jira: pick the transition whose target status name matches the column.
      const status = board.migrateStatus(args.status);
      if (!board.columns.includes(status)) throw Error("Invalid status");
      const fresh = await this.jira.jiraTransitions(connection.id, key);
      // Only a card whose Jira status already is that column is unchanged; the local column alone may come from a status category.
      if (task.status === status && statusNames(status).has(norm(task.remoteStatus)))
        return { completed: true, key, source: "jira", status, unchanged: true };
      const names = statusNames(status);
      const matches = fresh.transitions.filter((t) => names.has(norm(t.to)) || names.has(norm(t.name)));
      if (matches.length !== 1)
        return {
          completed: false, key, source: "jira", planId: fresh.id,
          message: matches.length
            ? "Multiple Jira transitions matched; choose with transitionId"
            : `"${status}" no matching Jira transition found; choose with transitionId from the options`,
          transitions: fresh.transitions,
        };
      planId = fresh.id;
      transitionId = matches[0].id;
    }
    const plan = connection.transitionPlans?.find((item) => item.id === planId);
    if (!plan || plan.key !== key)
      throw Error("A current Jira transition plan for the task is required");
    args = { ...args, planId, transitionId };
    this.jira.jiraEnqueue(connection.id, args.planId, args.transitionId);
    const operation = connection.outbox.find((item) => item.planId === args.planId);
    await this.jira.jiraExecute(connection.id, operation.id);
    if (operation.status === "completed") await this.jira.sync(connection.id);
    return { completed: operation.status === "completed", key: plan.key, operation: { id: operation.id, status: operation.status, message: operation.message } };
  }
  // Jira-linked cards write through to Jira first; local state changes only after Jira accepts.
  jiraTarget(projectId, task) {
    const connection = this.connection(projectId);
    if (!connection || task.integrationId !== connection.id)
      throw Error("The task's Jira connection is unavailable");
    const key = task.remoteId.split(":").at(-1);
    return { connection, key, path: `/rest/api/3/issue/${this.jira.issueKey(connection, key)}` };
  }
  async comment(projectId, taskId, text, author) {
    const task = this.s.taskForProject(taskId, projectId);
    if (task.source !== "jira") return { comment: this.s.addTaskComment(task.id, text, author), task };
    if (typeof text !== "string" || !text.trim() || text.length > 4000)
      throw Error("Comment must be 1–4000 characters");
    const target = this.jiraTarget(projectId, task);
    await this.jira.request(target.connection, target.path + "/comment", {
      method: "POST", body: { body: adf(text) },
    });
    return { comment: this.s.addTaskComment(task.id, text, author), task, jira: { key: target.key, synced: ["comment"] } };
  }
  async update(projectId, taskId, changes, agent) {
    const task = this.s.taskForProject(taskId, projectId);
    if (task.source !== "jira") {
      this.s.updateTask(task.id, changes || {}, agent);
      return { task };
    }
    const fields = {}, synced = [];
    if (changes?.description !== undefined) {
      if (typeof changes.description !== "string") throw Error("The description must be text");
      fields.description = adf(changes.description);
      synced.push("description");
    }
    if (changes?.labels !== undefined) {
      if (!Array.isArray(changes.labels)) throw Error("Labels must be a list");
      fields.labels = changes.labels;
      synced.push("labels");
    }
    if (changes?.priority !== undefined) {
      fields.priority = { name: jiraPriorities[changes.priority] || changes.priority };
      synced.push("priority");
    }
    if (changes?.dueAt !== undefined) {
      fields.duedate = changes.dueAt ? new Date(changes.dueAt).toISOString().slice(0, 10) : null;
      synced.push("dueAt");
    }
    if (synced.length) {
      const target = this.jiraTarget(projectId, task);
      await this.jira.request(target.connection, target.path, { method: "PUT", body: { fields } });
    }
    this.s.updateTask(task.id, changes || {}, agent);
    return { task: this.s.taskForProject(task.id, projectId), jira: { synced } };
  }
  async create(projectId, title, options, agent) {
    const check = await this.check(projectId, title);
    if (check.matches.length)
      return { created: false, matches: check.matches, message: "Similar work found; ask the user with the item number and decide how to proceed" };
    const connection = this.connection(projectId);
    if (!connection) {
      this.s.addTask(projectId, title, options, agent);
      return { created: true, task: this.s.data.tasks.at(-1), source: "local" };
    }
    const types = await this.jira.jiraIssueTypes(connection.id);
    const issueType = types.find((type) => /^(task)$/i.test(type.name));
    if (!issueType) throw Error("No standard Task type found in the Jira project");
    this.s.addTask(projectId, title, options, agent);
    const task = this.s.data.tasks.at(-1);
    try {
      const plan = await this.jira.jiraCreatePlan(connection.id, task.id, issueType.id);
      this.jira.jiraCreateEnqueue(connection.id, plan.id);
    } catch (error) {
      this.s.data.tasks = this.s.data.tasks.filter((item) => item.id !== task.id);
      this.s.save();
      throw error;
    }
    const operation = connection.outbox.at(-1);
    await this.jira.jiraCreateExecute(connection.id, operation.id);
    if (operation.status !== "completed")
      return { created: false, task, operation: { id: operation.id, status: operation.status, message: operation.message } };
    const key = task.remoteId.split(":").at(-1);
    return { created: true, task, key, source: "jira", sprint: await this.addToActiveSprint(connection, task, key) };
  }
  // A card without a sprint stays in the backlog and is missing from the Scrum board; failures never undo the created card.
  async activeSprint(projectId) {
    const connection = this.connection(projectId);
    if (!connection) return null;
    let boardId = connection.boardId;
    if (!boardId) {
      // Team-managed sprint boards can have type "simple".
      const boards = await this.jira.request(connection, `/rest/agile/1.0/board?projectKeyOrId=${encodeURIComponent(connection.projectKey)}&maxResults=50`);
      const sprintBoards = (boards.values || []).filter((item) => item.type === "scrum" || item.type === "simple");
      if (sprintBoards.length !== 1) return null;
      boardId = sprintBoards[0].id;
    }
    const sprints = await this.jira.request(connection, `/rest/agile/1.0/board/${boardId}/sprint?state=active`);
    if (sprints.values?.length !== 1) return null;
    const sprint = sprints.values[0];
    return {
      id: String(sprint.id), projectId, name: sprint.name, status: "active",
      goal: sprint.goal || null, startAt: sprint.startDate || null, endAt: sprint.endDate || null,
    };
  }
  async addToActiveSprint(connection, task, key) {
    try {
      let boardId = connection.boardId;
      if (!boardId) {
        // Team-managed projects report their sprint board as type "simple", so filtering on type=scrum misses them.
        const boards = await this.jira.request(connection, `/rest/agile/1.0/board?projectKeyOrId=${encodeURIComponent(connection.projectKey)}&maxResults=50`);
        const sprintBoards = (boards.values || []).filter((item) => item.type === "scrum" || item.type === "simple");
        if (sprintBoards.length !== 1)
          return { added: false, reason: sprintBoards.length ? "There are multiple sprint boards; choose a board in settings" : "No sprint-enabled board found in the project (board types: " + ((boards.values || []).map((item) => item.type).join(", ") || "none") + ")" };
        boardId = sprintBoards[0].id;
      }
      const sprints = await this.jira.request(connection, `/rest/agile/1.0/board/${boardId}/sprint?state=active`);
      if (sprints.values?.length !== 1)
        return { added: false, reason: sprints.values?.length ? "There are multiple active sprints" : "No active sprint; the card stayed in the Backlog" };
      const sprint = sprints.values[0];
      await this.jira.request(connection, `/rest/agile/1.0/sprint/${sprint.id}/issue`, { method: "POST", body: { issues: [key] } });
      task.sprintId = String(sprint.id);
      task.sprintName = sprint.name;
      this.s.save();
      return { added: true, id: String(sprint.id), name: sprint.name };
    } catch (error) {
      return { added: false, reason: "Could not add to the sprint: " + error.message };
    }
  }
}

module.exports = { TaskWorkflow, similar };
