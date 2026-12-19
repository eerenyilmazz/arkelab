// @ts-check
// Files under the personal data folder that retention may read and delete. Links and paths outside the folder are refused.
const fs = require("node:fs");
const path = require("node:path");

const PRIVATE_FILE = /^(service-logs|agent-logs|indexes)\/[a-zA-Z0-9_.-]+$/;

/** @param {() => string} dataRoot the folder that holds the personal state file */
function privateDataFiles(dataRoot) {
  /** @param {string} relative */
  function resolve(relative) {
    if (!PRIVATE_FILE.test(relative)) throw Error("The private data file is out of scope");
    const root = fs.realpathSync(dataRoot());
    const file = path.join(root, ...relative.split("/"));
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw Error("A link or non-regular data file is not deleted");
    const rel = path.relative(root, fs.realpathSync(file));
    if (rel.startsWith("..") || path.isAbsolute(rel)) throw Error("Cannot go outside the private data folder");
    return { file, stat };
  }
  return {
    /** Regular files directly inside a private folder; a missing or linked folder is skipped. @param {string} folder */
    list(folder) {
      const full = path.join(dataRoot(), folder);
      if (!fs.existsSync(full) || fs.lstatSync(full).isSymbolicLink()) return [];
      return fs
        .readdirSync(full, { withFileTypes: true })
        .filter((entry) => entry.isFile() && !entry.isSymbolicLink())
        .map((entry) => {
          const relative = folder + "/" + entry.name;
          const { stat } = resolve(relative);
          return { relative, id: path.parse(entry.name).name, size: stat.size, mtimeMs: stat.mtimeMs };
        });
    },
    /** @param {string} relative */
    read: (relative) => fs.readFileSync(resolve(relative).file),
    /** @param {string} relative */
    remove: (relative) => fs.unlinkSync(resolve(relative).file),
    /** @param {string} relative */
    recordId: (relative) => path.parse(relative).name,
  };
}

module.exports = { privateDataFiles };
