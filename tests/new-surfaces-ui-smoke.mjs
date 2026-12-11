import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const root = path.resolve(".test-artifacts");
fs.mkdirSync(root, { recursive: true });
const data = fs.mkdtempSync(path.join(root, "surfaces-ui-")),
  folder = path.join(data, "fixture-project");
fs.mkdirSync(folder);
fs.writeFileSync(
  path.join(folder, "README.md"),
  "# Example\nPersonal project\n",
);
fs.writeFileSync(
  path.join(folder, "package.json"),
  JSON.stringify({
    name: "ui-fixture",
    scripts: { check: "node -e \"console.log('OK')\"" },
  }),
);
const env = { ...process.env, ARKELAB_DATA_DIR: path.join(data, "private") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
try {
  const page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, folder);
  await page.evaluate(() => window.arke.call("project:add"));
  await page.reload();
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  const nav = (name) =>
    page.getByRole("navigation").getByRole("button", { name, exact: true });
  const capture = async (file) => {
    await page.mouse.move(1, 1);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      for (const e of document.querySelectorAll(".sidebar,.canvas,.workarea"))
        e.scrollTo(0, 0);
    });
    await page.screenshot({ path: path.join(root, file), fullPage: true });
  };
  await nav("Project settings").click();
  await page
    .getByLabel("Active project")
    .selectOption({ label: "fixture-project" });
  await page.getByLabel("Project definition test").selectOption("check");
  await page
    .getByLabel("Project completion criteria")
    .fill("Tests and human review required");
  await page.getByLabel("Project definition provider adapter").selectOption("codex");
  await page
    .getByRole("button", { name: "Prepare the project definition diff" })
    .click();
  await page
    .getByRole("heading", { name: "File effects to review" })
    .waitFor();
  assert.equal(fs.existsSync(path.join(folder, "AGENTS.md")), false);
  await page
    .getByRole("button", { name: "Apply the file plan I reviewed" })
    .click();
  await page.waitForFunction(
    async () => (await window.arke.call("state")).fileTransactions.length === 1,
  );
  assert.ok(
    fs
      .readFileSync(path.join(folder, "AGENTS.md"), "utf8")
      .includes("arkelab-context.md"),
  );
  await nav("Templates").click();
  await page.getByText('Ready-made examples and advanced operations',{exact:true}).click();
  await page.getByRole('button',{name:'Open advanced package management',exact:true}).click();
  await page
    .getByRole("button", { name: "File packages", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Prepare a model-free package draft" })
    .click();
  await page.getByLabel("Package manifest to review").waitFor();
  await page
    .getByRole("button", { name: "Save the package I reviewed to the local catalog" })
    .click();
  await page.getByLabel("Package parameter name").fill("Custom");
  await page.getByRole("button", { name: "Prepare the package diff" }).click();
  await page
    .getByRole("heading", { name: "File effects to review" })
    .waitFor();
  for (const width of [1512, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    await capture(`file-packages-${width}-v03.png`);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  }
  await page
    .locator(".files-plan .update-file")
    .first()
    .getByText("Review the before / after diff", { exact: true })
    .click();
  await capture("file-comparison-expanded-1024-v03.png");
  await page.getByLabel("File resolution · README.md").selectOption("local");
  await page
    .getByRole("button", { name: "Apply the file plan I reviewed" })
    .click();
  await page.waitForFunction(
    async () => (await window.arke.call("state")).fileTransactions.length === 2,
  );
  assert.equal(
    fs.readFileSync(path.join(folder, "README.md"), "utf8"),
    "# Example\nPersonal project\n",
  );
  await nav("Workflow").click();
  await page.getByLabel("Workflow name").fill("UI review");
  await page.getByLabel("Sequential npm scripts").fill("");
  await page.getByRole("button", { name: "Save workflow" }).click();
  await page.getByRole("button", { name: "Run the next step" }).click();
  await page.getByRole("button", { name: "I reviewed it, accept" }).waitFor();
  await capture("workflow-waiting-1024-v03.png");
  await page.getByRole("button", { name: "I reviewed it, accept" }).click();
  await page.waitForFunction(
    async () =>
      (await window.arke.call("state")).workflows[0].status === "completed",
  );
  await nav("Data and retention").click();
  await page.getByRole("button", { name: "Review the deletion plan" }).click();
  await page
    .getByRole("heading", { name: "Deletion plan to review" })
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Permanently delete the old data I reviewed" })
      .isDisabled(),
    true,
  );
  await capture("storage-plan-1024-v03.png");
  await page.getByText("Layout", { exact: true }).click();
  await page.getByLabel("Context panel position").selectOption("bottom");
  await page.getByLabel("Terminal split direction").selectOption("vertical");
  await page.getByText("Layout", { exact: true }).click();
  await page.reload();
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  assert.equal(
    await page
      .locator(".workarea")
      .evaluate((e) => e.classList.contains("dock-bottom")),
    true,
  );
  await app.evaluate(() => {
    globalThis.fetch = async (url, init) => {
      if (!String(url).startsWith("http://127.0.0.1:11434/api/"))
        throw Error("UI fixture denied network");
      return new Response(
        JSON.stringify(
          String(url).endsWith("/tags")
            ? { models: [{ name: "fixture-only" }] }
            : {
                done: true,
                response: "MODEL_UI_FIXTURE_OK",
                prompt_eval_count: 13,
                eval_count: 7,
              },
        ),
      );
    };
  });
  await nav("Local models").click();
  await page.getByRole("button", { name: "Save local endpoint" }).click();
  await page
    .getByLabel("Model connection", { exact: true })
    .selectOption({ label: "Local Ollama · http://127.0.0.1:11434" });
  await page
    .getByRole("button", { name: "Read available models · No inference" })
    .click();
  await page
    .getByLabel("Local model", { exact: true })
    .selectOption("fixture-only");
  await page
    .getByLabel("Text to send", { exact: true })
    .fill("UI fixture text");
  await page
    .getByRole("button", { name: "Send only this text · Uses a model" })
    .click();
  await page.getByText("MODEL_UI_FIXTURE_OK", { exact: true }).waitFor();
  await capture("models-selected-1024-v03.png");
  await nav("Usage ledger").click();
  await page
    .getByRole("heading", { name: "Personal usage report" })
    .waitFor();
  await page.screenshot({ path: path.join(root, "usage-1024-v03.png") });
  for (const [name, key] of [
    ["Overview", "overview"],
    ["Project settings", "definition"],
    ["Data and retention", "storage"],
    ["Workflow", "workflow"],
    ["Local models", "models"],
    ["Development areas", "development"],
    ["Usage ledger", "usage"],
  ]) {
    await nav(name).click();
    for (const width of [1512, 1024]) {
      await page.setViewportSize({ width, height: 1000 });
      await capture(`${key}-${width}-v03.png`);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
    }
  }
  const catalogFile = path.join(data, "incoming-catalog.json");
  const remote = (version) => ({
    schema: 1,
    studios: [],
    workspaces: [],
    packages: [
      {
        id: "fixture-guide",
        name: "Fixture guide",
        version,
        content:
          "Heading\n\nBase" + (version === "2" ? "\n\nIncoming ending" : ""),
        source: "UI fixture",
      },
    ],
  });
  fs.writeFileSync(catalogFile, JSON.stringify(remote("1")));
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, catalogFile);
  await nav("Knowledge and team").click();
  await page
    .getByRole("button", { name: "Compare the incoming catalog" })
    .click();
  await page
    .getByRole("button", { name: "Accept the incoming version I reviewed" })
    .click();
  await page.evaluate(() =>
    window.arke.call("package:save", {
      id: "fixture-guide",
      name: "Fixture guide",
      version: "1",
      content: "Personal heading\n\nBase",
      source: "UI fixture",
    }),
  );
  fs.writeFileSync(catalogFile, JSON.stringify(remote("2")));
  await page
    .getByRole("button", { name: "Compare the incoming catalog" })
    .click();
  await page
    .getByRole("button", {
      name: "Prepare a three-way personal merge draft",
    })
    .click();
  await page.getByLabel("Personal knowledge package resolution").waitFor();
  for (const width of [1512, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    await capture(`catalog-personal-merge-${width}-v03.png`);
  }
  await page
    .getByRole("button", { name: "Accept the personal merge I reviewed" })
    .click();
  const exportFile = path.join(data, "exported-catalog.json");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, exportFile);
  await page
    .getByRole("button", { name: "Export the team catalog" })
    .click();
  await page.waitForFunction(
    async () =>
      (await window.arke.call("state")).catalogOverrides["fixture-guide"] !==
      undefined,
  );
  assert.ok(!fs.readFileSync(exportFile, "utf8").includes("Personal heading"));
  await nav("Templates").click();
  await page.getByText('Ready-made examples and advanced operations',{exact:true}).click();
  await page.getByRole('button',{name:'Open advanced package management',exact:true}).click();
  await page
    .getByRole("button", { name: "File packages", exact: true })
    .click();
  await page
    .getByText("Real model-free sample packages", { exact: true })
    .click();
  await page
    .getByRole("button", { name: "Add the Node HTTP starter to the catalog" })
    .click();
  await page.getByLabel("Package parameter message").waitFor();
  await capture("builtin-node-form-1024-v03.png");
  console.log(
    "New surfaces UI PASS: definition preview/apply, package capture/conflict/personal preserve, human workflow, empty cleanup; no inference/remote writes",
  );
} finally {
  await app.close();
}
