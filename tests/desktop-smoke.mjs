import { installStateWait } from "./wait-state.mjs";
import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const root = path.resolve(".test-artifacts");
fs.mkdirSync(root, { recursive: true });
const env = {
  ...process.env,
  ARKELAB_DATA_DIR: fs.mkdtempSync(path.join(root, "data-")),
};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
try {
  const page = await app.firstWindow();
  installStateWait(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  const initial = await page.evaluate(() => window.arke.call("state"));
  assert.equal(
    initial.projects.filter((p) => p.kind === "arkelab-source").length,
    1,
  );
  assert.equal(
    initial.projects.find((p) => p.kind === "arkelab-source").path,
    fs.realpathSync(process.cwd()),
  );
  await page
    .getByRole("heading", { name: "ArkeLab", exact: true, level: 2 })
    .waitFor();
  await page.screenshot({ path: path.join(root, "desktop-overview.png") });
  await app.evaluate(async ({ dialog }) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [process.cwd()],
    });
  });
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  await page
    .getByRole("heading", { name: "ArkeLab", exact: true, level: 2 })
    .waitFor();
  await page.getByRole("button", { name: "Task board", exact: true }).click();
  await page
    .getByLabel("New task title")
    .fill("Human review is tracked separately");
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  await page
    .getByRole("heading", { name: "Human review is tracked separately" })
    .waitFor();
  await page
    .getByLabel("Human review is tracked separately status")
    .selectOption("triage");
  await page.getByRole("button", { name: "Terminals", exact: true }).click();
  await page.getByRole("button", { name: "Shell", exact: true }).click();
  await page.locator(".xterm").waitFor();
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.press("Control+k");
  assert.equal(
    await page.locator(".palette").count(),
    0,
    "native terminal Ctrl+K is not stolen by the app palette",
  );
  const session = await page.evaluate(async () => {
    const s = await window.arke.call("state");
    return s.sessions.at(-1);
  });
  await page.evaluate(
    (id) =>
      window.arke.call("terminal:write", {
        id,
        data: "Write-Output ('EXECUTED:' + 'ARKE_Zürich_ñandú'); Write-Output ('COLS:' + $Host.UI.RawUI.WindowSize.Width)\r",
      }),
    session.id,
  );
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("terminal:buffer", { id })).includes(
        "ARKE_Zürich_ñandú",
      ),
    session.id,
  );
  await page.screenshot({ path: path.join(root, "desktop-terminal.png") });
  await page.evaluate(
    (id) => window.arke.call("terminal:resize", { id, cols: 110, rows: 32 }),
    session.id,
  );
  await page.reload();
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  const data = await page.evaluate(() => window.arke.call("state"));
  assert.equal(data.sessions.at(-1).status, "running");
  assert.equal(data.tasks.at(-1).status, "triage");
  await page.evaluate(
    (id) => window.arke.call("terminal:stop", { id }),
    session.id,
  );
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Templates", exact: true })
    .click();
  await page.getByText('Ready-made examples and advanced operations',{exact:true}).click();
  await page.getByRole('button',{name:'Open advanced package management',exact:true}).click();
  await page.getByLabel("Project name").fill("example-site");
  await page.getByRole("button", { name: "Review the file plan" }).click();
  await page.getByRole("heading", { name: "Files to be created" }).waitFor();
  await page.screenshot({ path: path.join(root, "desktop-template.png") });
  assert.deepEqual(errors, []);
  console.log(
    "Desktop smoke PASS: import, persistence, Kanban, PTY Unicode input, resize, renderer reload, template dry-run; screenshots in .test-artifacts",
  );
} finally {
  await app.close();
}
