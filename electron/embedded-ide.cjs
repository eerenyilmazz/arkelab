const { randomUUID } = require("node:crypto");
function localIdeUrl(value) {
  if (typeof value !== "string" || value.length > 2000)
    throw Error("Local web IDE address required");
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    !url.port ||
    url.username ||
    url.password ||
    url.hash
  )
    throw Error(
      "The IDE only opens from 127.0.0.1 or [::1] with an explicit port",
    );
  if ([...url.searchParams.keys()].some((key) => key !== "folder"))
    throw Error(
      "The address may only have a folder parameter. Use a token or password on the IDE sign-in screen.",
    );
  return url;
}
class EmbeddedIde {
  constructor(win, electron) {
    this.win = win;
    this.electron = electron;
    this.current = null;
  }
  status(owner, projectId) {
    const c = this.current;
    return c && c.owner === owner && c.projectId === projectId
      ? { status: c.status, error: c.error || null }
      : { status: "disconnected" };
  }
  async open(owner, projectId, value, managedToken) {
    if (this.opening) throw Error("The IDE connection is already being prepared.");
    this.opening = true;
    try {
      return await this.load(owner, projectId, value, managedToken);
    } finally {
      this.opening = false;
    }
  }
  async load(owner, projectId, value, managedToken) {
    owner.project(projectId);
    const url = localIdeUrl(value);
    if (managedToken) {
      if (!/^[a-f0-9]{64}$/.test(managedToken)) throw Error('Invalid editor session');
      url.searchParams.set('tkn', managedToken);
    }
    if (!(await this.close()))
      throw Error(
        "Save the changes in the open IDE first or close the connection.",
      );
    const { WebContentsView, session } = this.electron;
    const isolated = session.fromPartition("arkelab-ide-" + randomUUID());
    isolated.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    isolated.setPermissionCheckHandler(() => false);
    isolated.setDevicePermissionHandler(() => false);
    isolated.on("will-download", (event) => event.preventDefault());
    const allowed = (value) => {
      try {
        const other = new URL(value);
        return (
          !other.username &&
          !other.password &&
          other.host === url.host &&
          [url.protocol, url.protocol === "https:" ? "wss:" : "ws:"].includes(
            other.protocol,
          )
        );
      } catch {
        return false;
      }
    };
    isolated.webRequest.onBeforeRequest((details, cb) =>
      cb({
        cancel:
          !allowed(details.url) &&
          !details.url.startsWith("data:") &&
          !details.url.startsWith("blob:"),
      }),
    );
    const view = new WebContentsView({
      webPreferences: {
        session: isolated,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        devTools: false,
      },
    });
    const c = {
      view,
      owner,
      projectId,
      status: "loading",
      attached: false,
      root: owner.project(projectId).path,
    };
    this.current = c;
    view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    view.webContents.on("will-prevent-unload", (event) => {
      const choice = this.electron.dialog.showMessageBoxSync(this.win, {
        type: "question",
        title: "IDE changes",
        message:
          "The IDE blocked leaving. There may be unsaved changes.",
        buttons: ["Back to the IDE", "Close without saving"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      c.unloadAllowed = choice === 1;
      if (c.unloadAllowed) event.preventDefault();
    });
    view.webContents.once("destroyed", () => {
      if (this.current === c) {
        this.hide();
        this.current = null;
      }
      isolated.clearStorageData().catch(() => {});
    });
    const navigate = (event, target) => {
      if (!allowed(target)) event.preventDefault();
    };
    view.webContents.on("will-navigate", navigate);
    view.webContents.on("will-redirect", navigate);
    view.webContents.on("render-process-gone", () => {
      if (this.current === c) {
        c.status = "failed";
        c.error = "The IDE view closed. You can reconnect.";
        this.hide();
      }
    });
    let timer;
    try {
      await Promise.race([
        view.webContents.loadURL(url.href),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            if (!view.webContents.isDestroyed()) view.webContents.stop();
            reject(Error("timeout"));
          }, 12000);
        }),
      ]);
      if (this.current === c) c.status = "ready";
    } catch {
      if (this.current === c) {
        c.status = "failed";
        c.error =
          "Could not load the local IDE. Check that the server and port are open.";
        this.hide();
      }
    } finally {
      clearTimeout(timer);
    }
    return this.status(owner, projectId);
  }
  bounds(owner, projectId, rect) {
    const c = this.current;
    if (
      !c ||
      c.owner !== owner ||
      c.projectId !== projectId ||
      owner.project(projectId).path !== c.root ||
      c.status === "failed"
    )
      return this.hide();
    const keys = ["x", "y", "width", "height"];
    if (!rect || keys.some((key) => !Number.isFinite(rect[key])))
      throw Error("Invalid IDE view area");
    const zoom = this.win.webContents.getZoomFactor(),
      [width, height] = this.win.getContentSize();
    const x = Math.max(0, Math.min(width, Math.round(rect.x * zoom))),
      y = Math.max(0, Math.min(height, Math.round(rect.y * zoom)));
    const right = Math.min(width, Math.round((rect.x + rect.width) * zoom)),
      bottom = Math.min(height, Math.round((rect.y + rect.height) * zoom));
    if (right - x < 100 || bottom - y < 100) return this.hide();
    if (!c.attached) {
      this.win.contentView.addChildView(c.view);
      c.attached = true;
    }
    c.view.setBounds({ x, y, width: right - x, height: bottom - y });
    return { visible: true };
  }
  hide() {
    const c = this.current;
    if (c?.attached) {
      this.win.contentView.removeChildView(c.view);
      c.attached = false;
    }
    return { visible: false };
  }
  async close() {
    const c = this.current;
    if (!c) return true;
    const wc = c.view.webContents;
    if (wc.isDestroyed()) {
      this.hide();
      this.current = null;
      return true;
    }
    if (c.closing) return c.closing;
    c.closing = new Promise((resolve) => {
      const finish = (value) => {
        clearTimeout(timer);
        wc.removeListener("destroyed", done);
        wc.removeListener("will-prevent-unload", blocked);
        resolve(value);
      };
      const done = () => finish(true),
        blocked = () => {
          if (!c.unloadAllowed) finish(false);
        };
      const timer = setTimeout(() => finish(false), 5000);
      wc.once("destroyed", done);
      wc.once("will-prevent-unload", blocked);
      wc.close({ waitForBeforeUnload: true });
    }).finally(() => {
      c.closing = null;
    });
    return c.closing;
  }
}
module.exports = { EmbeddedIde, localIdeUrl };
