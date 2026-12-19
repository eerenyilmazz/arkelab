// @ts-check
const path = require("node:path");
/**
 * True when two projects are the same or one project's folder contains the other's.
 * @param {{ data: { projects: Array<{ id: string, path?: string | null }> } }} services
 * @param {string} a project id
 * @param {string} b project id
 * @returns {boolean}
 */
function overlaps(services, a, b) {
  if (a === b) return true;
  const roots = [a, b].map(
    (id) => services.data.projects.find((p) => p.id === id)?.path,
  );
  if (roots.some((root) => typeof root !== "string")) return false;
  const [left, right] = roots.map((root) =>
    process.platform === "win32"
      ? path.resolve(root).toLowerCase()
      : path.resolve(root),
  );
  const contains = (parent, child) => {
    const relative = path.relative(parent, child);
    return (
      !relative ||
      (relative !== ".." &&
        !relative.startsWith(".." + path.sep) &&
        !path.isAbsolute(relative))
    );
  };
  return contains(left, right) || contains(right, left);
}
module.exports = { overlaps };
