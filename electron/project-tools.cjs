const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const excluded =
  /^(node_modules|arkelab-team|arkelab-profile|team-identity\.json|credentials?|secrets?|.*(?:credentials|secrets|service-account).*\.json|\.git|\.env(?:\..*)?|dist|build|release|target|\.next|\.test-artifacts|\.design-skills|\.codex|\.aws|\.ssh|vendor|coverage|.*\.(?:pem|key|p12|pfx|sqlite|db|log))$/i;
const textFile =
  /\.(md|txt|json|ya?ml|toml|[cm]?[jt]sx?|css|html|py|rs|go|sh|ps1|xml|sql)$/i;
const hash = (text) => crypto.createHash("sha256").update(text).digest("hex");
function scoped(root, relative, write = false, binary = false) {
  if (
    typeof relative !== "string" ||
    !relative ||
    relative.includes("\0") ||
    path.isAbsolute(relative) ||
    relative.split(/[\\/]/).some((p) => p === ".." || excluded.test(p))
  )
    throw Error("The file is outside the allowed scope");
  const base = fs.realpathSync(root),
    target = path.resolve(base, relative);
  let existing =
    write && !fs.existsSync(target) ? path.dirname(target) : target;
  while (write && !fs.existsSync(existing)) existing = path.dirname(existing);
  const actual = fs.realpathSync(existing);
  const rel = path.relative(base, actual);
  if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel))
    throw Error("The link is outside the project scope");
  if (!binary && !textFile.test(target))
    throw Error("Only text source files are supported");
  return target;
}
function otherRoots(s,id){
  const root=fs.realpathSync(s.project(id).path);
  return s.data.projects.filter(p=>p.id!==id&&fs.existsSync(p.path)).map(p=>fs.realpathSync(p.path)).filter(other=>{const rel=path.relative(root,other);return rel&&rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);});
}
function list(root, privateRoot, denied=[]) {
  if (privateRoot && fs.existsSync(privateRoot)) privateRoot = fs.realpathSync(privateRoot);
  const files = [];
  let visited = 0,
    truncated = false;
  function visit(folder, depth) {
    if (depth > 10 || files.length >= 3000 || visited > 10000) {
      truncated = true;
      return;
    }
    // Files before folders, so a large subfolder cannot hide root manifests from a truncated scan.
    const entries = fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => Number(a.isDirectory()) - Number(b.isDirectory()));
    for (const e of entries) {
      if (++visited > 10000 || files.length >= 3000) {
        truncated = true;
        return;
      }
      if (excluded.test(e.name) || e.isSymbolicLink()) continue;
      const full = path.join(folder, e.name);
      if(denied.some(other=>path.resolve(full)===path.resolve(other)))continue;
      if (privateRoot && path.resolve(full) === path.resolve(privateRoot))
        continue;
      if (e.isDirectory()) visit(full, depth + 1);
      else if (
        e.isFile() &&
        textFile.test(e.name) &&
        fs.statSync(full).size <= 256 * 1024
      )
        files.push(path.relative(root, full).split(path.sep).join("/"));
    }
  }
  visit(fs.realpathSync(root), 0);
  return { files, truncated };
}
module.exports = {
  scopedPath: scoped,
  projectScan(id) {
    this.fileTarget(id, "arkelab-scope-validation.md", true);
    const p = this.project(id),
      inventory = list(p.path, this.privateRoot || path.dirname(this.file),otherRoots(this,id));
    let scripts = {},
      manifest = null;
    if (inventory.files.includes("package.json") || fs.statSync(path.join(p.path, "package.json"), { throwIfNoEntry: false })?.isFile()) {
      try {
        manifest = JSON.parse(
          fs.readFileSync(path.join(p.path, "package.json"), "utf8"),
        );
        scripts = manifest.scripts || {};
      } catch {
        /* Malformed manifest remains visible as a file. */
      }
    }
    const result = {
      ...inventory,
      scripts,
      name: manifest?.name || p.name,
      instructions: inventory.files.filter((f) =>
        /(^|\/)(AGENTS|CLAUDE|README)\.md$/.test(f),
      ),
      scannedAt: new Date().toISOString(),
    };
    this.data.scans[id] = result;
    this.save();
    return result;
  },
  fileTarget(id, relative, write = false, binary = false) {
    const target = scoped(this.project(id).path, relative, write, binary);
    let existing = target;
    while (!fs.existsSync(existing)) existing = path.dirname(existing);
    const actual=fs.realpathSync(existing);
    if(otherRoots(this,id).some(other=>{const rel=path.relative(other,actual);return !rel||rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);}))throw Error('The file is in another project\'s scope');
    const privateRoot = fs.realpathSync(
      this.privateRoot || path.dirname(this.file),
    );
    const rel = path.relative(privateRoot, fs.realpathSync(existing));
    const root = fs.realpathSync(this.project(id).path),
      // Compare real paths on both sides: the data folder may sit behind a link (macOS /var -> /private/var).
      worktree = path.relative(path.join(fs.realpathSync(path.dirname(this.file)), "worktrees"), root);
    const ownWorktree =
      worktree &&
      !worktree.startsWith(".." + path.sep) &&
      worktree !== ".." &&
      !path.isAbsolute(worktree);
    if (
      !ownWorktree &&
      (!rel ||
        (!rel.startsWith(".." + path.sep) &&
          rel !== ".." &&
          !path.isAbsolute(rel)))
    )
      throw Error("ArkeLab personal data is outside the project file scope");
    return target;
  },
  fileRead(id, relative) {
    const file = this.fileTarget(id, relative);
    if (fs.statSync(file).size > 256 * 1024)
      throw Error("The file exceeds the 256KB limit");
    const content = fs.readFileSync(file, "utf8");
    return { path: relative, content, hash: hash(content) };
  },
  fileWrite(id, relative, content, expectedHash) {
    if (typeof content !== "string" || Buffer.byteLength(content) > 256 * 1024)
      throw Error("The text exceeds the 256KB limit");
    const file = this.fileTarget(id, relative, true);
    const exists = fs.existsSync(file);
    if (
      exists &&
      (!expectedHash || hash(fs.readFileSync(file, "utf8")) !== expectedHash)
    )
      throw Error("The file changed; reopen it and review the diff");
    if (!exists && expectedHash)
      throw Error("The file was deleted; check again");
    fs.writeFileSync(file, content, { flag: exists ? "w" : "wx" });
    return this.fileRead(id, relative);
  },
  contextIndex(projectId, force = false) {
    this.fileTarget(projectId, "arkelab-scope-validation.md", true);
    const root = fs.realpathSync(this.project(projectId).path),
      inventory = list(root, this.privateRoot || path.dirname(this.file),otherRoots(this,projectId));
    const folder = path.join(path.dirname(this.file), "indexes");
    fs.mkdirSync(folder, { recursive: true });
    const target = path.join(folder, hash(projectId) + ".json");
    let previous = {};
    try {
      const saved = JSON.parse(fs.readFileSync(target, "utf8"));
      if (saved.root === root && saved.schema === 1) previous = saved.entries;
    } catch {}
    const entries = {};
    let bytes = 0,
      changed = 0,
      truncated = inventory.truncated;
    for (const file of inventory.files) {
      if(file==='arkelab-scope.md')continue; // Scope text is resolved live, never from a stale index.
      const stat = fs.statSync(path.join(root, file));
      if (
        !force &&
        previous[file]?.mtimeMs === stat.mtimeMs &&
        previous[file]?.bytes === stat.size
      ) {
        bytes += stat.size;
        if (bytes > 8 * 1024 * 1024) {
          truncated = true;
          break;
        }
        entries[file] = previous[file];
        continue;
      }
      const value = this.fileRead(projectId, file);
      bytes += Buffer.byteLength(value.content);
      if (bytes > 8 * 1024 * 1024) {
        truncated = true;
        break;
      }
      if (previous[file]?.hash === value.hash)
        entries[file] = {
          ...previous[file],
          mtimeMs: stat.mtimeMs,
          bytes: stat.size,
        };
      else {
        changed++;
        entries[file] = {
          hash: value.hash,
          mtimeMs: stat.mtimeMs,
          bytes: stat.size,
          lines: value.content
            .split("\n")
            .map((line) =>
              /(api[_-]?key|access[_-]?token|token|password|client[_-]?secret|secret|authorization)\s*['"]?\s*[:=]\s*(?:['"][^'"]{8,}|[a-zA-Z0-9_.\/+-]{12,})/i.test(
                line,
              )
                ? "[Secret-like line not indexed]"
                : line,
            ),
        };
      }
    }
    const result = {
      schema: 1,
      root,
      entries,
      indexedCount: Object.keys(entries).length,
      changedCount: changed,
      truncated,
      indexedAt: new Date().toISOString(),
    };
    const temporary = target + "." + crypto.randomUUID() + ".tmp";
    fs.writeFileSync(temporary, JSON.stringify(result));
    fs.renameSync(temporary, target);
    return result;
  },
  contextSearch(projectId, query) {
    if (typeof query !== "string" || query.trim().length < 2)
      throw Error("Search must be at least 2 characters");
    this.project(projectId);
    const index = this.contextIndex(projectId),
      results = require('./scope-notes.cjs').chain(this,projectId).filter(item=>((item.purpose||'')+'\n'+(item.rules||'')).toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr'))).map(item=>({file:'arkelab-scope.md',scope:item.type,line:1,text:((item.purpose||'')+'\n'+(item.rules||'')).slice(0,300)}));
    for (const [file, entry] of Object.entries(index.entries)) {
      for (let i = 0; i < entry.lines.length && results.length < 80; i++)
        if (
          entry.lines[i]
            .toLocaleLowerCase("tr")
            .includes(query.toLocaleLowerCase("tr"))
        )
          results.push({
            file,
            line: i + 1,
            text: entry.lines[i].slice(0, 300),
            hash: entry.hash,
          });
      if (results.length >= 80) break;
    }
    return {
      results,
      truncated: index.truncated || results.length >= 80,
      source: "Local full text · no model",
      indexedAt: index.indexedAt,
      indexedCount: index.indexedCount,
      changedCount: index.changedCount,
    };
  },
  contextPrepare(projectId) {
    const project = this.project(projectId),
      scan = this.projectScan(projectId);
    const items = [
      {name:'Parent scope info',reason:'ArkeLab → project only',content:require('./scope-notes.cjs').markdown(this,projectId)},
      {
        name: "Project work summary",
        reason: "Selected project ID and manifest commands",
        content: `Project: ${project.name}\nKomutlar: ${JSON.stringify(scan.scripts)}\nGuidelines: ${scan.instructions.join(", ")}`,
      },
    ];
    for (const pin of Object.values(project.pins || {}))
      items.push({
        name: pin.snapshot.name,
        version: pin.version,
        hash: pin.hash,
        reason: "Package the user pinned to this project",
        content: pin.snapshot.content,
      });
    let remaining = 12000;
    const prepared = items.map((item) => {
      const content = item.content.slice(0, Math.max(0, remaining));
      remaining -= content.length;
      return {
        ...item,
        content,
        characters: content.length,
        truncated: content.length < item.content.length,
        loadedIntoProvider: false,
      };
    });
    return {
      projectId,
      prepared,
      characters: prepared.reduce((n, i) => n + i.characters, 0),
      text: prepared.map((i) => `## ${i.name}\n${i.content}`).join("\n\n"),
      providerContext:
        "Not sent to the provider; native hidden context unknown",
    };
  },
  async gitFiles(id) {
    const { stdout } = await run(
      "git",
      ["-c", "core.quotepath=false", "status", "--porcelain=v1", "--untracked-files=all", "-z"],
      { cwd: this.project(id).path, windowsHide: true, maxBuffer: 2e6 },
    );
    const entries = stdout.split("\0"),
      files = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!e) continue;
      const status = e.slice(0, 2);
      const relative=e.slice(3);
      const managed=/^(?:arkelab-profile|arkelab-team)(?:[\\/]|$)/i.test(relative);
      if(!managed)files.push({
        status,
        path: relative,
        staged: status[0] !== " " && status[0] !== "?",
        conflict: ["DD", "AU", "UD", "UA", "DU", "AA", "UU"].includes(status),
      });
      if (/[RC]/.test(status)) i++;
    }
    return files;
  },
};
module.exports.scoped = scoped;
module.exports.hash = hash;
