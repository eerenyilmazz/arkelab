const { randomUUID } = require("node:crypto");
async function openLocalPreview({
  BrowserWindow,
  session,
  parent,
  icon,
  services,
  projectId,
  serviceId,
}) {
  services.project(projectId);
  const record = services.data.localServices.find(
    (r) => r.id === serviceId && r.projectId === projectId,
  );
  if (
    !record?.port ||
    !services._serviceChildren?.has(record.id) ||
    record.status !== "running"
  )
    throw Error("A live managed service with a declared port is required");
  const origin = `http://127.0.0.1:${record.port}`;
  const allowed = (value) => {
    try {
      const u = new URL(value);
      return (
        ["http:", "ws:"].includes(u.protocol) &&
        u.hostname === "127.0.0.1" &&
        u.port === String(record.port) &&
        !u.username &&
        !u.password
      );
    } catch {
      return false;
    }
  };
  const isolated = session.fromPartition("arkelab-preview-" + randomUUID());
  isolated.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  isolated.setPermissionCheckHandler(() => false);
  isolated.setDevicePermissionHandler(() => false);
  isolated.on("will-download", (event) => event.preventDefault());
  isolated.webRequest.onBeforeRequest((details, callback) =>
    callback({
      cancel:
        !allowed(details.url) &&
        !details.url.startsWith("data:") &&
        !details.url.startsWith("blob:"),
    }),
  );
  const preview = new BrowserWindow({
    parent,
    icon,
    width: 1180,
    height: 820,
    title: "ArkeLab Local Preview · " + record.command,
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
  preview.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  preview.webContents.on("will-navigate", (event, url) => {
    if (!allowed(url)) event.preventDefault();
  });
  preview.webContents.on("will-attach-webview", (event) =>
    event.preventDefault(),
  );
  preview.webContents.on("will-prevent-unload", (event) =>
    event.preventDefault(),
  );
  preview.on("closed", () => isolated.clearStorageData().catch(() => {}));
  try {
    await preview.loadURL(origin);
  } catch (error) {
    preview.destroy();
    throw Error(
      "The local preview did not open; check the service port: " + error.message,
    );
  }
  return {
    id: preview.id,
    origin,
    mode: "same-origin-local-service",
    scripts: true,
    applicationBridge: false,
  };
}
module.exports = { openLocalPreview };
