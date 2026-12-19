// Runs every tests/*smoke.mjs file one after another and prints a pass/fail summary.
// Usage: node scripts/run-smoke.mjs [filter]   (run under a display, e.g. `xvfb-run -a`)
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 180000);
const filter = process.argv[2] || "";
const files = fs
  .readdirSync("tests")
  .filter((f) => /smoke\.mjs$/.test(f) && f.includes(filter))
  .sort();

/** @param {string} file */
function runOne(file) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [path.join("tests", file)], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    const timer = setTimeout(() => {
      output += "\n[timed out after " + TIMEOUT_MS + " ms]";
      child.kill("SIGKILL");
    }, TIMEOUT_MS);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ file, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000), output });
    });
  });
}

const results = [];
for (const file of files) {
  const result = await runOne(file);
  results.push(result);
  console.log((result.ok ? "PASS " : "FAIL ") + file + " (" + result.seconds + "s)");
  if (!result.ok) console.log(result.output.split("\n").slice(-25).map((l) => "    " + l).join("\n"));
}
const failed = results.filter((r) => !r.ok);
console.log("\n" + (results.length - failed.length) + "/" + results.length + " smoke tests passed");
if (failed.length) console.log("Failed: " + failed.map((r) => r.file).join(", "));
process.exitCode = failed.length ? 1 : 0;
