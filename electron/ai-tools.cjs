const fs = require("node:fs"),
  path = require("node:path"),
  { createHash, randomUUID } = require("node:crypto"),
  toml = require("@iarna/toml");
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const providers = {
  claude: {
    skills: ".claude/skills",
    mcp: ".mcp.json",
    hooks: ".claude/settings.json",
    // Personal, machine-specific hooks (not shared with the team) go to Claude's local settings file.
    localHooks: ".claude/settings.local.json",
  },
  codex: {
    skills: ".agents/skills",
    mcp: ".codex/config.toml",
    hooks: ".codex/hooks.json",
  },
  gemini: {
    skills: ".gemini/skills",
    mcp: ".gemini/settings.json",
    hooks: ".gemini/settings.json",
  },
};
const events = {
  claude: ["SessionStart", "PreToolUse", "PostToolUse", "Stop"],
  codex: ["SessionStart", "PreToolUse", "PostToolUse", "Stop"],
  gemini: ["SessionStart", "BeforeTool", "AfterTool", "AfterAgent"],
};
function target(s, id, relative) {
  s.fileTarget(id, "arkelab-validation.md", true);
  if (
    !/^(?:\.mcp\.json|\.claude\/settings(?:\.local)?\.json|\.gemini\/settings\.json|\.codex\/(?:config\.toml|hooks\.json)|\.(?:agents|claude|gemini)\/skills\/[a-z][a-z0-9-]{1,59}\/(?!.*(?:^|\/)\.\.(?:\/|$))[^\0\r\n]+)$/.test(
      relative,
    ) ||
    relative.split("/").some((x) => x === ".." || x === "")
  )
    throw Error("Invalid AI setting target");
  const root = fs.realpathSync(s.project(id).path),
    full = path.resolve(root, relative);
  if (!full.startsWith(root + path.sep)) throw Error("AI setting is outside the project");
  let current = full;
  while (current !== root) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())
      throw Error("AI settings are never written through a link");
    current = path.dirname(current);
  }
  return full;
}
function read(s, id, relative) {
  const file = target(s, id, relative);
  if (!fs.existsSync(file)) return null;
  if (fs.statSync(file).size > 256000) throw Error("AI settings file too large");
  return fs.readFileSync(file, "utf8");
}
function parse(text, file) {
  return text === null
    ? {}
    : file.endsWith(".toml")
      ? toml.parse(text)
      : JSON.parse(text);
}
function checkObject(value) {
  if (!value || Array.isArray(value) || typeof value !== "object")
    throw Error("The existing setting must be an object");
  return value;
}
// Hook file for a provider; scope "local" picks the personal file where the provider has one.
function hookFile(p, scope) {
  if (scope === undefined || scope === "project") return p.hooks;
  if (scope === "local" && p.localHooks) return p.localHooks;
  throw Error("This provider has no local hook settings");
}
function plan(s, id, effects, label) {
  const result = {
    id: randomUUID(),
    projectId: id,
    root: fs.realpathSync(s.project(id).path),
    label,
    createdAt: Date.now(),
    files: effects.map((e) => ({ ...e, before: read(s, id, e.path) })),
  };
  result.hash = hash(result);
  s._aiPlans ||= new Map();
  if (s._aiPlans.size >= 30) s._aiPlans.clear();
  s._aiPlans.set(result.id, result);
  return result;
}
module.exports = {
  aiToolsList(projectId, provider, scope) {
    const p = Object.hasOwn(providers, provider) ? providers[provider] : null;
    if (!p) throw Error("Invalid provider");
    const root = target(this, projectId, p.skills + "/example/SKILL.md"),
      skillsRoot = path.dirname(path.dirname(root));
    const skills = [];
    if (fs.existsSync(skillsRoot))
      for (const e of fs.readdirSync(skillsRoot, { withFileTypes: true }))
        if (e.isDirectory() && /^[a-z][a-z0-9-]{1,59}$/.test(e.name)) {
          const file = p.skills + "/" + e.name + "/SKILL.md";
          const content = read(this, projectId, file);
          if (content !== null) skills.push({ name: e.name, path: file });
        }
    const mcp = checkObject(parse(read(this, projectId, p.mcp), p.mcp)),
      hooksPath = hookFile(p, scope),
      hooks = checkObject(parse(read(this, projectId, hooksPath), hooksPath));
    const servers = Object.entries(
      mcp[provider === "codex" ? "mcp_servers" : "mcpServers"] || {},
    ).map(([name, value]) => ({
      name,
      transport: value.command ? "stdio" : "http",
      endpoint: value.command || value.url || value.httpUrl || "",
      path: p.mcp,
    }));
    const hookRows = [];
    for (const [event, groups] of Object.entries(hooks.hooks || {}))
      if (Array.isArray(groups))
        groups.forEach((group, index) =>
          hookRows.push({
            event,
            index,
            matcher: group.matcher || "",
            commands: (group.hooks || []).map((h) => h.command || h.type),
            path: hooksPath,
          }),
        );
    return {
      skills,
      servers,
      hooks: hookRows,
      events: events[provider],
      files: p,
    };
  },
  aiToolsPlan(projectId, values) {
    const p = Object.hasOwn(providers, values.provider)
      ? providers[values.provider]
      : null;
    if (!p) throw Error("Invalid provider");
    if (values.kind === "skill") {
      const name = values.name;
      if (!/^[a-z][a-z0-9-]{1,59}$/.test(name))
        throw Error("Skill name must be 2–60 lowercase letters, digits and hyphens");
      const file = p.skills + "/" + name + "/SKILL.md";
      if (values.remove)
        return plan(
          this,
          projectId,
          [{ path: file, after: null }],
          "Remove skill",
        );
      if (
        typeof values.content !== "string" ||
        !/^---\r?\n/.test(values.content) ||
        !/^name:\s*\S/m.test(values.content) ||
        !/^description:\s*\S/m.test(values.content) ||
        values.content.length > 128000
      )
        throw Error(
          "SKILL.md must have a YAML header with name and description",
        );
      return plan(
        this,
        projectId,
        [{ path: file, after: values.content }],
        "Save skill",
      );
    }
    if (values.kind === "mcp") {
      if (!/^[a-z][a-z0-9_-]{1,59}$/.test(values.name))
        throw Error("Invalid MCP name");
      const file = p.mcp,
        data = checkObject(parse(read(this, projectId, file), file)),
        key = values.provider === "codex" ? "mcp_servers" : "mcpServers";
      data[key] ||= {};
      checkObject(data[key]);
      if (values.remove) delete data[key][values.name];
      else {
        let config;
        if (values.transport === "http") {
          const url = new URL(values.url);
          if (
            !["https:", "http:"].includes(url.protocol) ||
            url.username ||
            url.password ||
            url.search ||
            url.hash
          )
            throw Error("MCP URL must be HTTP(S) and contain no token/password");
          config =
            values.provider === "claude"
              ? { type: "http", url: url.href }
              : values.provider === "gemini"
                ? { httpUrl: url.href }
                : { url: url.href };
        } else if (values.transport === "stdio") {
          if (
            typeof values.command !== "string" ||
            !values.command.trim() ||
            /[\r\n\0]/.test(values.command) ||
            values.command.length > 500
          )
            throw Error("MCP command required");
          if (
            !Array.isArray(values.args) ||
            values.args.length > 30 ||
            values.args.some(
              (a) =>
                typeof a !== "string" || /[\r\n\0]/.test(a) || a.length > 1000,
            )
          )
            throw Error("Invalid MCP arguments");
          config = { command: values.command, args: values.args };
        } else throw Error("Choose the MCP connection type");
        Object.defineProperty(data[key], values.name, {
          value: config,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
      return plan(
        this,
        projectId,
        [
          {
            path: file,
            after: file.endsWith(".toml")
              ? toml.stringify(data)
              : JSON.stringify(data, null, 2) + "\n",
          },
        ],
        "Save MCP setting",
      );
    }
    if (values.kind === "hook") {
      if (!events[values.provider].includes(values.event))
        throw Error("This provider does not support the hook event");
      const file = hookFile(p, values.scope),
        data = checkObject(parse(read(this, projectId, file), file));
      data.hooks ||= {};
      checkObject(data.hooks);
      data.hooks[values.event] ||= [];
      if (!Array.isArray(data.hooks[values.event]))
        throw Error("The existing hook group must be an array");
      if (values.remove) {
        if (
          !Number.isInteger(values.index) ||
          values.index < 0 ||
          values.index >= data.hooks[values.event].length
        )
          throw Error("Hook not found");
        data.hooks[values.event].splice(values.index, 1);
      } else {
        if (
          typeof values.command !== "string" ||
          !values.command.trim() ||
          values.command.length > 2000 ||
          /[\r\n\0]/.test(values.command)
        )
          throw Error("The hook command is required on a single line");
        if (typeof values.matcher !== "string" || values.matcher.length > 200)
          throw Error("Invalid hook matcher");
        data.hooks[values.event].push({
          ...(values.matcher ? { matcher: values.matcher } : {}),
          hooks: [
            {
              type: "command",
              command: values.command,
              timeout: values.provider === "gemini" ? 30000 : 30,
            },
          ],
        });
      }
      return plan(
        this,
        projectId,
        [{ path: file, after: JSON.stringify(data, null, 2) + "\n" }],
        "Save hook setting",
      );
    }
    throw Error("Invalid AI tool type");
  },
  aiSkillImport(projectId, provider, folder) {
    const p = Object.hasOwn(providers, provider) ? providers[provider] : null;
    if (!p) throw Error("Invalid provider");
    const root = fs.realpathSync(folder),
      content = fs.readFileSync(path.join(root, "SKILL.md"), "utf8");
    const name = content.match(
      /^name:\s*["']?([a-z][a-z0-9-]{1,59})["']?\s*$/m,
    )?.[1];
    if (!name || !/^description:\s*\S/m.test(content))
      throw Error("A valid SKILL.md is required in the skill folder");
    const effects = [];
    let total = 0;
    const visit = (directory, depth) => {
      if (depth > 8) throw Error("The skill folder is too deep");
      for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
        if (item.isSymbolicLink()) throw Error("The skill contains a link");
        const full = path.join(directory, item.name);
        if (item.isDirectory()) {
          if ([".git", "node_modules"].includes(item.name)) continue;
          visit(full, depth + 1);
        } else if (item.isFile()) {
          const bytes = fs.readFileSync(full);
          total += bytes.length;
          if (
            bytes.includes(0) ||
            bytes.length > 256000 ||
            total > 2e6 ||
            effects.length >= 100
          )
            throw Error("Skill content exceeds the text/100 files/2MB limit");
          effects.push({
            path:
              p.skills +
              "/" +
              name +
              "/" +
              path.relative(root, full).split(path.sep).join("/"),
            after: bytes.toString("utf8"),
          });
        }
      }
    };
    visit(root, 0);
    return plan(this, projectId, effects, "Add local skill folder");
  },
  aiToolsApply(id, fingerprint) {
    const p = this._aiPlans?.get(id);
    if (
      !p ||
      p.hash !== fingerprint ||
      Date.now() - p.createdAt > 900000 ||
      fs.realpathSync(this.project(p.projectId).path) !== p.root
    )
      throw Error("Prepare the AI setting plan again");
    for (const f of p.files)
      if (read(this, p.projectId, f.path) !== f.before)
        throw Error("The setting changed after the plan; no file was written");
    const backupRoot = path.join(
      this.privateRoot || path.dirname(this.file),
      "ai-config-backups",
    );
    fs.mkdirSync(backupRoot, { recursive: true });
    fs.writeFileSync(path.join(backupRoot, p.id + ".json"), JSON.stringify(p), {
      flag: "wx",
    });
    const written = [];
    try {
      for (const f of p.files) {
        const full = target(this, p.projectId, f.path);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        if (f.after === null) {
          if (fs.existsSync(full)) fs.unlinkSync(full);
        } else {
          if (Buffer.byteLength(f.after) > 256000)
            throw Error("Setting too large");
          const temporary = full + ".arkelab-" + randomUUID();
          fs.writeFileSync(temporary, f.after, { flag: "wx" });
          fs.renameSync(temporary, full);
        }
        written.push(f);
      }
    } catch (error) {
      for (const f of written.reverse()) {
        const full = target(this, p.projectId, f.path);
        if (f.before === null) fs.rmSync(full, { force: true });
        else fs.writeFileSync(full, f.before);
      }
      throw error;
    }
    this._aiPlans.delete(id);
    this._lastAiChange = p;
    return {
      saved: true,
      backupId: p.id,
      message:
        "Project setting saved. It loads in a new provider session; complete the provider's trust/approval flow.",
    };
  },
  aiToolsRollback() {
    const p = this._lastAiChange;
    if (!p) throw Error("No AI setting to undo in this session");
    for (const f of p.files)
      if (read(this, p.projectId, f.path) !== f.after)
        throw Error("The setting changed afterwards; the rollback was stopped");
    return plan(
      this,
      p.projectId,
      p.files.map((f) => ({ path: f.path, after: f.before })),
      "Undo the last AI setting",
    );
  },
};
