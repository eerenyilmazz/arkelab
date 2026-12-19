// @ts-check
// Runs read-only Git commands in a project folder.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

/** @param {(id: string) => { path: string }} project */
function projectGit(project) {
  /** @param {string} id @param {string[]} args @returns {Promise<string>} */
  return async (id, args) => (await run("git", ["-c", "core.quotepath=false", ...args], { cwd: project(id).path, windowsHide: true, timeout: 60000, maxBuffer: 2e6 })).stdout;
}

/** Git output for a folder, with the board's larger buffer for log scans. @param {string} cwd @param {string[]} args @returns {Promise<string>} */
async function gitIn(cwd, args) {
  return (await run("git", ["-c", "core.quotepath=false", ...args], { cwd, windowsHide: true, timeout: 30000, maxBuffer: 4e6 })).stdout;
}

module.exports = { projectGit, gitIn };
