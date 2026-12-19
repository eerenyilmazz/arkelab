// @ts-check
// The linked team Git repository: hook-free Git calls and the catalog file with link and size checks.
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

const CATALOG_FILE = "arkelab-catalog.json";
const MAX_CATALOG_BYTES = 2e6;

/** @param {() => string} hooksRoot folder that holds an empty hooks directory, so repository hooks never run */
function teamRepository(hooksRoot) {
  /** @param {string} file */
  const unsafe = (file) => fs.existsSync(file) && (fs.lstatSync(file).isSymbolicLink() || fs.statSync(file).size > MAX_CATALOG_BYTES);
  return {
    CATALOG_FILE,
    MAX_CATALOG_BYTES,
    /** @param {string} folder */
    async topLevel(folder) {
      const real = fs.realpathSync(folder);
      const result = await run("git", ["rev-parse", "--show-toplevel"], { cwd: real, windowsHide: true, timeout: 10000 });
      return fs.realpathSync(result.stdout.trim());
    },
    /** @param {string} folder @param {string[]} args */
    async git(folder, args) {
      const hooks = path.join(hooksRoot(), "disabled-git-hooks");
      fs.mkdirSync(hooks, { recursive: true });
      const r = await run("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=" + hooks, ...args], { cwd: folder, windowsHide: true, timeout: 60000, maxBuffer: 2e6 });
      return r.stdout;
    },
    /** @param {string} folder */
    catalogPath: (folder) => path.join(folder, CATALOG_FILE),
    /** The current catalog text, or null; throws when the path is a link or too large. @param {string} file @param {string} message */
    readCatalog(file, message) {
      if (unsafe(file)) throw Error(message);
      return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    },
    /** Writes only inside the repository folder and never through a link. @param {string} file @param {string} repositoryPath @param {string} content @param {boolean} create */
    writeCatalog(file, repositoryPath, content, create) {
      const realParent = fs.realpathSync(path.dirname(file));
      if (realParent !== fs.realpathSync(repositoryPath) || (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink())) throw Error("The catalog path is not safe");
      fs.writeFileSync(file, content, { flag: create ? "wx" : "w" });
    },
  };
}

module.exports = { teamRepository };
