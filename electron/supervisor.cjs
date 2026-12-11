// Independent local PTY owner. No model calls, provider parsing, or automatic resume.
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, createHash } = require("node:crypto");
const { spawn } = require("node:child_process");
const protocol = 1;
function configuration(root) {
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, "supervisor-auth.json");
  if (!fs.existsSync(file))
    fs.writeFileSync(
      file,
      JSON.stringify({ token: randomBytes(32).toString("hex") }),
      { flag: "wx", mode: 0o600 },
    );
  const { token } = JSON.parse(fs.readFileSync(file, "utf8"));
  const key = createHash("sha256").update(root).digest("hex").slice(0, 20);
  return {
    token,
    endpoint:
      process.platform === "win32"
        ? "\\\\.\\pipe\\arkelab-" + key
        : path.join(require("node:os").tmpdir(), "arkelab-" + key + ".sock"),
  };
}
async function serve(root) {
  const pty = require("node-pty"),
    config = configuration(root),
    sessions = new Map(),
    clients = new Set();
  const pauseAll = () => {
    for (const record of sessions.values())
      if (record.running && !record.paused) {
        record.proc.pause();
        record.paused = true;
      }
  };
  const resumeAll = () => {
    if ([...clients].every((c) => c.writableLength < 128 * 1024))
      for (const record of sessions.values())
        if (record.paused) {
          record.paused = false;
          record.proc.resume();
        }
  };
  const send = (client, msg) => {
    if (client.destroyed) return;
    const line = JSON.stringify(msg) + "\n";
    if (
      client.writableLength + line.length >
      (msg.event ? 1024 * 1024 : 8 * 1024 * 1024)
    ) {
      client.destroy();
      return;
    }
    if (!client.write(line) && msg.event) pauseAll();
  };
  const emit = (event) => {
    for (const c of clients) send(c, { event });
  };
  const stopIfIdle = () => {
    if (!clients.size && !sessions.size) server.close(() => process.exit(0));
  };
  const server = net.createServer((client) => {
    client.setEncoding("utf8");
    client.on("drain", resumeAll);
    let pending = "",
      authenticated = false;
    client.on("data", (chunk) => {
      pending += chunk.toString();
      if (pending.length > 1024 * 1024) {
        client.destroy();
        return;
      }
      let index;
      while ((index = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, index);
        pending = pending.slice(index + 1);
        let request;
        try {
          request = JSON.parse(line);
          if (request.token !== config.token) throw Error("Unauthorized");
          authenticated = true;
          clients.add(client);
          let result;
          switch (request.action) {
            case "ping":
              result = { protocol, pid: process.pid };
              break;
            case "list":
              for (const record of sessions.values()) record.flush?.();
              result = [...sessions.values()]
                .filter((s) => s.running)
                .map((s) => ({
                  session: s.session,
                  buffer: s.buffer,
                  seq: s.seq,
                }));
              break;
            case "start": {
              const { id, file, args, options, session, history } = request.args;
              if (
                sessions.has(id) ||
                [...sessions.values()].filter((s) => s.running).length >= require('./terminal-limits.cjs').MAX_TERMINALS
              )
                throw Error("Terminal limit or duplicate ID");
              if (
                session.taskId &&
                session.provider !== "shell" &&
                [...sessions.values()].some(
                  (s) =>
                    s.running &&
                    s.session.profileId === session.profileId &&
                    s.session.taskId === session.taskId &&
                    s.session.provider !== "shell",
                )
              )
                throw Error("The task already has a live agent session");
              const proc = pty.spawn(file, args, options);
              session.pid = proc.pid;
              const record = {
                proc,
                session,
                // A terminal reopened after a restart starts with its earlier output, so reattaching keeps it too.
                buffer: typeof history === "string" ? history.slice(-200000) : "",
                seq: 0,
                running: true,
                pending: "",
                timer: null,
              };
              sessions.set(id, record);
              const flush = () => {
                record.timer = null;
                if (!record.pending) return;
                const data = record.pending;
                record.pending = "";
                record.seq++;
                emit({ id, data, seq: record.seq });
              };
              record.flush = flush;
              proc.onData((data) => {
                record.buffer = (record.buffer + data).slice(-200000);
                record.pending += data;
                if (record.pending.length > 32768) {
                  if (record.timer) clearTimeout(record.timer);
                  flush();
                } else if (!record.timer) {
                  // ConPTY can split a Codex redraw between showing the cursor and
                  // restoring its composer position. Coalesce nearby writes for xterm.
                  const frameDelay = process.platform === "win32" && session.provider === "codex" ? 50 : 16;
                  record.timer = setTimeout(flush, frameDelay);
                }
              });
              proc.onExit(({ exitCode }) => {
                if (record.timer) clearTimeout(record.timer);
                flush();
                record.running = false;
                record.session.status = "exited";
                record.session.exitCode = exitCode;
                emit({ id, exitCode, seq: record.seq });
                sessions.delete(id);
                stopIfIdle();
              });
              result = session;
              break;
            }
            case "write": {
              const s = sessions.get(request.args.id);
              if (!s?.running) throw Error("Live terminal not found");
              if (
                typeof request.args.data !== "string" ||
                request.args.data.length > 65536
              )
                throw Error("Invalid terminal input");
              s.proc.write(request.args.data);
              break;
            }
            case "resize": {
              const { cols, rows, id } = request.args;
              if (
                !Number.isInteger(cols) ||
                !Number.isInteger(rows) ||
                cols < 2 ||
                cols > 500 ||
                rows < 1 ||
                rows > 200
              )
                throw Error("Invalid size");
              const resized=sessions.get(id);resized?.proc.resize(cols, rows);if(resized){resized.session.columns=cols;resized.session.rows=rows;}
              break;
            }
            case "stop": {
              const record = sessions.get(request.args.id);
              if (record?.running) {
                if (process.platform === "win32") {
                  const killer = spawn(
                    "taskkill.exe",
                    ["/PID", String(record.proc.pid), "/T", "/F"],
                    { windowsHide: true, stdio: "ignore" },
                  );
                  killer.on("close", () => {
                    try {
                      record.proc.kill();
                    } catch {}
                  });
                  killer.on("error", () => {
                    try {
                      record.proc.kill();
                    } catch {}
                  });
                } else {
                  // Interactive shells ignore SIGTERM; a hangup is what closing a terminal window sends.
                  const signal = (name) => {
                    try {
                      process.kill(-record.proc.pid, name);
                    } catch {
                      try {
                        record.proc.kill(name);
                      } catch {}
                    }
                  };
                  signal("SIGHUP");
                  signal("SIGTERM");
                  setTimeout(() => {
                    if (record.running) signal("SIGKILL");
                  }, 3000).unref?.();
                }
              }
              break;
            }
            case "shutdown":
              if ([...sessions.values()].some((s) => s.running))
                throw Error("The supervisor cannot close while a live terminal exists");
              result = true;
              setTimeout(() => server.close(() => process.exit(0)), 50);
              break;
            default:
              throw Error("Unsupported supervisor action");
          }
          send(client, { id: request.id, result });
        } catch (e) {
          if (authenticated)
            send(client, { id: request?.id, error: e.message });
          else client.destroy();
        }
      }
    });
    client.on("close", () => {
      clients.delete(client);
      resumeAll();
      stopIfIdle();
    });
    client.on("error", () => clients.delete(client));
  });
  let lastBusy = Date.now();
  setInterval(() => {
    if (clients.size || sessions.size) lastBusy = Date.now();
    else if (Date.now() - lastBusy > 30000) server.close(() => process.exit(0));
  }, 5000).unref();
  server.on("error", () => process.exit(1));
  server.listen(config.endpoint);
}
class Supervisor {
  constructor(root, executable = process.execPath) {
    this.root = root;
    this.executable = executable;
    this.config = configuration(root);
    this.requests = new Map();
    this.listeners = new Map();
    this.backlog = new Map();
    this.counter = 0;
  }
  async connect(replaced = false) {
    const attempt = () =>
      new Promise((resolve, reject) => {
        const socket = net.createConnection(this.config.endpoint);
        socket.once("error", reject);
        socket.once("connect", () => {
          socket.removeListener("error", reject);
          this.socket = socket;
          this.read(socket);
          resolve();
        });
      });
    try {
      await attempt();
    } catch {
      if (
        process.platform !== "win32" &&
        fs.existsSync(this.config.endpoint) &&
        fs.lstatSync(this.config.endpoint).isSocket()
      )
        fs.unlinkSync(this.config.endpoint);
      const child = spawn(this.executable, [__filename, "--serve", this.root], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();
      let connected = false;
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 100));
        try {
          await attempt();
          connected = true;
          break;
        } catch {}
      }
      if (!connected) throw Error("Could not start the local terminal supervisor");
    }
    const ping = await this.call("ping");
    if (ping.protocol !== protocol) {
      if (replaced)
        throw Error(
          "Supervisor version mismatch; close the live sessions and reopen",
        );
      // A supervisor left by an older version after an update: its terminals were snapshotted when that
      // version quit, so they are stopped here and reopened by the restore step instead of blocking startup.
      await this.retire(ping.pid);
      return this.connect(true);
    }
    return this;
  }
  async retire(pid) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const live = await this.call("list");
      for (const entry of live || []) await this.call("stop", { id: entry.session?.id }).catch(() => {});
      for (let i = 0; i < 40; i++) {
        if (!((await this.call("list").catch(() => [])) || []).length) break;
        await wait(250);
      }
      await this.call("shutdown").catch(() => {});
    } catch {}
    this.socket?.destroy();
    for (const pending of this.requests.values()) {
      clearTimeout(pending.timer);
      pending.reject?.(Error("The supervisor was replaced"));
    }
    this.requests.clear();
    await wait(400);
    // Still there (a stuck process): end it so the new supervisor can take the endpoint.
    try {
      if (pid && pid !== process.pid) process.kill(pid, 0) === true && process.kill(pid);
    } catch {}
    await wait(200);
  }
  read(socket) {
    socket.setEncoding("utf8");
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      let i;
      while ((i = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 1);
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          socket.destroy();
          return;
        }
        if (msg.event) {
          const listener = this.listeners.get(msg.event.id);
          if (listener) listener(msg.event);
          else {
            const events = this.backlog.get(msg.event.id) || [];
            events.push(msg.event);
            this.backlog.set(msg.event.id, events.slice(-200));
          }
        } else {
          const p = this.requests.get(msg.id);
          if (p) {
            clearTimeout(p.timer);
            this.requests.delete(msg.id);
            msg.error ? p.reject(Error(msg.error)) : p.resolve(msg.result);
          }
        }
      }
    });
    socket.on("close", () => {
      this.onDisconnect?.();
      for (const p of this.requests.values()) {
        clearTimeout(p.timer);
        p.reject(
          Error("The supervisor connection was lost; reload the window"),
        );
      }
      this.requests.clear();
    });
    socket.on("error", () => {});
  }
  call(action, args) {
    return new Promise((resolve, reject) => {
      if (!this.socket || this.socket.destroyed) {
        reject(Error("The supervisor connection is closed"));
        return;
      }
      const id = ++this.counter;
      const timer = setTimeout(() => {
        this.requests.delete(id);
        reject(Error("Supervisor response timed out"));
      }, 10000);
      this.requests.set(id, { resolve, reject, timer });
      this.socket.write(
        JSON.stringify({ id, action, args, token: this.config.token }) + "\n",
      );
    });
  }
  proxy(id, minSeq = 0) {
    const data = [],
      exit = [],
      exited = [];
    const receive = (event) => {
      if (event.data && event.seq > minSeq)
        for (const fn of data) fn(event.data);
      if (event.exitCode !== undefined) {
        if (exit.length) for (const fn of exit) fn(event);
        else exited.push(event);
      }
    };
    this.listeners.set(id, receive);
    return {
      onData: (fn) => {
        data.push(fn);
        const events = this.backlog.get(id) || [];
        this.backlog.delete(id);
        for (const e of events) receive(e);
      },
      onExit: (fn) => {
        exit.push(fn);
        for (const e of exited) fn(e);
      },
      write: (text) => this.call("write", { id, data: text }),
      resize: (cols, rows) => this.call("resize", { id, cols, rows }),
      kill: () => this.call("stop", { id }),
    };
  }
  async start(id, file, args, options, session, history = "") {
    const result = await this.call("start", {
      id,
      file,
      args,
      options,
      session,
      history,
    });
    const proxy = this.proxy(id);
    proxy.pid = result.pid;
    return proxy;
  }
  close() {
    this.socket?.destroy();
  }
}
if (process.argv[2] === "--serve") serve(process.argv[3]);
module.exports = { Supervisor };
