const { randomUUID } = require("node:crypto");

const columns = [
  "todo",
  "triage",
  "ready",
  "in_progress",
  "in_review",
  "in_test",
  "blocked",
  "done",
  "cancelled",
];

const columnLabels = {
  todo: "Todo",
  triage: "Triage",
  ready: "Ready",
  in_progress: "In Progress",
  in_review: "In Review",
  in_test: "In Test",
  blocked: "Blocked",
  done: "Done",
  cancelled: "Cancelled",
};

const legacyStatusMap = {
  planned: "todo",
  running: "in_progress",
  review: "in_review",
  done: "done",
};

/** Allowed next statuses from each column (hard state machine). */
const transitions = {
  todo: ["triage", "ready", "cancelled"],
  triage: ["todo", "ready", "blocked", "cancelled"],
  ready: ["todo", "triage", "in_progress", "blocked", "cancelled"],
  in_progress: ["ready", "in_review", "in_test", "blocked", "cancelled"],
  in_review: ["in_progress", "in_test", "blocked", "done", "cancelled"],
  in_test: ["in_progress", "in_review", "blocked", "done", "cancelled"],
  blocked: ["todo", "triage", "ready", "in_progress", "cancelled"],
  done: ["todo", "ready"],
  cancelled: ["todo", "triage"],
};

const issueTypes = ["task", "bug", "story", "epic"];
const taskPriorities = ["low", "medium", "high", "critical"];
const maxTaskLabels = 20;
const maxTaskLabelLength = 40;
const maxTaskAssigneeLength = 120;
const maxCommentLength = 4000;
const maxComments = 200;
const maxLinks = 20;

function migrateStatus(status) {
  if (columns.includes(status)) return status;
  if (Object.hasOwn(legacyStatusMap, status)) return legacyStatusMap[status];
  return "todo";
}

function migrateTasks(tasks) {
  if (!Array.isArray(tasks)) return false;
  let changed = false;
  for (const task of tasks) {
    const next = migrateStatus(task.status);
    if (task.status !== next) {
      task.status = next;
      changed = true;
    }
    if (!Array.isArray(task.labels)) {
      task.labels = [];
      changed = true;
    }
    if (task.priority === undefined) {
      task.priority = "medium";
      changed = true;
    }
    if (task.assignee === undefined) {
      task.assignee = null;
      changed = true;
    }
    if (task.issueType === undefined) {
      task.issueType = "task";
      changed = true;
    }
    if (!Array.isArray(task.comments)) {
      task.comments = [];
      changed = true;
    }
    if (!Array.isArray(task.links)) {
      task.links = [];
      changed = true;
    }
    if (!task.roles || typeof task.roles !== "object") {
      task.roles = { developer: null, tester: null, pm: null };
      changed = true;
    } else {
      for (const role of ["developer", "tester", "pm"]) {
        if (task.roles[role] === undefined) {
          task.roles[role] = null;
          changed = true;
        }
      }
    }
  }
  return changed;
}

function assertTransition(from, to) {
  if (!columns.includes(to)) throw Error("Invalid status");
  const current = migrateStatus(from);
  if (current === to) return;
  const allowed = transitions[current] || [];
  if (!allowed.includes(to))
    throw Error(
      `Invalid column transition: ${current} → ${to} (allowed: ${allowed.join(", ") || "none"})`,
    );
}

function assertDoDForDone(task, to) {
  if (to !== "done") return;
  if (task.testsPassed === false)
    throw Error("testsPassed cannot be false for Done; update the flag");
  if (task.humanReviewed === false)
    throw Error("humanReviewed cannot be false for Done; update the flag");
}

function roleValue(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string" || value.length > maxTaskAssigneeLength || !value.trim())
    throw Error("The role field must be at most 120 characters");
  return value.trim();
}

function normalizeTaskFields(fields = {}, { creating = false } = {}) {
  const result = {};
  if (creating || fields.priority !== undefined) {
    const priority =
      fields.priority === undefined || fields.priority === null
        ? "medium"
        : fields.priority;
    if (!taskPriorities.includes(priority)) throw Error("Invalid priority");
    result.priority = priority;
  }
  if (creating || fields.labels !== undefined) {
    const labels = fields.labels === undefined ? [] : fields.labels;
    if (!Array.isArray(labels) || labels.length > maxTaskLabels)
      throw Error("At most 20 labels");
    if (
      !labels.every(
        (label) =>
          typeof label === "string" &&
          label.trim() &&
          label.trim().length <= maxTaskLabelLength,
      )
    )
      throw Error("Each label must be 1–40 characters");
    result.labels = labels.map((label) => label.trim());
  }
  if (creating || fields.assignee !== undefined) {
    const assignee =
      fields.assignee === undefined || fields.assignee === ""
        ? null
        : fields.assignee;
    if (
      assignee !== null &&
      (typeof assignee !== "string" ||
        assignee.length > maxTaskAssigneeLength ||
        !assignee.trim())
    )
      throw Error("The assignee must be at most 120 characters");
    result.assignee = assignee === null ? null : assignee.trim();
  }
  if (creating || fields.issueType !== undefined) {
    const issueType =
      fields.issueType === undefined || fields.issueType === null
        ? "task"
        : fields.issueType;
    if (!issueTypes.includes(issueType)) throw Error("Invalid issue type");
    result.issueType = issueType;
  }
  if (fields.description !== undefined) {
    if (
      typeof fields.description !== "string" ||
      fields.description.length > 12000
    )
      throw Error("Task text must be at most 12000 characters");
    result.description = fields.description;
  }
  if (fields.dueAt !== undefined) {
    if (fields.dueAt === null || fields.dueAt === "") result.dueAt = null;
    else if (typeof fields.dueAt !== "string" || Number.isNaN(Date.parse(fields.dueAt)))
      throw Error("dueAt must be a valid date");
    else result.dueAt = new Date(fields.dueAt).toISOString();
  }
  if (fields.sprintId !== undefined) {
    if (fields.sprintId === null || fields.sprintId === "") result.sprintId = null;
    else if (typeof fields.sprintId !== "string" || fields.sprintId.length > 80)
      throw Error("sprintId must be at most 80 characters");
    else result.sprintId = fields.sprintId.trim();
  }
  if (fields.sprintName !== undefined) {
    if (fields.sprintName === null || fields.sprintName === "")
      result.sprintName = null;
    else if (
      typeof fields.sprintName !== "string" ||
      fields.sprintName.length > 120
    )
      throw Error("sprintName must be at most 120 characters");
    else result.sprintName = fields.sprintName.trim();
  }
  if (fields.storyPoints !== undefined) {
    if (fields.storyPoints === null || fields.storyPoints === "")
      result.storyPoints = null;
    else if (
      typeof fields.storyPoints !== "number" ||
      !Number.isFinite(fields.storyPoints) ||
      fields.storyPoints < 0 ||
      fields.storyPoints > 100
    )
      throw Error("storyPoints must be between 0 and 100");
    else result.storyPoints = fields.storyPoints;
  }
  if (fields.effortMinutes !== undefined) {
    if (fields.effortMinutes === null || fields.effortMinutes === "")
      result.effortMinutes = null;
    else if (
      typeof fields.effortMinutes !== "number" ||
      !Number.isFinite(fields.effortMinutes) ||
      fields.effortMinutes < 0 ||
      fields.effortMinutes > 100000 ||
      !Number.isInteger(fields.effortMinutes)
    )
      throw Error("effortMinutes must be an integer between 0 and 100000");
    else result.effortMinutes = fields.effortMinutes;
  }
  if (fields.roles !== undefined) {
    if (!fields.roles || typeof fields.roles !== "object")
      throw Error("roles must be an object");
    result.roles = {
      developer:
        fields.roles.developer !== undefined
          ? roleValue(fields.roles.developer)
          : undefined,
      tester:
        fields.roles.tester !== undefined
          ? roleValue(fields.roles.tester)
          : undefined,
      pm: fields.roles.pm !== undefined ? roleValue(fields.roles.pm) : undefined,
    };
  }
  if (fields.links !== undefined) {
    if (!Array.isArray(fields.links) || fields.links.length > maxLinks)
      throw Error("At most 20 links");
    result.links = fields.links.map((link) => {
      if (!link || typeof link !== "object") throw Error("Invalid link");
      const type =
        typeof link.type === "string" && link.type.trim()
          ? link.type.trim().slice(0, 40)
          : "relates";
      if (link.taskId !== undefined) {
        if (typeof link.taskId !== "string" || !link.taskId.trim())
          throw Error("Invalid linked task ID");
        return { taskId: link.taskId.trim(), type };
      }
      if (typeof link.title !== "string" || !link.title.trim() || link.title.length > 200)
        throw Error("Link title must be 1–200 characters");
      if (
        link.url !== undefined &&
        link.url !== null &&
        (typeof link.url !== "string" || link.url.length > 2000)
      )
        throw Error("Link URL must be at most 2000 characters");
      return {
        title: link.title.trim(),
        url: link.url || null,
        type,
      };
    });
  }
  if (fields.status !== undefined) {
    if (!columns.includes(fields.status) && !Object.hasOwn(legacyStatusMap, fields.status))
      throw Error("Invalid status");
    const status = migrateStatus(fields.status);
    result.status = status;
  }
  return result;
}

// Jira-like keys: a short project prefix and the next free number (deleted numbers are not reused).
function projectKeyPrefix(project) {
  if (project && typeof project.issueKey === "string" && /^[A-Z][A-Z0-9]{1,9}$/.test(project.issueKey)) return project.issueKey;
  const letters = String(project?.name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return /^[A-Z]/.test(letters) ? letters.slice(0, 4) : "T";
}
function nextTaskKey(tasks, projectId, project) {
  const prefix = projectKeyPrefix(project);
  let highest = Number.isInteger(project?.lastIssueNumber) ? project.lastIssueNumber : 0;
  for (const task of tasks) {
    if (task.projectId !== projectId || typeof task.key !== "string") continue;
    const match = task.key.match(/^([A-Z][A-Z0-9]*)-(\d+)$/);
    if (match && (match[1] === prefix || match[1] === "T")) highest = Math.max(highest, Number(match[2]));
  }
  return prefix + "-" + (highest + 1);
}
const maxHistory = 300;
const historyFields = ["title", "description", "issueType", "priority", "assignee", "dueAt", "sprintId", "storyPoints", "effortMinutes", "labels", "links", "acceptance", "nextStep", "agentFinished", "testsPassed", "humanReviewed", "merged"];
function historyValue(value) {
  if (value === undefined || value === null || value === "") return null;
  if (Array.isArray(value)) return value.map((item) => (typeof item === "object" ? item.taskId || item.title : item)).join(", ").slice(0, 200) || null;
  return String(value).slice(0, 200);
}
function recordHistory(task, actor, field, from, to) {
  task.history ||= [];
  task.history.push({ at: new Date().toISOString(), actor: actor || null, field, from: historyValue(from), to: historyValue(to) });
  if (task.history.length > maxHistory) task.history.splice(0, task.history.length - maxHistory);
}
function snapshotForHistory(task) {
  const snapshot = {};
  for (const field of historyFields) snapshot[field] = JSON.stringify(task[field] ?? null);
  // People read sprint names, not ids.
  snapshot.sprintId = JSON.stringify(task.sprintId ? task.sprintName || task.sprintId : null);
  for (const role of ["developer", "tester", "pm"]) snapshot["roles." + role] = JSON.stringify(task.roles?.[role] ?? null);
  return snapshot;
}
function recordChanges(task, before, actor) {
  const after = snapshotForHistory(task);
  for (const field of Object.keys(after)) {
    if (after[field] === before[field]) continue;
    recordHistory(task, actor, field, JSON.parse(before[field]), JSON.parse(after[field]));
  }
}
// Sprints group work like Jira: planned → active → completed; one active sprint per project.
const sprintStatuses = ["planned", "active", "completed"];
function normalizeSprint(fields = {}, { creating = false } = {}) {
  const result = {};
  if (creating || fields.name !== undefined) {
    if (typeof fields.name !== "string" || !fields.name.trim() || fields.name.length > 120) throw Error("Sprint name must be 1–120 characters");
    result.name = fields.name.trim();
  }
  if (fields.goal !== undefined) {
    if (fields.goal !== null && (typeof fields.goal !== "string" || fields.goal.length > 2000)) throw Error("Sprint goal must be at most 2000 characters");
    result.goal = fields.goal ? fields.goal.trim() : null;
  }
  for (const key of ["startAt", "endAt"]) {
    if (fields[key] === undefined) continue;
    if (fields[key] === null || fields[key] === "") result[key] = null;
    else if (typeof fields[key] !== "string" || Number.isNaN(Date.parse(fields[key]))) throw Error("Invalid sprint date");
    else result[key] = new Date(fields[key]).toISOString();
  }
  if (result.startAt && result.endAt && result.startAt > result.endAt) throw Error("The sprint end cannot be before the start");
  return result;
}

function buildTask(projectId, title, fields = {}, tasks = [], project = null, actor = null) {
  const extras = normalizeTaskFields(fields, { creating: true });
  const now = new Date().toISOString();
  let status = extras.status || "todo";
  status = migrateStatus(status);
  if (!columns.includes(status)) throw Error("Invalid status");
  const roles = {
    developer: null,
    tester: null,
    pm: null,
    ...(extras.roles || {}),
  };
  for (const key of ["developer", "tester", "pm"])
    if (roles[key] === undefined) roles[key] = null;
  return {
    id: randomUUID(),
    key: typeof fields.key === "string" && fields.key.trim()
      ? fields.key.trim().slice(0, 40)
      : nextTaskKey(tasks, projectId, project),
    projectId,
    title: title.trim(),
    status,
    source: "local",
    priority: extras.priority,
    labels: extras.labels,
    assignee: extras.assignee,
    issueType: extras.issueType,
    dueAt: extras.dueAt !== undefined ? extras.dueAt : null,
    sprintId: extras.sprintId !== undefined ? extras.sprintId : null,
    sprintName: extras.sprintName !== undefined ? extras.sprintName : null,
    storyPoints: extras.storyPoints !== undefined ? extras.storyPoints : null,
    effortMinutes:
      extras.effortMinutes !== undefined ? extras.effortMinutes : null,
    roles,
    comments: [],
    history: [{ at: now, actor: actor || null, field: "created", from: null, to: status }],
    createdBy: actor || null,
    links: extras.links || [],
    ...(extras.description !== undefined
      ? { description: extras.description }
      : {}),
    createdAt: now,
    updatedAt: now,
  };
}

function applyTaskUpdate(task, changes) {
  if (!changes || typeof changes !== "object")
    throw Error("Invalid task update");
  const extras = normalizeTaskFields(changes);
  if (extras.status !== undefined)
    throw Error("Use task.move for status");
  for (const key of ["acceptance", "nextStep"])
    if (changes[key] !== undefined && (typeof changes[key] !== "string" || changes[key].length > 12000))
      throw Error("Task text must be at most 12000 characters");
  for (const key of ["agentFinished", "testsPassed", "humanReviewed", "merged"])
    if (changes[key] !== undefined && typeof changes[key] !== "boolean")
      throw Error("Invalid check state");
  if (extras.roles) {
    task.roles = {
      developer: task.roles?.developer ?? null,
      tester: task.roles?.tester ?? null,
      pm: task.roles?.pm ?? null,
    };
    for (const key of ["developer", "tester", "pm"])
      if (extras.roles[key] !== undefined) task.roles[key] = extras.roles[key];
    delete extras.roles;
  }
  Object.assign(task, extras);
  for (const key of ["acceptance", "nextStep"])
    if (changes[key] !== undefined) {
      if (typeof changes[key] !== "string" || changes[key].length > 12000)
        throw Error("Task text must be at most 12000 characters");
      task[key] = changes[key];
    }
  for (const key of [
    "agentFinished",
    "testsPassed",
    "humanReviewed",
    "merged",
  ])
    if (changes[key] !== undefined) {
      if (typeof changes[key] !== "boolean")
        throw Error("Invalid check state");
      task[key] = changes[key];
    }
  task.updatedAt = new Date().toISOString();
  return task;
}

function addComment(task, text, author = null) {
  if (typeof text !== "string" || !text.trim() || text.length > maxCommentLength)
    throw Error("Comment must be 1–4000 characters");
  if (
    author !== null &&
    author !== undefined &&
    (typeof author !== "string" ||
      author.length > maxTaskAssigneeLength ||
      !author.trim())
  )
    throw Error("Comment author must be at most 120 characters");
  task.comments ||= [];
  if (task.comments.length >= maxComments)
    throw Error("Comment limit reached");
  const comment = {
    id: randomUUID(),
    text: text.trim(),
    author: author ? author.trim() : null,
    createdAt: new Date().toISOString(),
  };
  task.comments.push(comment);
  task.updatedAt = comment.createdAt;
  return comment;
}

// Jira status names that identify a board column exactly; the status category alone cannot tell
// "In Review" (category done in some workflows) from "Done".
const jiraStatusAliases = {
  todo: ["to do", "todo", "backlog", "open"],
  triage: ["triage"],
  ready: ["ready", "selected for development"],
  in_progress: ["in progress", "doing"],
  in_review: ["in review", "review", "code review"],
  in_test: ["in test", "test", "qa"],
  blocked: ["blocked"],
  done: ["done", "completed", "closed", "resolved"],
};
const normStatusName = (value) => String(value || "").toLocaleLowerCase("en").trim();
function columnForJiraStatus(name) {
  const wanted = normStatusName(name);
  return columns.find((column) => jiraStatusAliases[column]?.includes(wanted)) || null;
}

const jiraDefaultMapping = {
  new: "todo",
  indeterminate: "in_progress",
  done: "done",
};

module.exports = {
  nextTaskKey,
  projectKeyPrefix,
  recordHistory,
  snapshotForHistory,
  recordChanges,
  sprintStatuses,
  normalizeSprint,
  columns,
  columnLabels,
  legacyStatusMap,
  transitions,
  issueTypes,
  taskPriorities,
  migrateStatus,
  migrateTasks,
  assertTransition,
  assertDoDForDone,
  normalizeTaskFields,
  buildTask,
  applyTaskUpdate,
  addComment,
  jiraDefaultMapping,
  jiraStatusAliases,
  columnForJiraStatus,
};
