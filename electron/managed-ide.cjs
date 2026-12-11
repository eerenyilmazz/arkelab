const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const net = require("node:net");
const run = promisify(execFile);
const RELEASE = Object.freeze({
  version: "1.109.5",
  size: 76686959,
  sha256: "b433bf4f0227321a7014d8460d10a8f958adc0f45aa79bd889e84e65e8f88363",
  url: "https://github.com/gitpod-io/openvscode-server/releases/download/openvscode-server-v1.109.5/openvscode-server-v1.109.5-linux-x64.tar.gz",
});
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function verifiedArchive(file) {
  try {
    if (fs.statSync(file).size !== RELEASE.size) return false;
    const hash = createHash("sha256");
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest("hex") === RELEASE.sha256;
  } catch {
    return false;
  }
}
async function download(file, progress, signal) {
  if (await verifiedArchive(file)) return;
  const temporary = file + "." + randomUUID() + ".part";
  try {
    const response = await fetch(RELEASE.url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
    });
    if (!response.ok || !response.body)
      throw Error(
        "Could not download the editor. Check your internet connection and try again.",
      );
    let bytes = 0;
    const handle = await fs.promises.open(temporary, "wx");
    try {
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > RELEASE.size)
          throw Error("The editor download size differs from what was expected.");
        await handle.write(chunk);
        progress(Math.round((bytes / RELEASE.size) * 100));
      }
    } finally {
      await handle.close();
    }
    if (!(await verifiedArchive(temporary)))
      throw Error("Could not verify the editor file. Try again.");
    await fs.promises.rename(temporary, file);
  } finally {
    await fs.promises.unlink(temporary).catch(() => {});
  }
}
class ManagedIde {
  constructor(root) {
    this.root = path.join(root, "managed-ide");
    this.state = { phase: "idle", message: "" };
    this.current = null;
    this.abort = null;
  }
  status() {
    return { ...this.state };
  }
  set(phase, message) {
    this.state = { phase, message };
  }
  async wsl(distro, args, timeout = 30000) {
    return (
      await run("wsl.exe", ["-d", distro, "--exec", ...args], {
        windowsHide: true,
        timeout,
        maxBuffer: 1024 * 1024,
        signal: this.abort?.signal,
      })
    ).stdout.trim();
  }
  async prepare() {
    if (process.platform !== "win32")
      throw Error(
        "The automatic editor works with Windows and WSL in this version. You can use the external IDE option.",
      );
    let names;
    try {
      names = (
        await run("wsl.exe", ["--list", "--quiet"], {
          windowsHide: true,
          timeout: 20000,
          encoding: "utf16le",
          signal: this.abort.signal,
        })
      ).stdout
        .replace(/\0/g, "")
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter((x) => x && !/^docker-desktop/i.test(x));
    } catch {
      throw Error(
        "Windows Linux environment not found. WSL and Ubuntu must be installed; you can open your existing IDE externally.",
      );
    }
    let distro;
    for (const name of names) {
      try {
        if ((await this.wsl(name, ["uname", "-m"])) === "x86_64") {
          distro = name;
          break;
        }
      } catch {}
    }
    if (!distro)
      throw Error(
        "No compatible WSL environment found. x64 Ubuntu/WSL on Windows is required.",
      );
    fs.mkdirSync(this.root, { recursive: true });
    const archive = path.join(
      this.root,
      `openvscode-${RELEASE.version}.tar.gz`,
    );
    this.set("downloading", "Preparing the editor…");
    await download(
      archive,
      (percent) => this.set("downloading", `Downloading editor · %${percent}`),
      this.abort.signal,
    );
    this.abort.signal.throwIfAborted();
    this.set("installing", "Installing the editor…");
    const home = await this.wsl(distro, ["printenv", "HOME"]);
    if (!home.startsWith("/") || /[\r\n\0]/.test(home))
      throw Error("Could not verify the Linux user folder.");
    const id = createHash("sha256")
      .update(path.resolve(this.root))
      .digest("hex")
      .slice(0, 20);
    const base = home + `/.local/share/arkelab-ide/${id}`,
      runtime = base + `/runtime-${RELEASE.version}`;
    const linuxArchive = await this.wsl(distro, [
      "wslpath",
      "-a",
      "-u",
      archive,
    ]);
    await this.wsl(
      distro,
      [
        "bash",
        "--noprofile",
        "--norc",
        "-c",
        'set -eu; runtime="$1"; archive="$2"; digest="$3"; if [ ! -f "$runtime/.arkelab-ready" ] || [ "$(cat "$runtime/.arkelab-ready")" != "$digest" ]; then mkdir -p "$runtime"; tar -xzf "$archive" --strip-components=1 -C "$runtime"; test -x "$runtime/node"; printf "%s" "$digest" > "$runtime/.arkelab-ready"; fi',
        "arkelab-install",
        runtime,
        linuxArchive,
        RELEASE.sha256,
      ],
      120000,
    );
    return { distro, base, runtime };
  }
  async start(owner, projectId) {
    const project = owner.project(projectId),
      root = fs.realpathSync(project.path);
    if (this.pending) throw Error("The editor is already being prepared.");
    if (
      this.current?.owner === owner &&
      this.current.projectId === projectId &&
      this.current.root === root &&
      this.state.phase === "ready"
    )
      return this.current;
    await this.stop();
    this.abort = new AbortController();
    this.pending = true;
    try {
      const { distro, base, runtime } = await this.prepare();
      const folder = await this.wsl(distro, ["wslpath", "-a", "-u", root]);
      const projectKey = createHash("sha256")
        .update(owner.file || "")
        .update(projectId)
        .digest("hex")
        .slice(0, 24);
      const lease = path.join(this.root, "lease-" + randomUUID());
      fs.writeFileSync(lease, "");
      const hostFile = path.join(this.root, "host.cjs");
      fs.copyFileSync(path.join(__dirname, "managed-ide-host.cjs"), hostFile);
      const linuxHost = await this.wsl(distro, [
        "wslpath",
        "-a",
        "-u",
        hostFile,
      ]);
      const linuxLease = await this.wsl(distro, ["wslpath", "-a", "-u", lease]);
      const port = await new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          const p = server.address().port;
          server.close(() => resolve(p));
        });
      });
      const token = randomBytes(32).toString("hex");
      this.set("starting", "Opening the editor…");
      const child = spawn(
        "wsl.exe",
        [
          "-d",
          distro,
          "--exec",
          runtime + "/node",
          linuxHost,
          runtime,
          base + "/projects/" + projectKey,
          linuxLease,
          folder,
          String(port),
        ],
        { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
      );
      const heartbeat = setInterval(() => {
        try {
          const now = new Date();
          fs.utimesSync(lease, now, now);
        } catch {}
      }, 4000);
      heartbeat.unref();
      const current = {
        owner,
        projectId,
        root,
        child,
        heartbeat,
        lease,
        token,
        url: `http://127.0.0.1:${port}/?folder=${encodeURIComponent(folder)}`,
      };
      this.current = current;
      child.stdin.on("error", () => {});
      child.stderr.on("data", () => {});
      child.once("exit", () => {
        clearInterval(heartbeat);
        fs.rmSync(lease, { force: true });
        if (this.current === current) {
          this.current = null;
          this.set("failed", "The editor closed. You can reopen it.");
        }
      });
      await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("Could not start the editor. Try again.")),
          45000,
        );
        const finish = (error) => {
          clearTimeout(timer);
          child.stdout.removeListener("data", data);
          child.removeListener("error", failed);
          child.removeListener("exit", failed);
          error ? reject(error) : resolve();
        };
        let output = "";
        const data = (chunk) => {
          output = (output + chunk).slice(-100);
          if (output.includes("ARKE_IDE_READY")) finish();
        };
        const failed = () =>
          finish(
            Error(
              "Could not start the editor. Check the WSL environment and try again.",
            ),
          );
        child.stdout.on("data", data);
        child.once("error", failed);
        child.once("exit", failed);
        child.stdin.write(JSON.stringify({ token }) + "\n");
      });
      const authUrl = new URL(current.url);
      authUrl.searchParams.set("tkn", token);
      let ready = false;
      for (let i = 0; i < 40; i++) {
        this.abort.signal.throwIfAborted();
        try {
          const response = await fetch(authUrl, {
            redirect: "manual",
            signal: AbortSignal.timeout(1500),
          });
          await response.body?.cancel();
          if (
            response.ok ||
            (response.status === 302 &&
              response.headers.get("set-cookie")?.includes(token))
          ) {
            ready = true;
            break;
          }
        } catch {}
        await delay(250);
      }
      if (!ready)
        throw Error(
          "Could not reach the editor. Check the WSL connection and try again.",
        );
      this.set("ready", "Editor ready");
      return current;
    } catch (error) {
      await this.stop();
      this.set(
        "failed",
        error.name === "AbortError"
          ? "Editor preparation cancelled."
          : error.message,
      );
      throw Error(this.state.message);
    } finally {
      this.pending = false;
    }
  }
  async stop() {
    this.abort?.abort();
    const c = this.current;
    this.current = null;
    if (c) {
      clearInterval(c.heartbeat);
      fs.rmSync(c.lease, { force: true });
      c.child.stdin.end();
      await Promise.race([
        new Promise((resolve) => {
          if (c.child.exitCode !== null) resolve();
          else c.child.once("exit", resolve);
        }),
        delay(5000),
      ]);
    }
    this.set("idle", "");
  }
}
module.exports = { ManagedIde, RELEASE, verifiedArchive, download };
