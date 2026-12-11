// Turns the repo's plugins/<author>/<extension>/manifest.json records into catalog entries.
// Documents and skills only add a rule line. Hooks and MCP run commands: the command is written explicitly in the manifest and only written to the project with a file plan the user approved.
const fs = require("node:fs");
const path = require("node:path");
const authorPattern = /^[a-z][a-z0-9-]{2,23}$/;
const idPattern = /^[a-z][a-z0-9-]{1,29}$/;
const types = ["doc", "skill", "hook", "mcp"];
const modes = ["always", "on-demand"];
const hookEvents = ["PreToolUse", "PostToolUse", "UserPromptSubmit", "SessionStart", "Stop"];
const root = () => path.join(__dirname, "..", "plugins");
const text = (v, min, max, label) => {
  if (typeof v !== "string" || v.trim().length < min || v.length > max || /[\0]/.test(v))
    throw Error(label + " must be " + min + "–" + max + " characters");
  return v.trim();
};
const line = (v, min, max, label) => {
  const t = text(v, min, max, label);
  if (/[\r\n]/.test(t)) throw Error(label + " must be a single line");
  return t;
};
const exact = (obj, keys, label) => {
  if (!obj || typeof obj !== "object" || Array.isArray(obj) || Object.keys(obj).some((k) => !keys.includes(k)))
    throw Error(label + " field is invalid or contains an undefined key");
  return obj;
};
// For size, external (GitHub) content is not copied, only a link is kept. The version is pinned to a commit and a content digest;
// so a silent upstream change cannot alter the agent instruction.
function linkOf(l) {
  exact(l, ["repo", "ref", "path", "sha256", "digest"], "link");
  if (typeof l.repo !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9._-]{1,100}$/.test(l.repo)) throw Error("link.repo must be in owner/name format");
  if (typeof l.ref !== "string" || !/^[0-9a-f]{40}$/.test(l.ref)) throw Error("link.ref must be a 40-character commit (pinned version)");
  if (typeof l.path !== "string" || !/^[A-Za-z0-9._\/-]{1,200}$/.test(l.path) || l.path.startsWith("/") || l.path.split("/").includes("..")) throw Error("Invalid link.path");
  // Single file: sha256. Folder (multi-file skill package): digest. Exactly one of them.
  if ((l.sha256 === undefined) === (l.digest === undefined)) throw Error("link needs sha256 (file) or digest (folder)");
  const hash = l.sha256 === undefined ? l.digest : l.sha256;
  if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) throw Error("link." + (l.sha256 === undefined ? "digest" : "sha256") + " is invalid");
  return { repo: l.repo, ref: l.ref, path: l.path.replace(/\/+$/, ""), ...(l.sha256 === undefined ? { digest: hash } : { sha256: hash }) };
}
// Returns a catalog entry for a valid manifest; errors with the reason if invalid.
// read(file) gives the text of a file in the extension folder; the PR check reads from GitHub, not the disk.
// prefix: "p" an extension in the repo, "u" a personal tool the user added manually or with an agent.
function validate(manifest, author, folderId, read, prefix = "p") {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw Error("The manifest must be an object");
  const allowed = ["schema", "id", "name", "author", "type", "summary", "trigger", "mode", "whenToUse", "pros", "cons", "file", "runs", "hook", "mcp", "link", "target"];
  if (Object.keys(manifest).some((k) => !allowed.includes(k))) throw Error("The manifest has an undefined field");
  if (manifest.schema !== 1) throw Error("The manifest must be schema 1");
  if (!authorPattern.test(author) || manifest.author !== author) throw Error("The author must match the folder name");
  if (!idPattern.test(folderId) || manifest.id !== folderId) throw Error("The extension ID must match the folder name");
  if (!types.includes(manifest.type)) throw Error("The type must be doc, skill, hook or mcp");
  if (manifest.type !== "hook" && manifest.hook !== undefined) throw Error("The hook field is only for the hook type");
  if (manifest.type !== "mcp" && manifest.mcp !== undefined) throw Error("The mcp field is only for the mcp type");
  if (!["hook", "mcp"].includes(manifest.type) && manifest.runs !== undefined) throw Error("The runs field is only for the hook and mcp types");
  // An update added to someone else's role/template/add-on package: the record doesn't change, the extension is applied together with that record when it is on.
  let target = null;
  if (manifest.target !== undefined) {
    if (!["doc", "skill"].includes(manifest.type)) throw Error("target is only for documents and skills");
    exact(manifest.target, ["kind", "id"], "target");
    if (!["role", "template", "addon"].includes(manifest.target.kind) || typeof manifest.target.id !== "string" || !/^[a-zA-Z0-9_.:@/-]{1,120}$/.test(manifest.target.id)) throw Error("target must be {kind: role|template|addon, id}");
    target = { kind: manifest.target.kind, id: manifest.target.id };
  }
  const file = text(manifest.file, 1, 120, "File name");
  if (path.isAbsolute(file) || file.split(/[\\/]/).includes("..") || file.includes(":")) throw Error("The file path must be in the extension folder");
  let link = null;
  if (manifest.link !== undefined) {
    if (!["doc", "skill"].includes(manifest.type)) throw Error("link is only for documents and skills");
    link = linkOf(manifest.link);
  } else {
    let content;
    try {
      content = read(file);
    } catch {
      throw Error("Could not read the extension file: " + file);
    }
    if (!content.trim() || content.length > 60000) throw Error("The extension file is empty or longer than 60000 characters");
  }
  // Classification is required: "always" enters the context in every session (behavior/output rules only), "on-demand" is only called on its trigger.
  const mode = manifest.mode === undefined ? "on-demand" : manifest.mode;
  if (!modes.includes(mode)) throw Error("mode must be always or on-demand");
  if (mode === "always" && ["hook", "mcp"].includes(manifest.type)) throw Error("Hooks and MCP run only when needed, not always (mode on-demand)");
  const trigger = line(manifest.trigger, 10, 200, mode === "always" ? "Rule (instruction that always applies)" : "Trigger (when to call it)");
  if (mode === "on-demand" && /always|in every job|every session/i.test(trigger))
    throw Error("The trigger must be a concrete situation; if it always applies, use mode: always and write the instruction");
  const entryId = prefix + "-" + author + "-" + folderId,
    relFile = file.replace(/\\/g, "/");
  const entry = {
    id: entryId,
    origin: prefix === "u" ? "personal" : "repo",
    ...(link ? { link, linked: true } : {}),
    ...(target ? { target } : {}),
    file: relFile,
    // When on, the content is written to the project at this path; the rule also points to this path, so the file is found in other projects too.
    toolPath: ".arkelab/tools/" + entryId + "/" + relFile,
    mode,
    trigger,
    kind: "repo-plugin",
    author,
    pluginType: manifest.type,
    title: text(manifest.name, 2, 60, "Ad"),
    summary: text(manifest.summary, 10, 200, "Summary"),
    pros: text(manifest.pros, 20, 400, "Pros"),
    cons: text(manifest.cons, 20, 400, "Cons"),
    whenToUse: trigger,
    native: {},
    manual: {},
    defaultState: "off",
    path: "plugins/" + author + "/" + folderId + "/" + file.replace(/\\/g, "/"),
  };
  // The trigger stays at the start: even if the line is shortened, when to call it is not lost.
  // In a folder package the script and data files sit next to SKILL.md; paths are read relative to this folder.
  const where = link?.digest ? "folder: .arkelab/tools/" + entryId + "/ (" + relFile + "; script and data paths are relative to this folder)" : "file: " + entry.toolPath;
  entry.rule = mode === "always" ? entry.title + " (" + author + "): " + trigger : trigger + " → " + entry.title + " (" + author + "), " + where;
  // The target record shows on the rule line; the agent only applies it for its own role (ARKELAB_ROLE_ID) or the template in its project.
  if (target) entry.rule = "[" + { role: "role", template: "template", addon: "add-on package" }[target.kind] + ": " + target.id + "] " + entry.rule;
  if (manifest.type === "hook") {
    entry.runs = line(manifest.runs, 20, 400, "What it runs");
    const h = exact(manifest.hook, ["event", "matcher", "command"], "hook");
    if (!hookEvents.includes(h.event)) throw Error("hook.event must be one of: " + hookEvents.join(", "));
    entry.hook = { event: h.event, command: line(h.command, 5, 300, "hook.command"), ...(h.matcher === undefined ? {} : { matcher: line(h.matcher, 1, 100, "hook.matcher") }) };
    entry.rule += " Runs: " + entry.runs;
  }
  if (manifest.type === "mcp") {
    entry.runs = line(manifest.runs, 20, 400, "What it runs");
    const m = exact(manifest.mcp, ["command", "args"], "mcp");
    if (m.args !== undefined && (!Array.isArray(m.args) || m.args.length > 10)) throw Error("mcp.args must be a list of at most 10 items");
    entry.mcp = { command: line(m.command, 1, 200, "mcp.command"), args: (m.args || []).map((a) => line(a, 1, 200, "mcp.args item")) };
    // Could not verify the Codex project MCP file; the user adds this table to their own ~/.codex/config.toml.
    entry.manual = { codex: "[mcp_servers.arke-" + author + "-" + folderId + "]\ncommand = " + JSON.stringify(entry.mcp.command) + "\nargs = " + JSON.stringify(entry.mcp.args) };
    entry.rule += " Runs: " + entry.runs;
  }
  return entry;
}
// A broken extension does not affect the app or other extensions; it is skipped and written to the invalid list.
let lastBase = root();
function load(base = root()) {
  lastBase = base;
  const plugins = [],
    invalid = [];
  let authors = [];
  try {
    authors = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    return { plugins, invalid };
  }
  for (const a of authors.slice(0, 100)) {
    let ids = [];
    try {
      ids = fs.readdirSync(path.join(base, a.name), { withFileTypes: true }).filter((d) => d.isDirectory());
    } catch {}
    for (const p of ids.slice(0, 100)) {
      const dir = path.join(base, a.name, p.name);
      try {
        plugins.push(
          validate(JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")), a.name, p.name, (file) => {
            if (!fs.statSync(path.join(dir, file)).isFile()) throw Error("not a file");
            return fs.readFileSync(path.join(dir, file), "utf8");
          }),
        );
      } catch (e) {
        invalid.push({ path: a.name + "/" + p.name, error: e.message });
      }
    }
  }
  return { plugins, invalid };
}
const authorToggle = (author) => "a-" + author;
// The content file of a repo extension; the text written to the project when it is on.
function readContent(entry, base = lastBase) {
  const [, author, id] = entry.path.split("/");
  return fs.readFileSync(path.join(base, author, id, entry.file), "utf8");
}
module.exports = { load, validate, authorToggle, authorPattern, readContent };
