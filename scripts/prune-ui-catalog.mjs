// Removes UI catalog messages that no source file references any more.
import fs from "node:fs";
import path from "node:path";

const catalogFile = "src/locales/en.json";
const catalog = JSON.parse(fs.readFileSync(catalogFile, "utf8"));
const used = new Set();
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "locales", "dist", ".git"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(jsx?|mjs|cjs|tsx?)$/.test(entry.name))
      for (const match of fs.readFileSync(full, "utf8").matchAll(/m_[0-9a-f]{16}/g)) used.add(match[0]);
  }
}
for (const dir of ["src", "electron", "tests", "scripts"]) walk(dir);
const kept = Object.fromEntries(Object.entries(catalog).filter(([id]) => used.has(id)));
fs.writeFileSync(catalogFile, JSON.stringify(kept, null, 2) + "\n");
console.log(`UI catalog: ${Object.keys(catalog).length} → ${Object.keys(kept).length} messages`);
