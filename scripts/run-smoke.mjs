// Runs the tests/*smoke.mjs files and prints a pass/fail/skip summary.
// Usage: xvfb-run -a node scripts/run-smoke.mjs [name-filter,...]
// Env: SMOKE_TIMEOUT_MS (per test), SMOKE_CONCURRENCY (parallel apps), ARKE_PACKAGED_EXE (packaged build).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 180000);
const CONCURRENCY = Math.max(1, Number(process.env.SMOKE_CONCURRENCY || 1));
// These compare or start packaged builds, so they only run when a package is given.
const PACKAGED_ONLY = ["packaged-smoke.mjs", "preview-rollback-smoke.mjs", "terminal-token-offline-smoke.mjs"];
const filters = (process.argv[2] || "").split(",").filter(Boolean);
const files = fs
  .readdirSync("tests")
  .filter((f) => /smoke\.mjs$/.test(f) && (!filters.length || filters.some((x) => f.includes(x))))
  .sort();
fs.mkdirSync(".test-artifacts", { recursive: true });

/** @param {string} file */
function runOne(file) {
  if (PACKAGED_ONLY.includes(file) && !process.env.ARKE_PACKAGED_EXE) return Promise.resolve({ file, status: "SKIP", seconds: 0, output: "needs ARKE_PACKAGED_EXE" });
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
      resolve({ file, status: code === 0 ? "PASS" : "FAIL", seconds: Math.round((Date.now() - started) / 1000), output });
    });
  });
}

const results = [];
const queue = [...files];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const result = await runOne(file);
      results.push(result);
      console.log(result.status + " " + file + " (" + result.seconds + "s)");
      if (result.status === "FAIL") console.log(result.output.split("\n").slice(-30).map((l) => "    " + l).join("\n"));
    }
  }),
);
const failed = results.filter((r) => r.status === "FAIL");
const skipped = results.filter((r) => r.status === "SKIP");
console.log("\n" + results.filter((r) => r.status === "PASS").length + " passed, " + failed.length + " failed, " + skipped.length + " skipped of " + results.length);
if (failed.length) console.log("Failed: " + failed.map((r) => r.file).sort().join(", "));
process.exitCode = failed.length ? 1 : 0;
