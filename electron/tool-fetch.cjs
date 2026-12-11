// Downloads the content of linked (GitHub) tools. Two forms:
//   file   : link {repo, ref, path, sha256}  a single file, verified with SHA-256
//   package: link {repo, ref, path, digest}  a folder (multi-file skill), each file verified with its Git blob digest
// Content goes to the cache in app data; it is copied into the project only under .arkelab/tools/<id>/ managed by ArkeLab.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const maxBytes = 200000;
const limits = { files: 200, total: 6000000, file: 2000000 };
let fetcher = (...args) => fetch(...args);
// Can be replaced so tests run without a network.
const setFetcher = (fn) => {
  fetcher = fn || ((...args) => fetch(...args));
};
const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");
const blobSha = (buf) => crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob " + buf.length + "\0"), buf])).digest("hex");
const repoPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9._-]{1,100}$/;
const pathPattern = /^[A-Za-z0-9._\/-]{1,200}$/;
const rawUrl = (link, file = link.path) => "https://raw.githubusercontent.com/" + link.repo + "/" + link.ref + "/" + file;
const isPackage = (link) => Boolean(link?.digest);
async function get(url, headers = {}) {
  const response = await fetcher(url, { redirect: "error", headers: { "User-Agent": "ArkeLab", ...headers }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Error("GitHub request failed: HTTP " + response.status);
  return response;
}
const cacheRoot = (s) => path.join(path.dirname(s.file), "tool-cache");
const cacheFile = (s, link) => path.join(cacheRoot(s), link.sha256 + ".txt");
const packageDir = (s, link) => path.join(cacheRoot(s), "pkg-" + link.digest);

// ---- single file -----------------------------------------------------------------------------------------------
async function downloadFile(link) {
  const response = await get(rawUrl(link));
  const length = Number(response.headers?.get?.("content-length") || 0);
  if (length > maxBytes) throw Error("Content exceeds " + maxBytes + " bytes");
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw Error("Content exceeds " + maxBytes + " bytes");
  if (sha256(text) !== link.sha256) throw Error("The content digest does not match; the source may have changed, add the tool again");
  return text;
}
function readFileCache(s, link) {
  try {
    const text = fs.readFileSync(cacheFile(s, link), "utf8");
    return sha256(text) === link.sha256 ? text : null;
  } catch {
    return null;
  }
}

// ---- package (folder) ------------------------------------------------------------------------------------------
const reserved = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
function safeRel(rel) {
  const parts = rel.split("/");
  if (!/^[A-Za-z0-9._\/@+-]{1,200}$/.test(rel) || rel.startsWith("/") || parts.some((p) => !p || p === "." || p === ".." || p.toLowerCase() === ".git" || reserved.test(p) || /[. ]$/.test(p)))
    throw Error("Unsafe file path in the package: " + rel.slice(0, 80));
  return rel;
}
// The file list of the folder at the pinned commit (from the Git tree). Symbolic links and submodules are refused; size limits apply.
async function packageEntries(link) {
  const body = await (await get("https://api.github.com/repos/" + link.repo + "/git/trees/" + link.ref + "?recursive=1", { Accept: "application/vnd.github+json" })).json();
  if (body.truncated) throw Error("The repository tree is too large (truncated)");
  const prefix = link.path.replace(/\/+$/, "") + "/";
  const rows = (body.tree || []).filter((e) => e.path.startsWith(prefix));
  if (rows.some((e) => e.mode === "120000" || e.type === "commit")) throw Error("The package contains a symbolic link or submodule");
  const entries = rows.filter((e) => e.type === "blob").map((e) => ({ rel: safeRel(e.path.slice(prefix.length)), sha: e.sha, mode: e.mode, size: e.size }));
  if (!entries.length) throw Error("Folder not found or empty: " + link.path);
  if (entries.length > limits.files) throw Error("Package has more than " + limits.files + " files");
  if (entries.some((e) => !/^[0-9a-f]{40}$/.test(e.sha) || e.size > limits.file)) throw Error("Package has a file exceeding " + limits.file + " bytes");
  if (entries.reduce((n, e) => n + e.size, 0) > limits.total) throw Error("Package " + limits.total + " bytes");
  return entries.sort((a, b) => (a.rel < b.rel ? -1 : 1));
}
const digestOf = (entries) => sha256(entries.map((e) => e.rel + "\t" + e.sha + "\t" + e.mode + "\n").join(""));
async function mapLimit(items, size, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}
async function downloadPackage(s, link, entries) {
  const out = packageDir(s, link),
    tmp = out + ".tmp-" + process.pid + "-" + Date.now();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  try {
    await mapLimit(entries, 6, async (e) => {
      const buf = Buffer.from(await (await get(rawUrl(link, link.path.replace(/\/+$/, "") + "/" + e.rel))).arrayBuffer());
      if (buf.length !== e.size || blobSha(buf) !== e.sha) throw Error("File digest does not match: " + e.rel);
      const dest = path.join(tmp, e.rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, buf);
    });
    fs.writeFileSync(path.join(tmp, ".complete"), link.digest);
    fs.rmSync(out, { recursive: true, force: true });
    fs.renameSync(tmp, out);
  } catch (error) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw error;
  }
}
const packageReady = (s, link) => {
  try {
    return fs.readFileSync(path.join(packageDir(s, link), ".complete"), "utf8") === link.digest;
  } catch {
    return false;
  }
};
function listPackage(dir) {
  const files = [];
  const walk = (base, rel) => {
    for (const entry of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
      const next = rel ? rel + "/" + entry.name : entry.name;
      if (entry.isDirectory()) walk(base, next);
      else if (entry.isFile() && next !== ".complete") files.push(next);
    }
  };
  walk(dir, "");
  return files.sort();
}

// ---- shared entry points ---------------------------------------------------------------------------------------
const isCached = (s, link) => (isPackage(link) ? packageReady(s, link) : readFileCache(s, link) !== null);
async function ensure(s, link) {
  if (isPackage(link)) {
    if (!packageReady(s, link)) {
      const entries = await packageEntries(link);
      if (digestOf(entries) !== link.digest) throw Error("The package digest does not match; the source may have changed, add the tool again");
      await downloadPackage(s, link, entries);
    }
    return packageDir(s, link);
  }
  const cached = readFileCache(s, link);
  if (cached !== null) return cached;
  const text = await downloadFile(link);
  fs.mkdirSync(path.dirname(cacheFile(s, link)), { recursive: true });
  fs.writeFileSync(cacheFile(s, link), text, "utf8");
  return text;
}
// Resolves the branch/tag/commit the user gave to a commit. If the path is a file it pins a file, if a folder a package (trust on first sight).
async function pin(s, { repo, ref, path: target }) {
  if (typeof repo !== "string" || !repoPattern.test(repo)) throw Error("repo must be in owner/name format");
  if (typeof ref !== "string" || !/^[A-Za-z0-9._\/-]{1,100}$/.test(ref) || ref.includes("..")) throw Error("Invalid ref");
  if (typeof target !== "string" || !pathPattern.test(target) || target.startsWith("/") || target.split("/").includes("..")) throw Error("Invalid path");
  const commit = (await (await get("https://api.github.com/repos/" + repo + "/commits/" + encodeURIComponent(ref), { Accept: "application/vnd.github+json" })).json()).sha;
  if (typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) throw Error("Could not resolve the commit");
  const clean = target.replace(/\/+$/, "");
  const tree = await (await get("https://api.github.com/repos/" + repo + "/git/trees/" + commit + "?recursive=1", { Accept: "application/vnd.github+json" })).json();
  if (tree.truncated) throw Error("The repository tree is too large (truncated)");
  const isFile = (tree.tree || []).some((e) => e.type === "blob" && e.path === clean);
  if (isFile) {
    const text = await (await get(rawUrl({ repo, ref: commit }, clean))).text();
    if (!text.trim() || Buffer.byteLength(text, "utf8") > maxBytes) throw Error("Content is empty or " + maxBytes + " bytes");
    const link = { repo, ref: commit, path: clean, sha256: sha256(text) };
    fs.mkdirSync(path.dirname(cacheFile(s, link)), { recursive: true });
    fs.writeFileSync(cacheFile(s, link), text, "utf8");
    return link;
  }
  const probe = { repo, ref: commit, path: clean };
  const entries = await packageEntries(probe);
  if (!entries.some((e) => e.rel === "SKILL.md" || e.rel.endsWith(".md"))) throw Error("No .md file (SKILL.md) found in the folder");
  const link = { ...probe, digest: digestOf(entries) };
  await downloadPackage(s, link, entries);
  return link;
}
// Copies the package to the managed folder in the project: <project>/.arkelab/tools/<toolId>/. Writes only inside this folder,
// refuses if parent folders have a symbolic link/junction, clears the old content when the digest changes. true: something was written.
function installPackage(s, link, projectRoot, toolId) {
  if (!isPackage(link) || !packageReady(s, link)) throw Error("The package has not been downloaded yet");
  const root = fs.realpathSync.native(projectRoot);
  let dir = root;
  for (const part of [".arkelab", "tools", toolId]) {
    dir = path.join(dir, part);
    let stat = null;
    try {
      stat = fs.lstatSync(dir);
    } catch {}
    if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) throw Error("The managed folder is not safe: " + part);
    if (!stat) fs.mkdirSync(dir);
  }
  const marker = path.join(dir, ".arkelab-tool.json"),
    source = packageDir(s, link),
    files = listPackage(source);
  try {
    const current = JSON.parse(fs.readFileSync(marker, "utf8"));
    if (current.digest === link.digest && files.every((rel) => fs.existsSync(path.join(dir, rel)))) return false;
  } catch {}
  for (const entry of fs.readdirSync(dir)) fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
  for (const rel of files) {
    const dest = path.join(dir, rel);
    if (path.relative(dir, dest).startsWith("..") || path.isAbsolute(path.relative(dir, dest))) throw Error("The path goes outside the folder: " + rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(source, rel), dest);
  }
  fs.writeFileSync(marker, JSON.stringify({ digest: link.digest, repo: link.repo, ref: link.ref, path: link.path }, null, 2));
  return true;
}
module.exports = { setFetcher, sha256, blobSha, rawUrl, isPackage, isCached, ensure, pin, installPackage, packageDir, listPackage, readCached: (s, link) => (isPackage(link) ? (packageReady(s, link) ? packageDir(s, link) : null) : readFileCache(s, link)), cacheFile };
