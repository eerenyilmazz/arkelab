// Run with: node_modules/.bin/electron scripts/generate-icon.cjs
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.whenReady().then(async () => {
  const root = path.resolve(__dirname, '..', 'assets');
  const win = new BrowserWindow({ width: 512, height: 512, useContentSize: true, show: false, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const painted = new Promise(resolve => win.webContents.once('paint', (_event, _dirty, image) => resolve(image)));
  await win.loadFile(path.join(root, 'app-icon.svg'));
  const captured = (await painted).resize({ width: 512, height: 512 });
  fs.writeFileSync(path.join(root, 'app-icon.png'), captured.toPNG());
  const sizes = [256, 128, 64, 48, 32, 16];
  const parts = sizes.map(size => nativeImage.createFromBuffer(captured.toPNG()).resize({ width: size, height: size, quality: 'best' }).toPNG());
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  parts.forEach((part, i) => { const at = 6 + 16 * i; header[at] = sizes[i] === 256 ? 0 : sizes[i]; header[at + 1] = header[at]; header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6); header.writeUInt32LE(part.length, at + 8); header.writeUInt32LE(offset, at + 12); offset += part.length; });
  fs.writeFileSync(path.join(root, 'app-icon.ico'), Buffer.concat([header, ...parts]));
  win.destroy(); app.quit();
}).catch(error => { console.error(error); app.exit(1); });
