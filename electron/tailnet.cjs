const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// The arkelab-net binary built from native/tailnet for this platform: inside the app's resources when
// packaged, under build/tailnet in a source checkout (npm run tailnet:build).
function tailnetBinary({ packaged, resourcesPath, appPath, platform = process.platform, arch = process.arch }) {
  const file = platform === "win32" ? "arkelab-net.exe" : "arkelab-net";
  if (packaged) return path.join(resourcesPath, "arke-tools", "tailnet", file);
  return path.join(appPath, "build", "tailnet", `${platform === "darwin" ? "mac" : platform === "win32" ? "win" : platform}-${arch}`, file);
}

// The node's name on the tailnet: this computer's name, so the phone shows which computer it reaches.
function tailnetHostname(name = os.hostname()) {
  const clean = String(name).toLowerCase().replace(/\.local$/, "").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return "arkelab-" + (clean || "desktop");
}

// ArkeLab's own Tailscale node (no Tailscale app needed). It forwards the tailnet's port 80 to the
// mobile endpoint on loopback; the endpoint handed to phones is http://<MagicDNS name>/v1.
class Tailnet {
  constructor({ binary, dir, hostname = tailnetHostname(), spawnImpl = spawn }) {
    this.binary = binary;
    this.dir = dir;
    this.hostname = hostname;
    this.spawn = spawnImpl;
    this.child = null;
    this.target = null;
    this.state = { state: "Stopped" };
    this.waiters = new Set();
  }
  available() {
    return !!this.binary && fs.existsSync(this.binary);
  }
  // Known vulnerabilities (Go advisory ids) that kept the node out of this build; see scripts/build-tailnet.mjs.
  blocked() {
    try { return fs.readFileSync(path.join(path.dirname(this.binary), "blocked.txt"), "utf8").trim() || "?"; } catch { return null; }
  }
  status() {
    const { state, authURL = null, dnsName = null, error = null } = this.state;
    return { available: this.available(), blocked: this.available() ? null : this.blocked(), state, authURL, dnsName, error };
  }
  endpoint() {
    return this.state.state === "Running" && this.state.dnsName ? `http://${this.state.dnsName}/v1` : null;
  }
  start(target) {
    if (this.child && this.target === target) return this.status();
    this.stop();
    if (!this.available()) throw Error("The ArkeLab network component is not in this installation");
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const child = this.spawn(this.binary, ["-dir", this.dir, "-hostname", this.hostname, "-target", target], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    this.child = child;
    this.target = target;
    this.update({ state: "Starting" });
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (part) => {
      buffer += part;
      let line;
      while ((line = buffer.indexOf("\n")) >= 0) {
        const text = buffer.slice(0, line);
        buffer = buffer.slice(line + 1);
        try {
          const value = JSON.parse(text);
          if (typeof value?.state === "string") this.update(value);
        } catch {}
      }
    });
    child.on("error", (error) => { if (this.child === child) { this.child = null; this.update({ state: "Error", error: error.message }); } });
    child.on("exit", () => { if (this.child === child) { this.child = null; this.update({ state: this.state.state === "Error" ? "Error" : "Stopped", error: this.state.error }); } });
    return this.status();
  }
  update(value) {
    this.state = value;
    this.onChange?.();
    for (const waiter of this.waiters) waiter();
  }
  // Resolves once the node is signed in or needs a login (with its link), or after the timeout.
  settle(timeout = 20000) {
    const done = () => ["Running", "Error", "Stopped"].includes(this.state.state) || (this.state.state === "NeedsLogin" && !!this.state.authURL);
    if (done()) return Promise.resolve(this.status());
    return new Promise((resolve) => {
      const finish = () => { clearTimeout(timer); this.waiters.delete(check); resolve(this.status()); };
      const check = () => done() && finish();
      const timer = setTimeout(finish, timeout);
      this.waiters.add(check);
    });
  }
  logout() {
    this.child?.stdin.write("logout\n");
  }
  // Signs in a separate node for a phone in dir. onLink gets the login link (opened on this computer);
  // resolves with the node's compressed state, which the phone starts from without any login of its own.
  enroll({ dir, hostname, onLink = () => {}, timeout = 5 * 60000 }) {
    if (!this.available()) return Promise.reject(Error("The ArkeLab network component is not in this installation"));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const child = this.spawn(this.binary, ["-dir", dir, "-hostname", hostname, "-enroll"], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    const promise = new Promise((resolve, reject) => {
      let buffer = "", link = null;
      const timer = setTimeout(() => { child.stdin.end(); reject(Error("Tailscale approval did not arrive within 5 minutes")); }, timeout);
      const done = (fn, value) => { clearTimeout(timer); fn(value); };
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (part) => {
        buffer += part;
        let line;
        while ((line = buffer.indexOf("\n")) >= 0) {
          let value;
          try { value = JSON.parse(buffer.slice(0, line)); } catch {}
          buffer = buffer.slice(line + 1);
          if (value?.state === "Enrolled" && value.identity) done(resolve, value.identity);
          else if (value?.state === "Error") done(reject, Error(value.error || "Could not create the network record for the phone"));
          else if (value?.authURL && value.authURL !== link) { link = value.authURL; onLink(link); }
        }
      });
      child.on("error", (error) => done(reject, error));
      child.on("exit", () => done(reject, Error("The network record for the phone was left half-done")));
    });
    promise.cancel = () => { try { child.stdin.end(); } catch {} };
    return promise;
  }
  // Removes a phone node that was never used (its code expired) from the tailnet, then its state.
  forget(dir) {
    if (!this.available() || !fs.existsSync(path.join(dir, "tailscaled.state"))) return fs.rmSync(dir, { recursive: true, force: true });
    const child = this.spawn(this.binary, ["-dir", dir, "-logout"], { stdio: "ignore", windowsHide: true });
    const clean = () => fs.rmSync(dir, { recursive: true, force: true });
    child.on("exit", clean);
    child.on("error", clean);
  }
  stop() {
    const child = this.child;
    this.child = null;
    this.target = null;
    if (child) {
      // Closing stdin lets the node leave cleanly; it is killed if it does not.
      child.stdin.end();
      setTimeout(() => { try { child.kill(); } catch {} }, 3000).unref();
    }
    this.update({ state: "Stopped" });
    return this.status();
  }
}

module.exports = { Tailnet, tailnetBinary, tailnetHostname };
