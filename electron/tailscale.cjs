// The Tailscale app already installed on this computer. When it is signed in, ArkeLab publishes the mobile
// endpoint through it with Tailscale Funnel: phones reach it over plain HTTPS and need no Tailscale at all.
const { execFile, execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const { promisify } = require("node:util");
const net = require("node:net");
const path = require("node:path");

const execute = promisify(execFile);

function isTailscaleIp(value) {
  if (typeof value !== "string" || !net.isIP(value)) return false;
  if (net.isIP(value) === 4) {
    const [first, second] = value.split(".").map(Number);
    return first === 100 && second >= 64 && second <= 127;
  }
  return value.toLowerCase().startsWith("fd7a:115c:a1e0:");
}

function cliCandidates(platform = process.platform, env = process.env) {
  // Apps opened from Finder get a short PATH, so the usual install locations are tried directly too.
  if (platform === "darwin") return ["tailscale", "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"];
  if (platform !== "win32") return ["tailscale"];
  const programFiles = env.ProgramFiles || "C:\\Program Files";
  const programFilesX86 = env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  return [
    "tailscale",
    path.win32.join(programFiles, "Tailscale", "tailscale.exe"),
    path.win32.join(programFilesX86, "Tailscale", "tailscale.exe"),
  ];
}

async function status(run = execute, options = {}) {
  let installed = false;
  for (const cli of cliCandidates(options.platform, options.env)) try {
    const { stdout } = await run(cli, ["status", "--json"], {
      timeout: 8000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    const value = JSON.parse(stdout);
    const address = (value.TailscaleIPs || []).find(isTailscaleIp) || null;
    const connected = value.BackendState === "Running" && !!address;
    // The MagicDNS name lets phones reach this computer by name; iOS refuses plain HTTP to bare IPs.
    const dnsName = String(value.Self?.DNSName || "").replace(/\.$/, "").toLowerCase();
    return {
      installed: true,
      cli,
      connected,
      address,
      dnsName: /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(dnsName) && value.CurrentTailnet?.MagicDNSEnabled !== false ? dnsName : null,
      state: typeof value.BackendState === "string" ? value.BackendState : "Unknown",
    };
  } catch (error) {
    // A CLI that exists but fails may be a stale copy; the next install location still gets a chance.
    if (error?.code !== "ENOENT") installed = true;
  }
  return installed ? { installed: true, connected: false, address: null, state: "Disconnected" } : { installed: false, connected: false, address: null, state: "NotInstalled" };
}

// The mobile endpoint on the internet at https://<this computer>.ts.net:8443, for as long as this runs: a
// foreground `tailscale funnel`, so nothing stays published once ArkeLab stops it or quits. Until Funnel is
// allowed on the tailnet the CLI prints a one-time link and waits; it starts serving by itself once allowed.
const FUNNEL_PORT = 8443;
class Funnel {
  // pidFile: where the running funnel's process group is noted, so one left by a crashed ArkeLab is ended.
  constructor({ spawnImpl = spawn, pidFile = null } = {}) {
    this.spawn = spawnImpl;
    this.pidFile = pidFile;
    this.child = null;
    this.state = { state: "Stopped" };
    this.onChange = () => {};
  }
  update(value) {
    this.state = value;
    this.onChange();
  }
  // A funnel left running by an ArkeLab that did not quit cleanly; checked by its command line before it is ended.
  endLeftover() {
    if (!this.pidFile || process.platform === "win32") return;
    try {
      const pid = Number(fs.readFileSync(this.pidFile, "utf8"));
      const command = execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" });
      if (pid > 1 && command.includes("funnel --https=" + FUNNEL_PORT)) process.kill(-pid, "SIGINT");
    } catch {}
    try { fs.rmSync(this.pidFile, { force: true }); } catch {}
  }
  start(cli, target) {
    this.stop();
    this.endLeftover();
    // Its own process group: the macOS app's CLI hands the work to a second process, which must stop with it.
    const unix = process.platform !== "win32";
    const child = this.spawn(cli, ["funnel", "--https=" + FUNNEL_PORT, "http://127.0.0.1:" + target], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: unix });
    this.child = child;
    if (this.pidFile && child.pid) try { fs.writeFileSync(this.pidFile, String(child.pid)); } catch {}
    this.update({ state: "Starting" });
    let text = "";
    const read = (part) => {
      if (this.child !== child) return;
      text = (text + part).slice(-8000);
      const link = text.match(/https:\/\/login\.tailscale\.com\/\S+/);
      const url = text.match(/https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net(:\d+)?\/?/i);
      if (url) this.update({ state: "Running", url: url[0].replace(/\/$/, "") });
      else if (link && this.state.authURL !== link[0]) this.update({ state: "NeedsFunnel", authURL: link[0] });
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("error", (error) => { if (this.child === child) { this.child = null; this.update({ state: "Error", error: error.message }); } });
    child.on("exit", () => { if (this.child === child) { this.child = null; this.update({ state: "Error", error: text.trim().split("\n").at(-1) || "Tailscale Funnel stopped" }); } });
  }
  endpoint() {
    return this.state.state === "Running" ? this.state.url + "/v1" : null;
  }
  stop() {
    const child = this.child;
    this.child = null;
    if (child) {
      // The CLI ends a foreground funnel on Ctrl+C and ignores SIGTERM; the whole group gets it, and is killed
      // if it lingers.
      const signal = (name) => { try { if (process.platform === "win32" || !child.pid) child.kill(); else process.kill(-child.pid, name); } catch {} };
      signal("SIGINT");
      const timer = setTimeout(() => signal("SIGKILL"), 3000);
      timer.unref?.();
      if (this.pidFile) try { fs.rmSync(this.pidFile, { force: true }); } catch {}
    }
    this.update({ state: "Stopped" });
  }
}

module.exports = { status, isTailscaleIp, cliCandidates, Funnel, FUNNEL_PORT };
