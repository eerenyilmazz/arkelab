// @ts-check
// Three-way text merge with `git merge-file` in a private temporary folder.
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

/** @param {string} folder @param {string} local @param {string} base @param {string} incoming @returns {Promise<{ merged: string, conflict: boolean }>} */
async function mergeText(folder, local, base, incoming) {
  if (local === base) return { merged: incoming, conflict: false };
  if (incoming === base || local === incoming)
    return { merged: local, conflict: false };
  fs.mkdirSync(folder, { recursive: true });
  const temp = fs.mkdtempSync(path.join(folder, "merge-"));
  const names = ["local", "base", "incoming"].map((n) => path.join(temp, n));
  try {
    [local, base, incoming].forEach((s, i) =>
      fs.writeFileSync(names[i], s, { flag: "wx" }),
    );
    try {
      const { stdout } = await run(
        "git",
        [
          "merge-file",
          "-p",
          "--diff3",
          "-L",
          "Local",
          "-L",
          "Base",
          "-L",
          "New version",
          ...names,
        ],
        { windowsHide: true, timeout: 10000, maxBuffer: 2 * 1024 * 1024 },
      );
      return { merged: stdout, conflict: false };
    } catch (error) {
      const e = /** @type {any} */ (error);
      if (
        typeof e.code === "number" &&
        e.code > 0 &&
        e.code < 128 &&
        typeof e.stdout === "string"
      )
        return { merged: e.stdout, conflict: true };
      throw Error(
        "The three-way merge did not run; check the Git installation",
      );
    }
  } finally {
    for (const file of names) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(temp);
  }
}

module.exports = { mergeText };
