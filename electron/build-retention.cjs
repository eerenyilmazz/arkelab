const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const run = require("node:util").promisify(execFile);

const commitId = /^[a-f0-9]{40,64}$/;

async function runningExecutables() {
  const options = { timeout: 10000, maxBuffer: 4 * 1024 * 1024, windowsHide: true };
  if (process.platform === "win32") {
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-Command",
      "$ErrorActionPreference='Stop'; Get-Process -Name 'ArkeLab Dev*' -ErrorAction SilentlyContinue | ForEach-Object { if (!$_.Path) { throw 'ArkeLab process path unavailable' }; $_.Path }",
    ], options);
    return stdout.split(/\r?\n/).filter(Boolean);
  }
  const { stdout } = await run("ps", ["-axww", "-o", "comm="], options);
  return stdout.split("\n").map((line) => line.trim()).filter(Boolean);
}

async function cleanupBuilds(root, keep, { listExecutables = runningExecutables } = {}) {
  if (!root || !Number.isInteger(keep) || keep < 0 || keep > 5) throw Error("Invalid build cleanup");
  const updateRoot = path.join(root, "app-updates");
  const base = path.join(updateRoot, "builds");
  if (!fs.existsSync(base)) return "No builds to delete";
  if (!fs.lstatSync(base).isDirectory()) throw Error("Could not verify the build folder");
  const realBase = fs.realpathSync(base);
  const builds = fs.readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && commitId.test(entry.name))
    .map(({ name }) => ({ name, at: fs.statSync(path.join(base, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);

  const kept = new Set(builds.slice(0, keep).map(({ name }) => name));
  for (const executable of [process.execPath, ...await listExecutables()]) {
    const build = path.relative(realBase, executable).split(path.sep)[0];
    if (commitId.test(build)) kept.add(build);
  }
  for (const file of ["current.json", "previous.json", "pending.json"]) {
    const pointer = path.join(updateRoot, file);
    if (!fs.existsSync(pointer) && file !== "current.json") continue;
    const record = JSON.parse(fs.readFileSync(pointer, "utf8").replace(/^\uFEFF/, ""));
    if (!commitId.test(record?.commit || "")) throw Error("Could not verify the build record: " + file);
    if (file === "current.json" && !fs.existsSync(path.join(base, record.commit, "verified.json")))
      throw Error("Could not verify the current package");
    kept.add(record.commit);
  }
  let removed = 0;
  for (const { name } of builds) {
    const folder = path.join(base, name);
    if (kept.has(name) || !fs.existsSync(path.join(folder, "verified.json"))) continue;
    fs.rmSync(folder, { recursive: true, force: true });
    removed++;
  }
  return `${removed} old builds deleted, ${builds.length - removed} builds kept`;
}

if (require.main === module) cleanupBuilds(process.argv[2], Number(process.argv[3])).then(console.log, (error) => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = { cleanupBuilds };
