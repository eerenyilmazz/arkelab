const fs = require("node:fs");
const path = require("node:path");

// A packaged application is an installation, not an editable source tree.
function findSourceRoot(start) {
  let directory = path.resolve(start);
  for (;;) {
    try {
      const manifest = JSON.parse(
        fs.readFileSync(path.join(directory, "package.json"), "utf8"),
      );
      if (
        manifest.name === "arkelab" &&
        fs.existsSync(path.join(directory, "src", "main.jsx")) &&
        fs.existsSync(path.join(directory, "electron", "main.cjs"))
      ) {
        return fs.realpathSync(directory);
      }
    } catch {
      /* Not a source root; continue through its ancestors. */
    }
    const parent = path.dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

module.exports = { findSourceRoot };
