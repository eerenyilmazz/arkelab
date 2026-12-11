function editMenu() {
  return {
    label: "Edit",
    submenu: [
      { role: "undo" },
      { role: "redo" },
      { type: "separator" },
      { role: "cut" },
      { role: "copy" },
      { role: "paste" },
      { role: "pasteAndMatchStyle" },
      { role: "delete" },
      { type: "separator" },
      { role: "selectAll" },
    ],
  };
}
function buildApplicationMenuTemplate(platform) {
  if (platform !== "darwin") return null;
  return [{ role: "appMenu" }, editMenu(), { role: "windowMenu" }];
}
function installApplicationMenu() {
  const { Menu } = require("electron");
  const template = buildApplicationMenuTemplate(process.platform);
  Menu.setApplicationMenu(template ? Menu.buildFromTemplate(template) : null);
}
function zoomCommand(input, platform) {
  if (!input || input.type !== "keyDown" || input.isAutoRepeat || input.alt) return null;
  const command = platform === "darwin" ? input.meta : input.control;
  if (!command) return null;
  if (!input.shift && (input.key === "0" || input.code === "Digit0" || input.code === "Numpad0")) return "reset";
  if (input.key === "-" || input.code === "Minus" || input.code === "NumpadSubtract") return "out";
  if (input.key === "+" || input.key === "=" || input.code === "Equal" || input.code === "NumpadAdd") return "in";
  return null;
}
function bindZoomShortcuts(win) {
  win.webContents.on("before-input-event", (event, input) => {
    const command = zoomCommand(input, process.platform);
    if (!command || win.isDestroyed()) return;
    const zoom = win.webContents;
    if (command === "reset") zoom.setZoomLevel(0);
    else zoom.setZoomLevel(zoom.getZoomLevel() + (command === "in" ? 0.5 : -0.5));
    event.preventDefault();
  });
}
module.exports = { buildApplicationMenuTemplate, installApplicationMenu, zoomCommand, bindZoomShortcuts };
