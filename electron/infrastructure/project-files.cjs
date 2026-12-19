// @ts-check
// File access inside a project folder for file plans: refuses links, keeps every new folder inside the project scope.
const fs = require("node:fs");
const path = require("node:path");
const { scopedPath } = require("../project-tools.cjs");

/**
 * @param {{
 *   project: (id: string) => { path: string },
 *   fileTarget: (projectId: string, relative: string, allowMissing: boolean) => string,
 *   fileRead: (projectId: string, relative: string) => { path: string, content: string, hash: string },
 *   fileWrite: (projectId: string, relative: string, content: string, expectedHash: string | null) => unknown,
 * }} s
 */
function projectFiles(s) {
  /** The file's content and hash, or null content and hash when it does not exist. @param {string} projectId @param {string} relative */
  function readOptional(projectId, relative) {
    const root = fs.realpathSync(s.project(projectId).path);
    const target = s.fileTarget(projectId, relative, true);
    let current = target;
    while (current !== root) {
      if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw Error("File operations don't change symbolic links; choose the real source path");
      const parent = path.dirname(current);
      if (parent === current) throw Error("The file is not in the project scope");
      current = parent;
    }
    try {
      return s.fileRead(projectId, relative);
    } catch (e) {
      if (/** @type {any} */ (e).code !== "ENOENT") throw e;
      s.fileTarget(projectId, relative, true);
      return { path: relative, content: null, hash: null };
    }
  }

  return {
    readOptional,
    /** Plain existence check under the project folder (no scope resolution, as before). @param {string} projectId @param {string} relative */
    exists: (projectId, relative) => fs.existsSync(path.join(s.project(projectId).path, relative)),
    /** Creates a new file directly under the real project folder; fails if it already exists. @param {string} projectId @param {string} relative @param {string} content */
    createNew(projectId, relative, content) {
      const root = fs.realpathSync(s.project(projectId).path);
      fs.writeFileSync(path.join(root, relative), content, { flag: "wx" });
    },
    /** @param {string} projectId @param {string} relative @param {string} expectedHash */
    remove(projectId, relative, expectedHash) {
      const target = s.fileTarget(projectId, relative, true);
      if (s.fileRead(projectId, relative).hash !== expectedHash) throw Error("The file to delete changed");
      fs.unlinkSync(target);
    },
    /** Creates missing parent folders one by one, checking each stays in scope, then writes. @param {string} projectId @param {string} relative @param {string} content @param {string | null} expectedHash */
    write(projectId, relative, content, expectedHash) {
      const root = s.project(projectId).path;
      const target = s.fileTarget(projectId, relative, true);
      const relativeParent = path.relative(root, path.dirname(target));
      const parts = relativeParent ? relativeParent.split(path.sep) : [];
      let current = root;
      for (const part of parts) {
        current = path.join(current, part);
        if (!fs.existsSync(current)) fs.mkdirSync(current);
        scopedPath(root, path.relative(root, path.join(current, "validation.txt")), true);
      }
      s.fileWrite(projectId, relative, content, expectedHash);
    },
  };
}

module.exports = { projectFiles };
