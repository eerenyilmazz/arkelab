const { spawn } = require("node:child_process");
const { EventEmitter } = require("node:events");
const { killTree } = require("./process-utils.cjs");
class CodexRpc extends EventEmitter {
  constructor(cwd, spawnProcess = spawn) {
    super();
    this.serial = 0;
    this.pending = new Map();
    this.closed = false;
    const windows = process.platform === "win32";
    this.child = spawnProcess(
      windows ? "cmd.exe" : "codex",
      windows
        ? ["/d", "/s", "/c", "codex app-server --listen stdio://"]
        : ["app-server", "--listen", "stdio://"],
      {
        cwd,
        windowsHide: true,
        detached: !windows,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let buffer = "";
    this.child.stdout.setEncoding("utf8");
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk) =>
      this.emit("diagnostic", chunk.slice(-4000)),
    );
    this.child.stdout.on("data", (chunk) => {
      buffer += chunk;
      if (Buffer.byteLength(buffer) > 4 * 1024 * 1024) {
        this.fail(Error("The app-server exceeded the message limit"));
        this.close();
        return;
      }
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (!line.trim()) continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          this.fail(Error("The app-server protocol is not JSON"));
          this.close();
          return;
        }
        if (message.method) this.emit("message", message);
        else if (message.id !== undefined) {
          const pending = this.pending.get(message.id);
          if (!pending) continue;
          clearTimeout(pending.timer);
          this.pending.delete(message.id);
          if (message.error) {
            const e = Error(
              String(message.error.message || "App-server error"),
            );
            e.code = message.error.code;
            pending.reject(e);
          } else pending.resolve(message.result);
        }
      }
    });
    this.child.stdin.on("error", (e) => this.fail(e));
    this.child.once("error", (e) => this.fail(e));
    this.child.once("close", (code) => {
      this.fail(Error(`App-server connection closed (${code})`));
      this.emit("closed", code);
    });
  }
  write(message) {
    if (this.closed || !this.child.stdin.writable)
      throw Error("App-server connection is closed");
    const line = JSON.stringify(message) + "\n";
    if (
      Buffer.byteLength(line) > 256 * 1024 ||
      this.child.stdin.writableLength > 1024 * 1024
    )
      throw Error("App-server input limit reached");
    this.child.stdin.write(line);
  }
  call(method, params = {}, timeout = 20000) {
    return new Promise((resolve, reject) => {
      if (this.pending.size >= 30)
        return reject(Error("Too many pending app-server requests"));
      const id = ++this.serial,
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(
            Error(
              method +
                " reply did not arrive in time; the side effect was not retried automatically",
            ),
          );
        }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.write({ id, method, params });
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      }
    });
  }
  async initialize() {
    const result = await this.call("initialize", {
      clientInfo: { name: "arkelab", title: "ArkeLab", version: "0.3.0" },
      capabilities: { experimentalApi: false },
    });
    this.write({ method: "initialized", params: {} });
    return result;
  }
  fail(error) {
    this.closed = true;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    this.pending.clear();
    this.emit("fault", error);
  }
  async close() {
    this.fail(Error("App-server connection terminated"));
    if (this.child.exitCode === null && this.child.signalCode === null)
      await killTree(this.child.pid);
  }
}
module.exports = { CodexRpc };
