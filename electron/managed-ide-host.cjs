// Runs with the downloaded Linux Node runtime. Owns only its server process group.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const [runtime, state, lease, folder, port] = process.argv.slice(2);
let child,
  stopping = false,
  input = "";
function stop() {
  if (stopping) return;
  stopping = true;
  if (child?.pid) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {}
  }
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
process.stdin.on("end", stop);
process.stdin.on("data", (chunk) => {
  input += chunk;
  if (!input.includes("\n") || child) return;
  const { token } = JSON.parse(input.split("\n")[0]);
  if (!/^[a-f0-9]{64}$/.test(token)) process.exit(1);
  fs.mkdirSync(state, { recursive: true, mode: 0o700 });
  const tokenFile = path.join(state, "connection-token");
  fs.writeFileSync(tokenFile, token, { mode: 0o600 });
  child = spawn(
    path.join(runtime, "bin/openvscode-server"),
    [
      "--host",
      "127.0.0.1",
      "--port",
      port,
      "--connection-token-file",
      tokenFile,
      "--disable-telemetry",
      "--user-data-dir",
      path.join(state, "user-data"),
      "--extensions-dir",
      path.join(state, "user-extensions"),
      folder,
    ],
    { detached: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  const inspect = (chunk) => {
    output = (output + chunk).slice(-8000);
    if (/Extension host agent listening|Web UI available/.test(output)) {
      process.stdout.write("ARKE_IDE_READY\n");
      output = "";
    }
  };
  child.stdout.on("data", inspect);
  child.stderr.on("data", inspect);
  child.once("error", () => process.exit(1));
  child.once("exit", stop);
  input = "";
});
setInterval(() => {
  try {
    if (Date.now() - fs.statSync(lease).mtimeMs > 20000) stop();
  } catch {
    stop();
  }
}, 3000);
