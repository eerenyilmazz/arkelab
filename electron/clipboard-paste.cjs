const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { fileURLToPath } = require("node:url");
const MAX_PIXELS = 16000000;
const KEEP_MS = 24 * 60 * 60 * 1000;
function pruneOld(folder, now = Date.now()) {
  for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    const file = path.join(folder, name);
    try {
      if (now - fs.statSync(file).mtimeMs > KEEP_MS) fs.rmSync(file, { force: true });
    } catch {}
  }
}
// Files copied in Finder or Explorer carry a path, not text or pixels.
function copiedFilePath(clipboard, platform = process.platform) {
  try {
    if (platform === "darwin") {
      const url = clipboard.read("public.file-url");
      if (url && url.startsWith("file://")) return fileURLToPath(url);
    }
    if (platform === "win32") {
      const raw = clipboard.readBuffer("FileNameW");
      const value = raw?.length ? raw.toString("ucs2").replace(/\0+$/, "") : "";
      if (value) return value;
    }
  } catch {}
  return null;
}
// Pasting pixels into a TTY is impossible; agent CLIs accept an image file path instead.
function clipboardPastePath(clipboard, folder, platform = process.platform) {
  const image = clipboard.readImage();
  if (image && !image.isEmpty()) {
    const size = image.getSize();
    if (size.width * size.height > MAX_PIXELS) throw Error("The image on the clipboard exceeds the 16 megapixel limit");
    fs.mkdirSync(folder, { recursive: true });
    pruneOld(folder);
    const file = path.join(folder, "paste-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID().slice(0, 8) + ".png");
    fs.writeFileSync(file, image.toPNG());
    return { path: file, kind: "image" };
  }
  const copied = copiedFilePath(clipboard, platform);
  if (copied && !/[\r\n\0]/.test(copied) && fs.existsSync(copied)) return { path: copied, kind: "file" };
  return null;
}
module.exports = { clipboardPastePath, copiedFilePath };
