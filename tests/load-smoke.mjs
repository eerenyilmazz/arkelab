import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { installStateWait } from "./wait-state.mjs";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const root = path.resolve(".test-artifacts");
const folder = fs.mkdtempSync(path.join(root, "load-"));
const source = path.join(folder, "source");
fs.mkdirSync(source);
for (let i = 0; i < 1500; i++)
  fs.writeFileSync(
    path.join(source, "module-" + i + ".md"),
    `Source ${i}\n${"Local bounded index. ".repeat(40)}`,
  );
const s = new Services(path.join(folder, "private", "state.json")),
  p = s.addProject(source);
const start = performance.now();
const index = s.contextIndex(p.id);
const firstIndexMs = Math.round(performance.now() - start);
const second = performance.now();
const unchanged = s.contextIndex(p.id);
const unchangedIndexMs = Math.round(performance.now() - second);
assert.equal(index.indexedCount, 1500);
assert.equal(unchanged.changedCount, 0);
const env = { ...process.env, ARKELAB_DATA_DIR: path.join(folder, "desktop") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
let stderr = "";
app.process().stderr.on("data", (chunk) => {
  stderr = (stderr + chunk).slice(-12000);
});
const report = { files: 1500, firstIndexMs, unchangedIndexMs };
try {
  const page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(({ dialog }, source) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [source],
    });
  }, source);
  const indexProbes = [];
  let indexFinished = false,
    indexError;
  const indexing = page
    .evaluate(() => window.arke.call("project:add"))
    .then(
      () => {
        indexFinished = true;
      },
      (error) => {
        indexError = error;
        indexFinished = true;
      },
    );
  do {
    const time = performance.now();
    await page.evaluate(() => window.arke.call("state"));
    indexProbes.push(Math.round(performance.now() - time));
    await new Promise((resolve) => setTimeout(resolve, 30));
  } while (!indexFinished);
  await indexing;
  if (indexError) throw indexError;
  report.indexingMainProcessMaxProbeMs = Math.max(...indexProbes);
  assert.ok(
    report.indexingMainProcessMaxProbeMs < 1000,
    "project indexing must not block the main process for a second",
  );
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Terminals", exact: true })
    .click();
  await page.getByRole("button", { name: "Shell", exact: true }).click();
  await page.locator(".xterm").waitFor();
  const session = await page.evaluate(async () =>
    (await window.arke.call("state")).sessions.at(-1),
  );
  await page.evaluate(
    (id) =>
      window.arke.call("terminal:write", {
        id,
        data: "1..40000 | ForEach-Object { Write-Output ('LOG_'+$_) }; Write-Output ('BULK_'+'DONE')\r",
      }),
    session.id,
  );
  const latencies = [];
  for (let i = 0; i < 12; i++) {
    const time = performance.now();
    await page.evaluate(() => document.body.clientWidth);
    latencies.push(Math.round(performance.now() - time));
    await new Promise((r) => setTimeout(r, 50));
  }
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("terminal:buffer", { id })).includes("BULK_DONE"),
    session.id,
    { timeout: 30000 },
  );
  const buffer = await page.evaluate(
    (id) => window.arke.call("terminal:buffer", { id }),
    session.id,
  );
  assert.ok(buffer.length <= 200000);
  report.ptyLines = 40000;
  report.replayCharacters = buffer.length;
  report.rendererMaxProbeMs = Math.max(...latencies);
  await page.evaluate(
    (id) => window.arke.call("terminal:stop", { id }),
    session.id,
  );
  fs.writeFileSync(
    path.join(root, "load-report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(stderr);
  throw error;
} finally {
  await app.close();
}
