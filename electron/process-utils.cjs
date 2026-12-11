const { spawn } = require("node:child_process");
function killTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return Promise.resolve();
  if (process.platform === "win32")
    return new Promise((resolve) => {
      const child = spawn("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      child.once("close", resolve);
      child.once("error", resolve);
    });
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {}
  }
  return Promise.resolve();
}
module.exports = { killTree };
