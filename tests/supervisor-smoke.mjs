import { installStateWait } from "./wait-state.mjs";
import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const root = path.resolve(".test-artifacts");
fs.mkdirSync(root, { recursive: true });
const data = fs.mkdtempSync(path.join(root, "supervisor-"));
const env = { ...process.env, ARKELAB_DATA_DIR: data };
delete env.ELECTRON_RUN_AS_NODE;
async function closeApp(application) {
  await Promise.race([
    application.close().catch(() => {}),
    new Promise((r) => setTimeout(r, 3000)),
  ]);
}

let app = await electron.launch(
  process.env.ARKE_PACKAGED_EXE
    ? { executablePath: path.resolve(process.env.ARKE_PACKAGED_EXE), env }
    : { args: ["."], env },
);
let session;
try {
  let page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await page.evaluate(() =>
    window.arke.call("preferences", { keepTerminalsOnClose: true }),
  );
  const state = await page.evaluate(() => window.arke.call("state"));
  session = await page.evaluate(
    (projectId) =>
      window.arke.call("terminal:start", { projectId, provider: "shell" }),
    state.projects[0].id,
  );
  await page.evaluate(
    (id) =>
      window.arke.call("terminal:write", {
        id,
        data: "$arkeProof='SUPERVISOR_ZURICH'; Write-Output 'FIRST_LIVE'\r",
      }),
    session.id,
  );
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("terminal:buffer", { id })).includes(
        "FIRST_LIVE",
      ),
    session.id,
  );
  await closeApp(app);
  app = await electron.launch(
    process.env.ARKE_PACKAGED_EXE
      ? { executablePath: path.resolve(process.env.ARKE_PACKAGED_EXE), env }
      : { args: ["."], env },
  );
  page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  const restored = await page.evaluate(() => window.arke.call("state"));
  assert.equal(
    restored.sessions.find((s) => s.id === session.id).status,
    "running",
  );
  await page.evaluate(
    (id) =>
      window.arke.call("terminal:write", {
        id,
        data: "Write-Output ('RECONNECTED:'+$arkeProof)\r",
      }),
    session.id,
  );
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("terminal:buffer", { id })).includes(
        "RECONNECTED:SUPERVISOR_ZURICH",
      ),
    session.id,
  );
  await page.evaluate(
    (id) =>
      window.arke.call("terminal:write", {
        id,
        data: "while ($true) { Write-Output 'TICK_LIVE'; Start-Sleep -Seconds 1 }\r",
      }),
    session.id,
  );
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("terminal:buffer", { id }))
        .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
        .includes("\r\nTICK_LIVE\r\n"),
    session.id,
  );
  await page.evaluate(
    (id) => window.arke.call("terminal:write", { id, data: "\x03" }),
    session.id,
  );
  await page.waitForFunction(async (id) => {
    const raw = await window.arke.call("terminal:buffer", { id });
    const clean = raw
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
      .replace(/\x1b\][^\x07]*\x07/g, "");
    return /PS [^\r\n]+>\s*$/.test(clean);
  }, session.id);
  await page.evaluate(
    (id) =>
      window.arke.call("terminal:write", {
        id,
        data: "Write-Output ('AFTER_' + 'INTERRUPT')\r",
      }),
    session.id,
  );
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("terminal:buffer", { id })).includes(
        "AFTER_INTERRUPT",
      ),
    session.id,
  );
  await page.evaluate(() =>
    window.arke.call("preferences", { keepTerminalsOnClose: false }),
  );
  await page.evaluate(
    (id) => window.arke.call("terminal:stop", { id }),
    session.id,
  );
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("state")).sessions.find((s) => s.id === id)
        .status === "exited",
    session.id,
  );
  console.log(
    "Supervisor smoke PASS: same live process after app close/reopen, Unicode state retained, Ctrl+C, explicit stop.",
  );
} finally {
  await closeApp(app);
}

process.exit(0);
