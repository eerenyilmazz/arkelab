import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const root = path.resolve(".test-artifacts");
fs.mkdirSync(root, { recursive: true });
const env = {
  ...process.env,
  ARKELAB_DATA_DIR: fs.mkdtempSync(path.join(root, "agent-limits-")),
};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  ...(process.env.ARKE_PACKAGED_EXE
    ? { executablePath: path.resolve(process.env.ARKE_PACKAGED_EXE) }
    : { args: ["."] }),
  env,
});
try {
  const page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  // Exercise IPC start reservations using real PTYs and a delayed adapter probe.
  // Provider CLI is deliberately replaced with a shell; this is not native-provider proof.
  await app.evaluate(({ app }) => {
    const path = process.getBuiltinModule("node:path");
    const localRequire = process
      .getBuiltinModule("node:module")
      .createRequire(path.join(app.getAppPath(), "electron", "main.cjs"));
    const providers = localRequire("./providers.cjs"),
      original = providers.launch;
    providers.launch = () => original("shell");
    providers.detect = async (id) => {
      await new Promise((r) => setTimeout(r, 200));
      return [{ id, installed: true }];
    };
  });
  const projectId = await page.evaluate(
    async () => (await window.arke.call("state")).projects[0].id,
  );
  await page.evaluate(() =>
    window.arke.call("resource:limits", { maxAgents: 1 }),
  );
  const result = await page.evaluate(async (projectId) => {
    return Promise.allSettled([
      window.arke.call("terminal:start", { projectId, provider: "codex" }),
      window.arke.call("terminal:start", { projectId, provider: "codex" }),
    ]);
  }, projectId);
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
  const agent = result.find((r) => r.status === "fulfilled").value;
  const shell = await page.evaluate(
    (projectId) =>
      window.arke.call("terminal:start", { projectId, provider: "shell" }),
    projectId,
  );
  assert.ok(shell.id);
  await page.evaluate(
    async (ids) => {
      for (const id of ids) await window.arke.call("terminal:stop", { id });
    },
    [agent.id, shell.id],
  );
  await page.waitForFunction(async () =>
    (await window.arke.call("state")).sessions.every(
      (s) => s.status !== "running",
    ),
  );
  console.log(
    "Agent limit IPC smoke PASS: concurrent starts reserve capacity; shell does not consume agent allowance; provider adapter stub used, real PTYs only",
  );
} finally {
  await app.close();
}
