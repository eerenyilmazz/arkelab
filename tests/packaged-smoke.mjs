import { installStateWait } from "./wait-state.mjs";
import { _electron as electron } from "playwright";
import path from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";
const env = { ...process.env };
const artifactRoot = path.resolve(".test-artifacts");
fs.mkdirSync(artifactRoot, { recursive: true });
env.ARKELAB_DATA_DIR = fs.mkdtempSync(
  path.join(artifactRoot, "packaged-data-"),
);
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  executablePath: path.resolve(
    process.env.ARKE_PACKAGED_EXE || "release/win-unpacked/ArkeLab Dev.exe",
  ),
  env,
});
try {
  const page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  const indexed = await page.evaluate(async () => {
    const s = await window.arke.call("state");
    return window.arke.call("context:search", {
      projectId: s.projects[0].id,
      query: "ArkeLab",
    });
  });
  assert.ok(
    indexed.results.length > 0,
    "packaged asar index worker returns real source matches",
  );
  const initial = await page.evaluate(() => window.arke.call("state"));
  const selfProjects = initial.projects.filter(
    (p) => p.kind === "arkelab-source",
  );
  assert.equal(selfProjects.length, 1);
  assert.equal(selfProjects[0].name, "ArkeLab");
  assert.equal(selfProjects[0].path.toLowerCase(), process.cwd().toLowerCase());
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [process.cwd()],
    });
  });
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  const state = await page.evaluate(() => window.arke.call("state"));
  const project = state.projects.find((p) => p.name === "ArkeLab");
  assert.ok(project);
  await page.evaluate(() =>
    window.arke.call("preferences", { agentTools: true }),
  );
  const session = await page.evaluate(
    (projectId) =>
      window.arke.call("terminal:start", { projectId, provider: "shell" }),
    project.id,
  );
  await page.evaluate(
    (id) =>
      window.arke.call("terminal:write", {
        id,
        data: "Write-Output ('ARKE_PACKAGED_' + 'OK')\r",
      }),
    session.id,
  );
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("terminal:buffer", { id })).includes(
        "ARKE_PACKAGED_OK",
      ),
    session.id,
  );
  await page.evaluate(
    (id) =>
      window.arke.call("terminal:write", {
        id,
        data: 'node "$env:ARKELAB_CLI_PATH" project.info\r',
      }),
    session.id,
  );
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("terminal:buffer", { id })).includes(
        '"id": "arkelab-source"',
      ),
    session.id,
  );
  await page.evaluate(
    (id) => window.arke.call("terminal:stop", { id }),
    session.id,
  );
  console.log(
    "Packaged Windows x64 smoke PASS: UI, preload IPC, project import, unpacked native PTY module, shell I/O",
  );
} finally {
  await app.close();
}
