// Run from the repository root, once per icon:
//   node_modules/.bin/electron apps/mobile/scripts/generate-icons.cjs icon.png
//   node_modules/.bin/electron apps/mobile/scripts/generate-icons.cjs adaptive-icon.png
// Renders the phone icons from the desktop's assets/app-icon.svg so both apps share one mark.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..", "..");
const svg = fs.readFileSync(path.join(root, "assets", "app-icon.svg"), "utf8");
// Android adaptive icons crop to a circle or squircle, so the foreground mark sits inside the inner 60%.
const foreground = svg.replace(/<rect[^>]*\/>/, "").replace("translate(56 56) scale(10)", "translate(126 126) scale(6.5)");
const outputs = [
  ["icon.png", svg],
  ["adaptive-icon.png", foreground],
];

// Each icon is a 1024px SVG loaded from a temporary file, the same way the desktop icon is rendered.
async function render(source, file) {
  const temp = path.join(app.getPath("temp"), "arkelab-" + file.replace(/\.png$/, ".svg"));
  fs.writeFileSync(temp, source.replace('width="512" height="512"', 'width="1024" height="1024"'));
  const win = new BrowserWindow({ width: 1024, height: 1024, useContentSize: true, show: false, transparent: true, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const painted = new Promise((resolve) => win.webContents.once("paint", (_event, _dirty, image) => resolve(image)));
  await win.loadFile(temp);
  const image = (await painted).resize({ width: 1024, height: 1024, quality: "best" });
  fs.writeFileSync(path.join(__dirname, "..", "assets", file), image.toPNG());
  win.destroy();
  fs.rmSync(temp, { force: true });
}

app.whenReady().then(async () => {
  const wanted = process.argv.find((value) => outputs.some(([file]) => file === value));
  if (!wanted) throw Error("Name the icon: " + outputs.map(([file]) => file).join(" | "));
  await render(outputs.find(([file]) => file === wanted)[1], wanted);
  app.quit();
}).catch((error) => { console.error(error); app.exit(1); });
