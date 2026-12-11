const { randomUUID, createHash } = require("node:crypto");
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const at = () => new Date().toISOString();
const jiraTypeCache = new WeakMap();
const jiraCreateFieldCache = new WeakMap();
const CREATE_PROPERTY = "arkelab.create-operation";
const open = (o) =>
  ["queued", "sending", "uncertain", "conflict", "blocked"].includes(o.status);
const linkedCollections = [
  "sessions",
  "agentSessions",
  "runs",
  "modelRuns",
  "workflows",
  "decisions",
  "usage",
];
const referenceHash = (s, taskId) =>
  hash(
    !taskId
      ? []
      : linkedCollections
          .flatMap((name) =>
            (s.data[name] || [])
              .filter((r) => r.taskId === taskId)
              .map((r) => [name, r.id || r.eventId, r.taskId]),
          )
          .sort(),
  );
module.exports = {
  async jiraImportIssue(id, key) {
    const c = this.jiraConnection(id);
    const issue = await this.jiraReadIssue(c, key);
    const remoteId = c.id + ":" + key;
    let task = this.s.data.tasks.find((item) => item.remoteId === remoteId);
    if (!task) {
      task = { id: randomUUID(), projectId: c.projectId, createdAt: at() };
      this.s.data.tasks.push(task);
    }
    this.jiraAttach(c, task, issue);
    this.s.save();
    return task;
  },
  jiraSettings(id, values) {
    const c = this.jiraConnection(id),
      board = require("./task-board.cjs"),
      columns = board.columns;
    for (const key of ["boardId", "filterId"])
      if (
        values[key] != null &&
        (!Number.isSafeInteger(values[key]) || values[key] < 1)
      )
        throw Error("Board / filter ID must be a positive integer");
    const raw = values.statusMapping || board.jiraDefaultMapping;
    const mapping = {
      new: board.migrateStatus(raw.new),
      indeterminate: board.migrateStatus(raw.indeterminate),
      done: board.migrateStatus(raw.done),
    };
    if (
      !["new", "indeterminate", "done"].every((key) =>
        columns.includes(mapping[key]),
      )
    )
      throw Error("Invalid Jira status mapping");
    if ((values.boardId || null) !== c.boardId) delete c.jiraColumns;
    Object.assign(c, {
      boardId: values.boardId || null,
      filterId: values.filterId || null,
      statusMapping: mapping,
    });
    return this.s.save();
  },
  jiraAttach(c, task, issue) {
    const remoteId = c.id + ":" + issue.key,
      other = this.s.data.tasks.find(
        (t) => t.remoteId === remoteId && t.id !== task.id,
      );
    if (other) {
      this.s.data.taskLinkHistory.push({
        id: randomUUID(),
        at: at(),
        targetTaskId: task.id,
        previousTask: JSON.parse(JSON.stringify(other)),
      });
      for (const name of linkedCollections)
        for (const r of this.s.data[name] || [])
          if (r.taskId === other.id) {
            r.originalTaskId ||= other.id;
            r.taskId = task.id;
          }
      this.s.data.taskAliases[other.id] = task.id;
      this.s.data.tasks = this.s.data.tasks.filter((t) => t !== other);
    }
    task.localTitle ||= task.title;
    Object.assign(task, {
      source: "jira",
      key: issue.key,
      remoteId,
      integrationId: c.id,
      title: issue.key + " · " + issue.fields.summary,
      status: require("./task-board.cjs").migrateStatus(
        require("./task-board.cjs").columnForJiraStatus(issue.fields.status.name) ||
          c.statusMapping?.[issue.fields.status.statusCategory?.key] ||
          (issue.fields.status.statusCategory?.key === "done"
            ? "done"
            : issue.fields.status.statusCategory?.key === "indeterminate"
              ? "in_progress"
              : "todo"),
      ),
      remoteStatus: issue.fields.status.name,
      remoteStatusId: String(issue.fields.status.id),
      remoteUpdatedAt: issue.fields.updated,
      dueAt: issue.fields.duedate || null,
      ...(issue.fields.created ? { createdAt: issue.fields.created } : {}),
      assignee: issue.fields.assignee?.displayName || null,
      remoteAssigneeId: issue.fields.assignee?.accountId || null,
      linkedAt: at(),
    });
  },
  async jiraLinkPlan(id, taskId, key) {
    const c = this.jiraConnection(id),
      task = this.s.taskForProject(taskId, c.projectId);
    if (task.projectId !== c.projectId || task.source === "jira")
      throw Error("Choose the local task in this connection's project");
    const issue = await this.jiraReadIssue(c, key),
      other = this.s.data.tasks.find((t) => t.remoteId === c.id + ":" + key);
    const plan = {
      id: randomUUID(),
      taskId,
      key,
      taskHash: hash(task),
      otherTaskId: other?.id || null,
      otherHash: other ? hash(other) : null,
      remoteUpdated: issue.fields.updated,
      summary: issue.fields.summary,
      localTitle: task.title,
      createdAt: Date.now(),
      referencesHash: referenceHash(this.s, other?.id),
      remappedRecords: other
        ? linkedCollections
            .flatMap((name) => this.s.data[name] || [])
            .filter((r) => r.taskId === other.id).length
        : 0,
    };
    c.linkPlans = [...(c.linkPlans || []).slice(-19), plan];
    this.s.save();
    return plan;
  },
  async jiraLinkApply(id, planId) {
    const c = this.jiraConnection(id),
      plan = c.linkPlans?.find((p) => p.id === planId);
    if (!plan || Date.now() - plan.createdAt > 15 * 60000)
      throw Error("Prepare the mapping plan again");
    const task = this.s.taskForProject(plan.taskId, c.projectId),
      other = this.s.data.tasks.find((t) => t.id === plan.otherTaskId);
    if (
      hash(task) !== plan.taskHash ||
      (other ? hash(other) : null) !== plan.otherHash ||
      referenceHash(this.s, other?.id) !== plan.referencesHash
    )
      throw Error(
        "The tasks or their links changed; refresh the mapping plan",
      );
    const issue = await this.jiraReadIssue(c, plan.key);
    if (
      !c.ui ||
      issue.fields.updated !== plan.remoteUpdated ||
      hash(task) !== plan.taskHash ||
      (other ? hash(other) : null) !== plan.otherHash ||
      referenceHash(this.s, other?.id) !== plan.referencesHash
    )
      throw Error("The remote or local task changed; review again");
    this.jiraAttach(c, task, issue);
    c.linkPlans = c.linkPlans.filter((p) => p.id !== planId);
    return this.s.save();
  },
  async jiraBoardAssignees(id, query, reporter = false, key) {
    const c = this.jiraConnection(id);
    if (!c.ui) throw Error("The connection's UI access is off");
    const params = new URLSearchParams({ maxResults: "50" });
    const search = String(query || "").trim().slice(0, 100);
    if (search) params.set("query", search);
    if (!reporter && key) {
      this.issueKey(c, key);
      params.set("issueKey", key);
    } else if (!reporter) params.set("project", c.projectKey);
    else if (!search) return [];
    const people = await this.request(c, (reporter ? "/rest/api/3/user/search?" : "/rest/api/3/user/assignable/search?") + params);
    return people.filter(person => person.accountId && person.active !== false).map(person => ({
      id: person.accountId, name: person.displayName,
    }));
  },
  async jiraAssignMover(id, key, operationId) {
    const c = this.jiraConnection(id);
    const operation = c.outbox.find(item => item.id === operationId && item.key === key &&
      item.type === "transition" && item.status === "completed");
    if (!operation) throw Error("No completed Jira move found");
    const account = await this.request(c, "/rest/api/3/myself");
    if (!account?.accountId) throw Error("Could not verify the Jira account that moved it");
    return this.jiraBoardAssign(id, key, account.accountId);
  },
  async jiraBoardAssign(id, key, accountId) {
    const c = this.jiraConnection(id);
    if (accountId !== null && (typeof accountId !== "string" || !accountId || accountId.length > 128 || accountId === "-1"))
      throw Error("Choose a valid Jira user");
    const path = "/rest/api/3/issue/" + this.issueKey(c, key);
    await this.request(c, path + "/assignee", { method: "PUT", body: { accountId } });
    const issue = await this.jiraReadIssue(c, key).catch(() => null);
    const task = this.s.data.tasks.find(item => item.remoteId === c.id + ":" + key);
    if (issue && task) {
      task.assignee = issue.fields.assignee?.displayName || null;
      task.remoteAssigneeId = issue.fields.assignee?.accountId || null;
      this.s.save();
    }
    return { saved: true };
  },
  async jiraBoardEdit(id, key, field, value) {
    const c = this.jiraConnection(id);
    const path = "/rest/api/3/issue/" + this.issueKey(c, key);
    const metadata = await this.request(c, path + "/editmeta");
    const standard = new Map([["summary", "text"], ["duedate", "date"], ["labels", "labels"], ["priority", "choice"], ["assignee", "user"], ["reporter", "user"], ["parent", "issue"]]);
    const editable = Object.entries(metadata.fields || {}).flatMap(([id, meta]) => {
      if (!meta.operations?.includes("set")) return [];
      let type = standard.get(id);
      if (!type && /^customfield_\d+$/.test(id) && /^(area|team|start date)$/i.test(meta.name)) {
        if (meta.schema?.type === "date") type = "date";
        else if (meta.schema?.type === "option") type = "choice";
        else if (meta.schema?.type === "string" && meta.schema?.custom?.endsWith(":textfield")) type = "text";
      }
      if (!type) return [];
      const options = (meta.allowedValues || []).filter(item => item.id != null).map(item => ({ id: String(item.id), name: item.name || item.value || String(item.id) }));
      if (type === "choice" && !options.length) return [];
      return [{ id, label: meta.name, type, options, required: !!meta.required }];
    });
    if (field === undefined) {
      const params = new URLSearchParams({ fields: ["project", ...editable.map(item => item.id)].join(",") });
      const result = await this.request(c, path + "?" + params);
      if (result.fields?.project?.key !== c.projectKey) throw Error("Could not verify the Jira project scope");
      return editable.map(item => {
        const current = result.fields[item.id];
        return { ...item, value: item.type === "labels" ? (current || []).join(", ") :
          typeof current === "object" && current ? current.accountId || current.key || String(current.id || "") : current || "",
          currentLabel: item.type === "user" ? current?.displayName : undefined };
      });
    }
    const item = editable.find(item => item.id === field);
    if (!item || typeof value !== "string" || value.length > 255 || (!value && item.required))
      throw Error("The Jira field cannot be updated with this value");
    let next = value || null;
    if (item.type === "date" && value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error("Invalid date");
    if (item.type === "labels") next = value.split(",").map(label => label.trim()).filter(Boolean);
    if (item.type === "choice" && value) {
      if (!item.options.some(option => option.id === value)) throw Error("Invalid Jira option");
      next = { id: value };
    }
    if (item.type === "user" && value) next = { accountId: value };
    if (item.type === "issue" && value) {
      this.issueKey(c, value);
      next = { key: value };
    }
    const body = field === "parent" && !next ? { update: { parent: [{ set: { none: true } }] } } : { fields: { [field]: next } };
    await this.request(c, path, { method: "PUT", body });
    return { saved: true };
  },
  async jiraBoardDetail(id, key) {
    const c = this.jiraConnection(id);
    if (!c.ui) throw Error("The connection's UI access is off");
    const path = "/rest/api/3/issue/" + this.issueKey(c, key);
    const result = await this.request(c, path + "?fields=*all&expand=names,changelog");
    if (result.fields?.project?.key !== c.projectKey) throw Error("Could not verify the Jira project scope");
    const f = result.fields;
    const plain = value => !value ? "" : typeof value === "string" ? value :
      value.type === "text" ? value.text :
      (value.content || []).map(plain).join(value.type === "paragraph" ? "" : "\n");
    const display = value => Array.isArray(value) ? value.map(display).filter(Boolean).join(", ") :
      typeof value === "object" && value !== null ? value.name || value.displayName || value.value || value.title || "" : value;
    const fields = Object.entries(result.names || {})
      .filter(([key, name]) => key.startsWith("customfield_") && /^(area|team|start date)$/i.test(name))
      .map(([key, name]) => [name, display(f[key])]);
    return {
      key: result.key, title: f.summary, description: plain(f.description), status: f.status?.name,
      fields: [
        ["Assignee", f.assignee?.displayName], ["Parent", f.parent?.key], ["Priority", f.priority?.name],
        ["Labels", display(f.labels)], ["Due date", f.duedate], ["Bildiren", f.reporter?.displayName],
        ["Created", f.created], ["Updated", f.updated], ...fields,
      ],
      attachments: (f.attachment || []).map(item => item.filename),
      related: [...(f.subtasks || []).map(item => item.key),
        ...(f.issuelinks || []).map(item => (item.inwardIssue || item.outwardIssue)?.key).filter(Boolean)],
      comments: (f.comment?.comments || []).map(item => ({ id: item.id, author: item.author?.displayName, body: plain(item.body) })),
      history: (result.changelog?.histories || []).slice(-10).flatMap(item =>
        (item.items || []).map(change => ({ field: change.field, from: change.fromString, to: change.toString }))),
      url: c.site + "/browse/" + encodeURIComponent(result.key),
    };
  },
  async jiraIssueTypes(id, subtasks = false) {
    const c = this.jiraConnection(id);
    const scope = c.site + "|" + c.projectKey + "|" + subtasks;
    const cached = jiraTypeCache.get(c);
    if (cached?.scope === scope && Date.now() < cached.expires) return cached.items;
    const items = [];
    for (let page = 0; page < 5; page++) {
      const response = await this.request(
        c,
        `/rest/api/3/issue/createmeta/${encodeURIComponent(c.projectKey)}/issuetypes?startAt=${page * 100}&maxResults=100`,
      );
      const types = response.issueTypes || [];
      items.push(
        ...types
          .filter((t) => Boolean(t.subtask) === subtasks)
          .map((t) => ({ id: String(t.id), name: t.name })),
      );
      if (response.total == null || (page + 1) * 100 >= response.total) {
        jiraTypeCache.set(c, { scope, items, expires: Date.now() + 60000 });
        return items;
      }
    }
    throw Error("Issue type metadata pagination limit exceeded");
  },
  jiraCreateFields(id, issueTypeId) {
    const c = this.jiraConnection(id);
    if (!/^\d+$/.test(issueTypeId)) throw Error("Invalid Jira issue type");
    if (!jiraCreateFieldCache.has(c)) jiraCreateFieldCache.set(c, new Map());
    const cache = jiraCreateFieldCache.get(c);
    const key = c.site + "|" + c.projectKey + "|" + issueTypeId;
    const current = cache.get(key);
    if (current && Date.now() < current.expires) return current.result;
    if (cache.size >= 20) cache.delete(cache.keys().next().value);
    const result = (async () => {
      const fields = [];
      for (let page = 0; page < 5; page++) {
        const response = await this.request(
          c,
          `/rest/api/3/issue/createmeta/${encodeURIComponent(c.projectKey)}/issuetypes/${issueTypeId}?startAt=${page * 100}&maxResults=100`,
        );
        fields.push(...(response.fields || response.results || []));
        if (response.total == null || (page + 1) * 100 >= response.total) break;
        if (page === 4) throw Error("Field metadata pagination limit exceeded");
      }
      return fields;
    })().catch(error => {
      if (cache.get(key)?.result === result) cache.delete(key);
      throw error;
    });
    cache.set(key, { result, expires: Date.now() + 45000 });
    return result;
  },
  async jiraCreatePlan(id, taskId, issueTypeId, options = {}) {
    const c = this.jiraConnection(id),
      task = this.s.taskForProject(taskId, c.projectId);
    if (
      task.projectId !== c.projectId ||
      task.source === "jira" ||
      !/^\d+$/.test(issueTypeId)
    )
      throw Error("A local task and a valid issue type ID are required");
    if (!(await this.jiraIssueTypes(id, Boolean(options.parent))).some((t) => t.id === issueTypeId))
      throw Error("The issue type was not found in this project");
    const fields = await this.jiraCreateFields(id, issueTypeId);
    jiraCreateFieldCache.get(c)?.delete(c.site + "|" + c.projectKey + "|" + issueTypeId);
    const optional = {};
    if (options.parent) {
      await this.jiraReadIssue(c, options.parent);
      optional.parent = { key: options.parent };
    }
    if (options.dueDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(options.dueDate)) throw Error("Invalid due date");
      optional.duedate = options.dueDate;
    }
    if (options.assigneeId) optional.assignee = { accountId: String(options.assigneeId).slice(0, 128) };
    else if (!options.parent && options.column && fields.some(field => (field.fieldId || field.key) === "assignee"))
      optional.assignee = { accountId: null };
    for (const key of Object.keys(optional)) {
      if (key !== "parent" && !fields.some(field => (field.fieldId || field.key) === key))
        throw Error("Field not available on this Jira issue type: " + key);
    }
    const unsupported = fields.filter(
      (f) =>
        f.required &&
        !f.hasDefaultValue &&
        !["summary", "project", "issuetype", "description", ...Object.keys(optional)].includes(
          f.fieldId || f.key,
        ),
    );
    if (unsupported.length)
      throw Error(
        "Jira has extra required fields; create it in Jira first: " +
          unsupported.map((f) => f.name).join(", "),
      );
    if (
      fields.some(
        (f) => (f.fieldId || f.key) === "description" && f.required,
      ) &&
      !task.description?.trim()
    )
      throw Error("The task description is required in Jira");
    const plan = {
      id: randomUUID(),
      taskId,
      taskHash: hash(task),
      createdAt: Date.now(),
      issueTypeId,
      marker: "arkelab-op-" + randomUUID(),
      fields: {
        project: { key: c.projectKey },
        issuetype: { id: issueTypeId },
        summary: task.title.slice(0, 255),
        ...optional,
      },
    };
    plan.properties = [{ key: CREATE_PROPERTY, value: plan.marker }];
    if (task.description)
      plan.fields.description = {
        type: "doc",
        version: 1,
        content: task.description
          .split(/\r?\n/)
          .map((text) => ({
            type: "paragraph",
            ...(text ? { content: [{ type: "text", text }] } : {}),
          })),
      };
    c.createPlans = [...(c.createPlans || []).slice(-19), plan];
    this.s.save();
    return plan;
  },
  jiraCreateEnqueue(id, planId) {
    const c = this.jiraConnection(id),
      plan = c.createPlans?.find((p) => p.id === planId);
    if (!plan || Date.now() - plan.createdAt > 15 * 60000)
      throw Error("Prepare the creation plan again");
    if (c.outbox.some((o) => o.planId === planId)) return this.s.data;
    if (c.outbox.length >= 1000)
      throw Error("Queue history limit reached");
    if (c.outbox.some((o) => o.taskId === plan.taskId && open(o)))
      throw Error("The task has a pending operation");
    const task = this.s.taskForProject(plan.taskId, c.projectId);
    if (hash(task) !== plan.taskHash)
      throw Error("The local task changed; refresh the plan");
    c.outbox.push({
      id: randomUUID(),
      planId,
      type: "create",
      taskId: plan.taskId,
      taskHash: plan.taskHash,
      marker: plan.marker,
      properties: plan.properties,
      fields: plan.fields,
      title: task.title,
      status: "queued",
      attempts: 0,
      checks: 0,
      createdAt: at(),
      events: [
        {
          at: at(),
          message: "Jira task creation was queued by the user",
        },
      ],
    });
    return this.s.save();
  },
  async jiraCreateExecute(id, operationId) {
    const c = this.jiraConnection(id),
      o = c.outbox.find((o) => o.id === operationId && o.type === "create");
    if (!o || !["queued", "sending", "uncertain"].includes(o.status))
      throw Error("The task creation cannot be sent in this state");
    this.s._jiraLocks ||= new Set();
    if (this.s._jiraLocks.has(id))
      throw Error("Another operation is running on the connection");
    if (o.nextAttemptAt && Date.now() < o.nextAttemptAt)
      throw Error("The service wait time has not elapsed");
    this.s._jiraLocks.add(id);
    const record = (status, message) => {
      o.status = status;
      o.message = message;
      o.updatedAt = at();
      o.events.push({ at: at(), message });
      this.s.save();
    };
    try {
      const task = this.s.data.tasks.find(
        (t) => t.id === o.taskId && t.projectId === c.projectId,
      );
      if (!task) {
        record("blocked", "Local task not found; nothing created");
        return this.s.data;
      }
      let issue;
      try {
        if (o.remoteKey) issue = await this.jiraReadIssue(c, o.remoteKey);
        else if (!o.properties) {
          const query = new URLSearchParams({
            jql: `project = "${c.projectKey}" AND labels = "${o.marker}"`,
            fields: "summary,status,updated,project",
            maxResults: "2",
          });
          const result = await this.request(
            c,
            "/rest/api/3/search/jql?" + query,
          );
          if ((result.issues || []).length > 1) {
            record(
              "conflict",
              "The deduplication tag was found on multiple Jira records; nothing written",
            );
            return this.s.data;
          }
          if (result.issues?.[0])
            issue = await this.jiraReadIssue(c, result.issues[0].key);
        } else if (o.status !== "queued") {
          const age = Math.max(10, Math.ceil((Date.now() - Date.parse(o.createdAt)) / 60000) + 10);
          const query = new URLSearchParams({
            jql: 'project = "' + c.projectKey + '" AND created >= "-' + age + 'm" ORDER BY created DESC',
            fields: "summary",
            properties: CREATE_PROPERTY,
            maxResults: "100",
          });
          const matches = new Set();
          for (let page = 0; page < 3; page++) {
            const result = await this.request(c, "/rest/api/3/search/jql?" + query);
            for (const candidate of result.issues || [])
              if (candidate.properties?.[CREATE_PROPERTY] === o.marker) matches.add(candidate.key);
            if (!result.nextPageToken) break;
            query.set("nextPageToken", result.nextPageToken);
          }
          if (matches.size > 1) {
            record("conflict", "The Jira operation ID was found on multiple records; nothing written");
            return this.s.data;
          }
          const key = matches.values().next().value;
          if (key) issue = await this.jiraReadIssue(c, key);
        }
      } catch (e) {
        o.nextAttemptAt = Date.now() + (e.retryAfter || 30) * 1000;
        record(
          o.status === "queued"
            ? [401, 403, 404].includes(e.status)
              ? "blocked"
              : "queued"
            : "uncertain",
          "Nothing written; could not read the deduplication check: " + e.message,
        );
        return this.s.data;
      }
      if (issue) {
        this.jiraAttach(c, task, issue);
        record(
          "completed",
          "The Jira record was verified and linked to the same local task ID; not created again",
        );
        return this.s.data;
      }
      if (o.status !== "queued") {
        o.checks++;
        if (o.checks >= 5)
          record(
            "conflict",
            "The previous creation's result is still uncertain; review the Jira record. It is never recreated automatically",
          );
        else {
          o.nextAttemptAt = Date.now() + 30000;
          record(
            "uncertain",
            "Record not found yet; the Jira search index may be delayed. The next check is read-only",
          );
        }
        return this.s.data;
      }
      if (task.source === "jira" || hash(task) !== o.taskHash || !c.ui) {
        record(
          "conflict",
          "The local task or access changed; nothing created",
        );
        return this.s.data;
      }
      if (o.attempts >= 5) {
        record("blocked", "Retry limit reached");
        return this.s.data;
      }
      o.attempts++;
      record(
        "sending",
        "Sending the creation; an uncertain result will not be blindly retried",
      );
      try {
        const result = await this.request(c, "/rest/api/3/issue", {
          method: "POST",
          body: { fields: o.fields, ...(o.properties ? { properties: o.properties } : {}) },
        });
        if (!result?.key) {
          record(
            "uncertain",
            "No key in the Jira reply; check the result without recreating",
          );
          return this.s.data;
        }
        this.issueKey(c, result.key);
        o.remoteKey = result.key;
        this.s.save();
        const created = await this.jiraReadIssue(c, result.key);
        this.jiraAttach(c, task, created);
        record(
          "completed",
          "Jira task created; the local task ID and linked records were kept",
        );
      } catch (e) {
        if (e.status === 429 && !o.remoteKey) {
          o.nextAttemptAt = Date.now() + (e.retryAfter || 60) * 1000;
          record(
            "queued",
            "Jira limit; retry manually after waiting",
          );
        } else if (e.status >= 400 && e.status < 500 && !o.remoteKey)
          record("blocked", "Jira rejected the creation: " + e.message);
        else
          record(
            "uncertain",
            "The creation result is uncertain; the next check sends no new record",
          );
      }
      return this.s.data;
    } finally {
      this.s._jiraLocks.delete(id);
    }
  },
};
