// "ArkeLab Live": when the app runs straight from a source folder (ARKELAB_LIVE=1, not packaged),
// reload the window after each UI build and offer a restart when main-process code changes.
const fs = require("node:fs");
const path = require("node:path");
const LIVE_RESTART_EXIT_CODE = 75;
function debounce(fn, ms) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}
function liveEnabled(app, env = process.env) {
  return !app.isPackaged && env.ARKELAB_LIVE === "1";
}
function watchLive({ win, root, Notification, onRestart, onError = () => {} }) {
  const watchers = [];
  const reload = debounce(() => {
    if (!win.isDestroyed()) win.webContents.reloadIgnoringCache();
  }, 300);
  // vite build --watch writes the hashed bundles first and index.html last.
  watchers.push(fs.watch(path.join(root, "dist"), (_event, file) => {
    if (file === "index.html") reload();
  }));
  let pending = null;
  const offerRestart = debounce(() => {
    if (pending) return;
    pending = new Notification({ title: "ArkeLab Live", body: "The app code changed. Click to restart; terminals stay open." });
    pending.on("click", () => onRestart());
    pending.on("close", () => { pending = null; });
    pending.show();
  }, 500);
  watchers.push(fs.watch(path.join(root, "electron"), { recursive: true }, (_event, file) => {
    if (file && /\.(cjs|js|json)$/.test(String(file))) offerRestart();
  }));
  for (const watcher of watchers) watcher.on("error", onError);
  return () => {
    for (const watcher of watchers) watcher.close();
  };
}
module.exports = { LIVE_RESTART_EXIT_CODE, liveEnabled, watchLive };
