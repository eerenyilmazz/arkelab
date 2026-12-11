import { installStateWait } from "./wait-state.mjs";
import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const root = path.resolve(".test-artifacts");
fs.mkdirSync(root, { recursive: true });
const folder = fs.mkdtempSync(path.join(root, "extended-"));
const sample = path.join(folder, "sample-project");
fs.mkdirSync(sample);
fs.writeFileSync(path.join(sample, "README.md"), "ArkeLab fixture source");
fs.writeFileSync(
  path.join(sample, "package.json"),
  JSON.stringify({
    name: "fixture",
    scripts: { check: "node -e \"console.log('ARKE_E2E_CHECK')\"" },
  }),
);
const env = { ...process.env, ARKELAB_DATA_DIR: path.join(folder, "data") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
try {
  const page = await app.firstWindow();
  installStateWait(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  const nav = (name) =>
    page.getByRole("navigation").getByRole("button", { name, exact: true });
  await nav("Developer profiles").click();
  await page.getByLabel("New profile name").fill("Second developer");
  await page
    .getByRole("button", { name: "Create profile", exact: true })
    .click();
  await page
    .locator(".domain-row")
    .filter({ hasText: "Second developer" })
    .getByRole("button", { name: "Switch to this profile" })
    .click();
  await page.waitForFunction(
    async () =>
      (await window.arke.call("state")).profile.name === "Second developer",
  );
  await page.screenshot({ path: path.join(root, "profiles-v02.png") });
  await nav("Studio management").click();
  await page.getByLabel("New studio name").fill("Web");
  await page
    .getByRole("button", { name: "Create studio", exact: true })
    .click();
  await page
    .getByLabel("New workspace studio")
    .selectOption({ label: "Web" });
  await page.getByLabel("New workspace name").fill("Showcase");
  await page.getByRole("button", { name: "Create area", exact: true }).click();
  const organized = await page.evaluate(() => window.arke.call("state"));
  assert.ok(organized.workspaces.some((w) => w.name === "Showcase"));
  await nav("Knowledge and team").click();
  await page.getByLabel("Package name", { exact: true }).fill("Team rules");
  await page.getByLabel("Shareable knowledge").fill("Allowed shared rule");
  await page
    .getByRole("button", { name: "Save package", exact: true })
    .click();
  await page.getByRole("button", { name: "Link this version to the project" }).click();
  await page.screenshot({ path: path.join(root, "knowledge-v02.png") });
  await app.evaluate(({ dialog }, sample) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [sample],
    });
  }, sample);
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  await nav("Files and commands").click();
  await page.getByText('Agent context and technical decision notes',{exact:true}).click();
  await page.getByRole('button',{name:'Open context and decision tools',exact:true}).click();
  await page
    .getByLabel("Active project")
    .selectOption({ label: "sample-project" });
  await page.getByRole("button", { name: "Scan the project without a model" }).click();
  await page.getByRole("button", { name: "README.md", exact: true }).click();
  await page.getByLabel("File content").fill("Updated fixture only");
  await page
    .getByRole("button", { name: "Save file", exact: true })
    .click();
  assert.equal(
    fs.readFileSync(path.join(sample, "README.md"), "utf8"),
    "Updated fixture only",
  );
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForFunction(async () =>
    (await window.arke.call("state")).runs.some(
      (r) => r.status === "passed" && r.output.includes("ARKE_E2E_CHECK"),
    ),
  );
  await page.screenshot({ path: path.join(root, "tools-v02.png") });
  await nav("Workflow").click();
  await page.getByLabel("Workflow name").fill("Verification flow");
  await page.getByLabel("Sequential npm scripts").fill("check");
  await page.getByRole("button", { name: "Save workflow" }).click();
  await page.getByRole("button", { name: "Run the next step" }).click();
  await page.waitForFunction(
    async () => (await window.arke.call("state")).workflows[0].cursor === 1,
  );
  await page.waitForFunction(() =>
    document.querySelector(".proposal")?.textContent.includes("idle"),
  );
  await page.getByRole("button", { name: "Run the next step" }).click();
  await page.screenshot({
    path: path.join(root, "workflow-before-review-v02.png"),
  });
  await page.getByRole("button", { name: "I reviewed it, accept" }).click();
  await page.waitForFunction(
    async () =>
      (await window.arke.call("state")).workflows[0].status === "completed",
  );
  await page.screenshot({ path: path.join(root, "workflow-v02.png") });
  await nav("Links").click();
  await page.screenshot({ path: path.join(root, "integrations-v02.png") });
  await nav("Templates").click();
  await page.getByText('Ready-made examples and advanced operations',{exact:true}).click();
  await page.getByRole('button',{name:'Open advanced package management',exact:true}).click();
  await page
    .getByRole("button", { name: "Package for an existing project", exact: true })
    .click();
  await page.screenshot({ path: path.join(root, "packages-v02.png") });
  await nav("Product scope").click();
  await page
    .getByRole("heading", { name: "Product scope and open work" })
    .waitFor();
  assert.equal(await page.locator(".domain-row").count(), 26);
  assert.deepEqual(errors, []);
  console.log(
    "Extended desktop PASS: real profile switch, organization, pinned package, scoped editor, actual npm recipe, explicit human workflow approval, integrations form, visible full scope.",
  );
} finally {
  await app.close();
}
