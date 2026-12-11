// The ArkeLab-wide catalog of ready-made skills/extensions and the per-scope on/off resolution.
// The catalog is app code (in the repo). The global state rides on the shared records via scopeNotes[...].tools;
// the project state stays only in personal data (projectTools) and is not shared anywhere.
const catalog = [
  {
    id: "ponytail",
    kind: "plugin",
    title: "Ponytail",
    summary:
      "Keeps the agent from writing unnecessary code: first does it exist, standard library, one line, the smallest working solution.",
    whenToUse:
      "Code-heavy projects; against bloated code and unnecessary dependencies. Does not cut security and validation.",
    saves: "Output tokens and amount of code",
    source: { repo: "DietrichGebert/ponytail", marketplace: "ponytail", plugin: "ponytail" },
    native: { claude: true },
    manual: { codex: "codex plugin marketplace add DietrichGebert/ponytail && codex plugin add ponytail@ponytail" },
    mode: "always",
    defaultState: "on",
    rule: "Before writing code, the ponytail ladder: is it needed, does it exist in the codebase, standard library or platform feature, one line, the smallest working solution. Don't cut validation, error handling and security.",
  },
  {
    id: "i-have-adhd",
    kind: "plugin",
    title: "i-have-adhd",
    summary: "Makes replies start with the answer, use numbered steps and skip filler.",
    whenToUse: "Anywhere short, scannable replies are wanted. Only changes the output format.",
    saves: "Output tokens",
    source: { repo: "ayghri/i-have-adhd", marketplace: "i-have-adhd", plugin: "i-have-adhd" },
    native: { claude: true },
    manual: {},
    mode: "always",
    defaultState: "off",
    rule: "Start the reply with the answer, number the steps, don't use filler sentences.",
  },
  {
    id: "context-mode",
    kind: "plugin",
    title: "context-mode",
    summary:
      "Keeps large tool outputs out of the context, indexes them and searches only the needed part.",
    whenToUse:
      "Jobs with long test/build/logs, large files or broad searches. Showed no benefit on small output; requires bun.",
    saves: "Input context (on large output)",
    requires: "bun",
    source: { repo: "mksglu/context-mode", marketplace: "context-mode", plugin: "context-mode" },
    native: { claude: true },
    manual: {},
    mode: "on-demand",
    defaultState: "on",
    rule: "Index large logs or documents that the RTK summary isn't enough for with context-mode; search only the needed part.",
  },
  {
    id: "debugging",
    kind: "skill",
    title: "Debugging",
    summary: "An ArkeLab skill that investigates and verifies the cause of an error or test failure.",
    whenToUse: "When a test breaks, before fixing a bug. Not read again if an equivalent skill is already loaded.",
    saves: "Fixes made by wrong guesses",
    native: {},
    manual: {},
    mode: "on-demand",
    defaultState: "on",
    // The instruction is a guide line in the project context; when turned off that line leaves the context.
    guidePrefix: "- Error/test failure:",
  },
  {
    id: "skill-creator",
    kind: "skill",
    title: "Skill creator",
    summary: "The provider's skill-creator for creating and editing skills, otherwise ArkeLab's own guide.",
    whenToUse: "When writing a new skill or editing an existing skill.",
    saves: "Inconsistent skill format",
    native: {},
    manual: {},
    mode: "on-demand",
    defaultState: "on",
    guidePrefix: "- Creating/editing a skill:",
  },
  {
    // A main-flow feature (not an agent tool): when on, the app writes to the task card by itself. Off by default.
    id: "card-git-notes",
    kind: "feature",
    title: "Card commit notes and moving to review",
    summary: "Writes a note on the task card (Jira or local) when a branch is opened and on every new commit; moves work that reaches the main branch to In Review.",
    whenToUse: "If the team wants to track branches and commits through the card.",
    saves: "Updating the card manually",
    pros: "The card shows by itself what happened in the code; merged work moves to review by itself.",
    cons: "Writes automatic comments and status transitions to Jira cards; every commit adds a comment.",
    native: {},
    manual: {},
    mode: "on-demand",
    defaultState: "off",
  },
];
const allProviders = ["claude", "codex", "gemini"];
const idPattern = /^[a-z][a-z0-9-]{1,59}$/;
const plugins = require("./plugin-catalog.cjs");
const toolFetch = require("./tool-fetch.cjs");
// Built-in records + plugins/ extensions in the repo; extensions are off by default.
// Personal tools (added manually or with an agent) are produced each time from the saved manifest and content after verification.
function customEntries(s) {
  const shared = new Set(plugins.load().plugins.map((p) => p.id));
  return Object.entries(s?.data?.customTools || {}).flatMap(([, rec]) => {
    try {
      const entry = plugins.validate(rec.manifest, rec.manifest.author, rec.manifest.id, () => rec.content, "u");
      // If shared to the repo under the same author and ID, the record everyone sees is used and the personal copy is hidden.
      return shared.has("p-" + entry.id.slice(2)) ? [] : [entry];
    } catch {
      return [];
    }
  });
}
// Tool definitions embedded in the ArkeLab-wide record. Only documents and skills; small content or a GitHub link.
const bundleLimit = 4000;
function bundledEntry(def) {
  if (!def || typeof def !== "object" || Array.isArray(def) || Object.keys(def).some((k) => !["manifest", "content"].includes(k))) throw Error("Invalid tool definition");
  const m = def.manifest;
  if (!m || !["doc", "skill"].includes(m.type)) throw Error("Only documents and skills can be embedded ArkeLab-wide; for hooks and MCP share an extension or turn it on in the project");
  if (m.link === undefined && (typeof def.content !== "string" || def.content.length > bundleLimit))
    throw Error("At most " + bundleLimit + " characters of content can be embedded in the shared record; use a GitHub link for large content");
  return plugins.validate(m, m.author, m.id, () => def.content, "u");
}
function validateToolDefs(defs) {
  if (!Array.isArray(defs) || defs.length > 20) throw Error("Tool definitions must be a list of at most 20 items");
  const ids = new Set();
  for (const def of defs) {
    const entry = bundledEntry(def);
    if (ids.has(entry.id)) throw Error("Duplicate tool definition: " + entry.id);
    ids.add(entry.id);
  }
  return defs;
}
const scopeLabel = (s, type, id) => {
  try {
    return require("./scope-notes.cjs").entity(s, type, id).name;
  } catch {
    return null;
  }
};
function scopeEntries(s) {
  const out = [],
    shared = new Set(plugins.load().plugins.map((p) => p.id));
  for (const [key, note] of Object.entries(s?.data?.scopeNotes || {})) {
    if (!Array.isArray(note?.toolDefs)) continue;
    const [type, ...rest] = key.split(":"),
      id = rest.join(":"),
      name = scopeLabel(s, type, id);
    if (!name) continue;
    for (const def of note.toolDefs) {
      try {
        const entry = bundledEntry(def);
        // If a copy is shared to the repo, that is used and the embedded definition is hidden.
        if (!shared.has("p-" + entry.id.slice(2))) out.push({ ...entry, origin: "scope", home: { type, id, name } });
      } catch {}
    }
  }
  return out;
}
// Priority: built-in > repo extension > personal > embedded in scope. For the same ID the first one stays.
const all = (s) => {
  const seen = new Set(),
    list = [];
  for (const item of [...catalog, ...plugins.load().plugins, ...customEntries(s), ...scopeEntries(s)])
    if (!seen.has(item.id) || item.home) {
      seen.add(item.id);
      list.push(item);
    }
  return list;
};
function entry(id, s) {
  const found = all(s).find((item) => item.id === id);
  if (found) return found;
  // "a-<author>" turns all of an author's extensions on/off at once.
  const author = /^a-(.+)$/.exec(id)?.[1];
  if (author && all(s).some((item) => item.author === author)) return { id, author, kind: "author" };
  throw Error("No such record in the catalog");
}
function validateTools(tools) {
  if (!tools || typeof tools !== "object" || Array.isArray(tools))
    throw Error("Tool states must be an object");
  const keys = Object.keys(tools);
  if (keys.length > 60) throw Error("Tool state count limit exceeded");
  for (const key of keys)
    if (!idPattern.test(key) || !["on", "off"].includes(tools[key]))
      throw Error("Invalid tool state");
  return tools;
}
function scopeKey(type, id) {
  return type + ":" + id;
}
function ownStates(s, type, id, projectId) {
  if (type === "project") return s.data.projectTools?.[projectId || id] || {};
  return s.data.scopeNotes?.[scopeKey(type, id)]?.tools || {};
}
function setState(s, type, id, toolId, state) {
  const scope = require("./scope-notes.cjs");
  scope.entity(s, type, id);
  const found = entry(toolId, s);
  // A personal tool turned on ArkeLab-wide is embedded with its definition in the scope's shared record:
  // everyone using that scope sees the definition and downloads the content on first use. It is verified first, then the state is written.
  let def = null;
  if (type !== "project" && state === "on" && (found.origin === "personal" || found.origin === "scope")) {
    const rec = found.origin === "personal" ? s.data.customTools[found.id] : null;
    def = rec ? { manifest: rec.manifest, ...(rec.content === null || rec.content === undefined ? {} : { content: rec.content }) } : { manifest: bundledManifest(s, found), ...(contentOf(s, found) == null ? {} : { content: contentOf(s, found) }) };
    bundledEntry(def);
  }
  if (!["on", "off", "inherit"].includes(state)) throw Error("The state must be on, off or inherit");
  if (type === "project") {
    s.data.projectTools ||= {};
    const next = { ...(s.data.projectTools[id] || {}) };
    if (state === "inherit") delete next[toolId];
    else next[toolId] = state;
    if (Object.keys(next).length) s.data.projectTools[id] = next;
    else delete s.data.projectTools[id];
    return s.save();
  }
  s.data.scopeNotes ||= {};
  const key = scopeKey(type, id),
    old = s.data.scopeNotes[key] || { purpose: "", rules: "" },
    tools = { ...(old.tools || {}) };
  if (state === "inherit") delete tools[toolId];
  else tools[toolId] = state;
  const next = { purpose: old.purpose, rules: old.rules };
  if (Object.keys(tools).length) next.tools = tools;
  if (old.toolDefs) next.toolDefs = old.toolDefs;
  s.data.scopeNotes[key] = next;
  // When turned off or back to inherit, the definition leaves this scope's record; when turned on, the definition verified above is added.
  if (toolId.startsWith("u-")) writeDef(s, type, id, toolId, def);
  return s.save();
}
function bundledManifest(s, item) {
  return s.data.scopeNotes[item.home.type + ":" + item.home.id].toolDefs.find((d) => d.manifest.author === item.author && "u-" + d.manifest.author + "-" + d.manifest.id === item.id).manifest;
}
// Updates the definition list in the shared scope's record (adds if missing, removes when turned off).
function writeDef(s, type, id, toolId, def) {
  const key = scopeKey(type, id),
    note = s.data.scopeNotes?.[key];
  if (!note && !def) return;
  s.data.scopeNotes ||= {};
  const base = s.data.scopeNotes[key] || { purpose: "", rules: "" },
    defs = (base.toolDefs || []).filter((d) => "u-" + d.manifest.author + "-" + d.manifest.id !== toolId);
  if (def) defs.push(def);
  const next = { ...base };
  if (defs.length) next.toolDefs = defs;
  else delete next.toolDefs;
  s.data.scopeNotes[key] = next;
}
function applyDraft(s, type, id, tools) {
  for (const [toolId, state] of Object.entries(tools || {})) setState(s, type, id, toolId, state);
}
// Resolves catalog records from the nearest scope toward global; the nearest explicit choice wins.
// How it works in each agent: auto (written to a file), manual (the user installs), rule (rule text only), none (not supported).
function supportOf(item) {
  if (item.guidePrefix) return { claude: "auto", codex: "auto", gemini: "auto" };
  if (item.kind === "repo-plugin") {
    if (item.pluginType === "hook") return { claude: "auto", codex: "none", gemini: "none" };
    if (item.pluginType === "mcp") return { claude: "auto", codex: "manual", gemini: "auto" };
    return { claude: "auto", codex: "auto", gemini: "auto" };
  }
  return { claude: item.native?.claude ? "auto" : "rule", codex: item.manual?.codex ? "manual" : "rule", gemini: "rule" };
}
// If a linked tool is on but its content is not downloaded yet it counts as "pending": it does not enter the rule list or the file plan.
function resolve(s, levels, projectId) {
  return resolveBase(s, levels, projectId).map((item) =>
    item.link && item.state === "on" && !toolFetch.isCached(s, item.link) ? { ...item, pending: true } : item,
  );
}
function resolveBase(s, levels, projectId) {
  const rank = (item) => levels.findIndex((l) => l.type === item.home?.type && l.id === item.home?.id),
    visible = all(s)
      .filter((item) => !item.home || rank(item) >= 0)
      .sort((a, b) => (a.home && b.home ? rank(a) - rank(b) : 0))
      .filter((item, index, list) => !item.home || list.findIndex((x) => x.id === item.id) === index);
  return visible.map((item) => {
    // For an extension, its own choice in the same scope applies first, otherwise the author choice.
    const legacy = item.origin === "repo" ? "u-" + item.id.slice(2) : null;
    const pick = (states) => states[item.id] || (legacy && states[legacy]) || (item.author ? states[plugins.authorToggle(item.author)] : null) || null;
    const seen = levels.map((l) => ({ ...l, value: pick(ownStates(s, l.type, l.id, projectId)) })),
      decided = seen.find((l) => l.value);
    return {
      ...item,
      support: supportOf(item),
      // An extension you added is on for you by default; you can turn it off.
      state: decided ? decided.value : item.author && item.author === require('./company-system.cjs').author() ? 'on' : item.defaultState,
      from: decided ? { type: decided.type, id: decided.id, name: decided.name } : null,
      own: seen[0].value,
      levels: seen,
    };
  });
}
function levelsOf(s, type, id) {
  const scope = require('./scope-notes.cjs'),
    named = (t, i) => ({ type: t, id: i, name: scope.entity(s, t, i).name });
  if (type === 'global') return [named('global', 'arkelab')];
  if (type === 'project') {
    s.project(id);
    return [named('project', id), named('global', 'arkelab')];
  }
  throw Error('Invalid scope type');
}
function effective(s, projectId) {
  return resolve(s, levelsOf(s, 'project', projectId), projectId);
}
function activeRules(s, projectId) {
  return effective(s, projectId)
    .filter((item) => item.state === "on" && item.rule && !item.pending)
    .map((item) => ({ id: item.id, title: item.title, rule: item.rule, mode: item.mode === "always" ? "always" : "on-demand" }));
}
function parseSettings(text, file) {
  if (text === null) return {};
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error(file + " is not valid JSON; cannot be applied without fixing it manually");
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw Error(file + " must be an object");
  return data;
}
const settingsFile = ".claude/settings.local.json";
const mcpFile = ".mcp.json";
const geminiFile = ".gemini/settings.json";
// Only the extension's own command is added/removed; the user's own hooks and servers are not touched.
function applyHooks(existing, items) {
  if (existing !== undefined && (!existing || typeof existing !== "object" || Array.isArray(existing)))
    throw Error(settingsFile + " hooks inside must be an object");
  const hooks = { ...(existing || {}) };
  for (const item of items) {
    const { event, matcher, command } = item.hook,
      list = (Array.isArray(hooks[event]) ? hooks[event] : []).filter((e) => !(e?.hooks || []).some((h) => h?.command === command));
    if (item.state === "on") list.push({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command }] });
    if (list.length) hooks[event] = list;
    else delete hooks[event];
  }
  return Object.keys(hooks).length ? hooks : undefined;
}
function applyServers(existing, items, file = mcpFile) {
  if (existing !== undefined && (!existing || typeof existing !== "object" || Array.isArray(existing)))
    throw Error(file + " mcpServers inside must be an object");
  const servers = { ...(existing || {}) };
  for (const item of items) {
    const name = "arke-" + item.author + "-" + item.id.slice(("p-" + item.author + "-").length);
    if (item.state === "on") servers[name] = { command: item.mcp.command, args: item.mcp.args };
    else delete servers[name];
  }
  return Object.keys(servers).length ? servers : undefined;
}
// The file plan that writes the active state to the project: Claude extension records and scope rules.
function plan(s, projectId, providers = ["claude"], options = {}) {
  if (!Array.isArray(providers) || providers.some((p) => !allProviders.includes(p)))
    throw Error("Invalid provider list");
  const items = effective(s, projectId).filter((item) => providers.includes("claude") && item.native.claude),
    current = s.fileOptional(projectId, settingsFile),
    data = parseSettings(current.content, settingsFile);
  for (const key of ["enabledPlugins", "extraKnownMarketplaces"]) {
    if (data[key] === undefined) continue;
    if (!data[key] || typeof data[key] !== "object" || Array.isArray(data[key]))
      throw Error(settingsFile + " inside " + key + " must be an object");
  }
  const plugins = { ...(data.enabledPlugins || {}) },
    markets = { ...(data.extraKnownMarketplaces || {}) };
  for (const item of items) {
    const name = item.source.plugin + "@" + item.source.marketplace;
    if (item.state === "on") {
      plugins[name] = true;
      markets[item.source.marketplace] ||= { source: { source: "github", repo: item.source.repo } };
    } else plugins[name] = false; // turn off explicitly: an extension on at the user level must not leak into this project
  }
  const next = { ...data };
  // Hooks are only written for Claude. MCP: Claude .mcp.json, Gemini .gemini/settings.json; for Codex a manual TOML line is shown.
  const claude = providers.includes("claude"),
    runnable = effective(s, projectId).filter((item) => item.kind === "repo-plugin" && ["hook", "mcp"].includes(item.pluginType)),
    hooks = claude ? applyHooks(data.hooks, runnable.filter((item) => item.pluginType === "hook")) : data.hooks;
  if (hooks) next.hooks = hooks;
  else delete next.hooks;
  if (Object.keys(plugins).length) next.enabledPlugins = plugins;
  if (Object.keys(markets).length) next.extraKnownMarketplaces = markets;
  const after = JSON.stringify(next, null, 2) + "\n",
    scopeMd = require("./scope-notes.cjs").markdown(s, projectId),
    effects = [];
  if (after !== current.content && (current.content !== null || Object.keys(plugins).length))
    effects.push({ path: settingsFile, after, expectedHash: current.hash });
  const mcpCurrent = s.fileOptional(projectId, mcpFile),
    mcpData = parseSettings(mcpCurrent.content, mcpFile),
    servers = claude ? applyServers(mcpData.mcpServers, runnable.filter((item) => item.pluginType === "mcp")) : mcpData.mcpServers,
    mcpNext = { ...mcpData };
  if (servers) mcpNext.mcpServers = servers;
  else delete mcpNext.mcpServers;
  const mcpAfter = JSON.stringify(mcpNext, null, 2) + "\n";
  if (claude && mcpAfter !== mcpCurrent.content && (mcpCurrent.content !== null || servers))
    effects.push({ path: mcpFile, after: mcpAfter, expectedHash: mcpCurrent.hash });
  if (providers.includes("gemini")) {
    const gCurrent = s.fileOptional(projectId, geminiFile),
      gData = parseSettings(gCurrent.content, geminiFile),
      gServers = applyServers(gData.mcpServers, runnable.filter((item) => item.pluginType === "mcp"), geminiFile),
      gNext = { ...gData };
    if (gServers) gNext.mcpServers = gServers;
    else delete gNext.mcpServers;
    const gAfter = JSON.stringify(gNext, null, 2) + "\n";
    if (gAfter !== gCurrent.content && (gCurrent.content !== null || gServers))
      effects.push({ path: geminiFile, after: gAfter, expectedHash: gCurrent.hash });
  }
  // Open document/skill content is written to the project; the rule points to this path, so the tool is found in whichever project it is on.
  for (const item of effective(s, projectId).filter((x) => x.kind === "repo-plugin" && x.state === "on" && !x.pending && !x.link?.digest && providers.length > 0)) {
    const body = contentOf(s, item),
      current = s.fileOptional(projectId, item.toolPath);
    if (body !== current.content) effects.push({ path: item.toolPath, after: body, expectedHash: current.hash });
  }
  const scopeFile = s.fileOptional(projectId, "arkelab-scope.md");
  if (scopeMd !== scopeFile.content)
    effects.push({ path: "arkelab-scope.md", after: scopeMd, expectedHash: scopeFile.hash });
  // Refresh only existing ArkeLab blocks, preserving the surrounding provider instructions.
  const agentBlock = require("./agent-block.cjs");
  const instructionFiles = { codex: "AGENTS.md", claude: "CLAUDE.md", gemini: "GEMINI.md" };
  for (const provider of new Set(providers)) {
    const file = instructionFiles[provider];
    const current = s.fileOptional(projectId, file);
    if (!agentBlock.has(current.content)) continue;
    const after = agentBlock.replace(current.content, agentBlock.build(s, projectId, provider));
    if (after !== current.content) effects.push({ path: file, after, expectedHash: current.hash });
  }
  // Startup applies only inert content. Provider hooks and MCP commands still require an explicit plan.
  const chosen = options.inertOnly ? effects.filter(e =>
    e.path.startsWith(".arkelab/tools/") || e.path === "arkelab-scope.md" || Object.values(instructionFiles).includes(e.path)
  ) : effects;
  if (!chosen.length) return { id: null, upToDate: true, files: [] };
  return s.filesPlan(projectId, chosen, { kind: "extensions", id: "tool-scopes", version: "1", model: false });
}
// Removes the guide line of turned-off skills from the project context; so turning off really takes effect.
function guideFor(s, projectId, guide) {
  const off = effective(s, projectId).filter((item) => item.guidePrefix && item.state === "off");
  return guide
    .split("\n")
    .filter((line) => !off.some((item) => line.startsWith(item.guidePrefix)))
    .join("\n");
}
function contentOf(s, item) {
  if (item.link) return toolFetch.readCached(s, item.link);
  if (item.origin === "scope") return s.data.scopeNotes[item.home.type + ":" + item.home.id].toolDefs.find((d) => d.manifest.id === item.id.replace("u-" + item.author + "-", "") && d.manifest.author === item.author).content;
  return item.origin === "personal" ? s.data.customTools[item.id].content : plugins.readContent(item);
}
const maxCustom = 50;
// A personal tool added manually (Ready-made tools screen) or with an agent (extension.add); passes the same validation as a repo extension.
function addCustom(s, author, manifest, content) {
  // Without a team identity (local use) the tool is added with the "local" author.
  author = author || "local";
  if (!plugins.authorPattern.test(String(author))) throw Error("Invalid author name");
  if (manifest?.link === undefined && typeof content !== "string") throw Error("Content must be text");
  const entry = plugins.validate({ ...manifest, schema: 1, author }, author, manifest?.id, () => content, "u");
  s.data.customTools ||= {};
  if (!s.data.customTools[entry.id] && Object.keys(s.data.customTools).length >= maxCustom) throw Error("At most " + maxCustom + " personal tools can be added");
  if (all(s).some((x) => x.id === entry.id && x.origin !== "personal")) throw Error("This ID is in use");
  s.data.customTools[entry.id] = { manifest: { ...manifest, schema: 1, author }, content: manifest?.link === undefined ? content : null, createdAt: new Date().toISOString() };
  s.save();
  return entry;
}
// Adds a skill/document on GitHub as a link: the content is not copied, it is pinned to a commit and digest.
async function addLinked(s, author, input) {
  if (!input || typeof input !== "object" || !input.link) throw Error("link {repo, ref, path} required");
  const link = await toolFetch.pin(s, input.link),
    type = input.type === "doc" ? "doc" : "skill",
    manifest = { ...input, type, link, file: input.file || (type === "doc" ? "DOC.md" : "SKILL.md") };
  return addCustom(s, author, manifest, null);
}
// Turns the added tool on in the requested scope (in the user's project chain) and immediately downloads its content into the project.
async function enableIn(s, projectId, toolId, scopeType) {
  const level = levelsOf(s, "project", projectId).find((l) => l.type === scopeType);
  if (!level) throw Error("The scope is not in this project's chain");
  setState(s, level.type, level.id, toolId, "on");
  return syncContent(s, projectId);
}
// Downloads the content of linked tools that are on in this project (to the cache). A failure does not stop the others.
async function prefetch(s, projectId) {
  const fetched = [],
    failed = [];
  for (const item of effective(s, projectId).filter((x) => x.link && x.state === "on" && x.pending)) {
    try {
      await toolFetch.ensure(s, item.link);
      fetched.push(item.id);
    } catch (e) {
      failed.push({ id: item.id, phase: "download", error: e.message });
    }
  }
  return { fetched, failed };
}
// When an agent starts: downloads missing content and automatically writes only static files (.arkelab/tools, the rule file, the Codex block).
async function syncContent(s, projectId) {
  const result = await prefetch(s, projectId);
  result.installed = [];
  // Folder packages: written only inside .arkelab/tools/<id>/ (static files; runs no commands).
  for (const item of effective(s, projectId).filter((x) => x.link?.digest && x.state === "on" && !x.pending)) {
    try {
      if (toolFetch.installPackage(s, item.link, s.project(projectId).path, item.id)) result.installed.push(item.id);
    } catch (e) {
      result.failed.push({ id: item.id, phase: "install", error: e.message });
    }
  }
  try {
    const plan = plan_(s, projectId);
    if (plan.id) s.filesApply(plan.id, plan.hash);
    return { ...result, applied: Boolean(plan.id) };
  } catch (e) {
    return { ...result, applied: false, error: e.message };
  }
}
const plan_ = (s, projectId) => plan(s, projectId, allProviders, { inertOnly: true });
// A plan that writes a personal tool as plugins/<author>/<id>/ files into the ArkeLab source project to reach everyone.
// For a linked tool only the small manifest goes; then it reaches everyone through the normal flow (publish, main).
function sharePlan(s, id) {
  const rec = s.data.customTools?.[id];
  if (!rec) throw Error("Personal tool to share not found");
  const m = rec.manifest;
  if (m.author === "local") throw Error("You must be signed in with a team account to share");
  const source = s.data.projects.find((p) => p.kind === "arkelab-source");
  if (!source) throw Error("ArkeLab source project not found; add the source project to share");
  const dir = "plugins/" + m.author + "/" + m.id + "/",
    effects = [{ path: dir + "manifest.json", after: JSON.stringify(m, null, 2) + "\n", expectedHash: s.fileOptional(source.id, dir + "manifest.json").hash }];
  if (!m.link) effects.push({ path: dir + m.file, after: rec.content, expectedHash: s.fileOptional(source.id, dir + m.file).hash });
  return { ...s.filesPlan(source.id, effects, { kind: "extensions", id: "tool-share", version: "1", model: false }), sourceProjectId: source.id };
}
function removeCustom(s, author, id) {
  author = author || "local";
  const rec = s.data.customTools?.[id];
  if (!rec || rec.manifest.author !== author) throw Error("You can only delete a personal tool you added");
  delete s.data.customTools[id];
  for (const note of Object.values(s.data.scopeNotes || {})) {
    if (note?.tools) delete note.tools[id];
    if (note?.toolDefs) {
      note.toolDefs = note.toolDefs.filter((d) => "u-" + d.manifest.author + "-" + d.manifest.id !== id);
      if (!note.toolDefs.length) delete note.toolDefs;
    }
  }
  for (const tools of Object.values(s.data.projectTools || {})) delete tools[id];
  s.save();
}
function view(s, type, id) {
  const levels = levelsOf(s, type, id),
    projectId = type === 'project' ? id : null,
    loaded = plugins.load(),
    listed = [...loaded.plugins, ...customEntries(s)],
    authors = [...new Set(listed.map((p) => p.author))].sort().map((author) => {
      const seen = levels.map((l) => ownStates(s, l.type, l.id, projectId)[plugins.authorToggle(author)] || null);
      return { author, count: listed.filter((p) => p.author === author).length, own: seen[0], levels: Object.fromEntries(levels.map((l, i) => [l.type, seen[i]])), state: seen.find(Boolean) || "off" };
    });
  const inChain = new Set(levels.map((l) => l.type + ":" + l.id)),
    elsewhere = otherScopes(s).filter((sc) => !inChain.has(sc.type + ":" + sc.id)),
    tools = resolve(s, levels, projectId).map((tool) => ({
      ...tool,
      elsewhere: elsewhere.filter((sc) => sc.tools[tool.id] === "on" || (tool.author && sc.tools[plugins.authorToggle(tool.author)] === "on")).map(({ type, id, name }) => ({ type, id, name })),
    }));
  return { scope: levels[0], chain: levels.map(({ type, id, name }) => ({ type, id, name })), tools, authors, invalid: loaded.invalid };
}
// Selectable scopes: on the tools screen ArkeLab-wide or any project can be chosen and edited.
function targets(s) {
  const base = (p) => p.name || String(p.path || p.id).split(/[\\/]/).filter(Boolean).pop();
  return {
    global: { type: "global", id: "arkelab", name: "ArkeLab-wide" },
    projects: s.data.projects.map((p) => ({ type: "project", id: p.id, name: base(p) })),
  };
}
// All scopes that have their own tool choices (personal projects).
function otherScopes(s) {
  const named = (type, id) => {
    try {
      return require("./scope-notes.cjs").entity(s, type, id).name;
    } catch {
      return null;
    }
  };
  const out = [];
  for (const [id, tools] of Object.entries(s.data.projectTools || {})) {
    const name = named("project", id);
    if (name) out.push({ type: "project", id, name, tools });
  }
  return out;
}
module.exports = { applyDraft, catalog, entry, validateTools, setState, effective, activeRules, plan, view, targets, guideFor, addCustom, addLinked, removeCustom, sharePlan, prefetch, syncContent, enableIn, validateToolDefs, settingsFile };
