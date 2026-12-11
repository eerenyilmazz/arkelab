import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const artifacts = path.resolve(".test-artifacts"),
  root = fs.mkdtempSync(path.join(artifacts, "daily-ui-")),
  source = path.join(root, "source"),
  dest = path.join(root, "target"),
  skill = path.join(root, "fixture-skill"),
  script = path.join(root, "generate.cjs");
for (const folder of [source, dest, skill]) fs.mkdirSync(folder);
fs.writeFileSync(path.join(source, "README.md"), "# Acme Studio\n");
fs.writeFileSync(
  path.join(source, "package.json"),
  JSON.stringify({
    name: "daily-fixture",
    scripts: { check: "node -e \"console.log('WORKFLOW_SCRIPT_OK')\"" },
  }),
);
fs.writeFileSync(
  path.join(skill, "SKILL.md"),
  "---\nname: fixture-review\ndescription: Review test code\n---\nUse the project checklist.",
);
const git = (args) =>
  execFileSync("git", args, {
    cwd: source,
    windowsHide: true,
    encoding: "utf8",
  });
git(["-c", "init.templateDir=", "init"]);
git(["config", "user.name", "Arke Fixture"]);
git(["config", "user.email", "fixture@example.invalid"]);
git(["add", "."]);
git(["commit", "-m", "base"]);
fs.appendFileSync(path.join(source, "README.md"), "Source change\n");
const env = { ...process.env, ARKELAB_DATA_DIR: path.join(root, "private") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  ...(process.env.ARKE_PACKAGED_EXE
    ? { executablePath: path.resolve(process.env.ARKE_PACKAGED_EXE) }
    : { args: ["."] }),
  env,
});
try {
  const page = await app.firstWindow(),
    errors = [];
  installStateWait(page);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(
    ({ dialog }, { folders, script }) => {
      let index = 0;
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folders[index++]],
      });
      dialog.showSaveDialog = async () => ({
        canceled: false,
        filePath: script,
      });
    },
    { folders: [source, dest, skill], script },
  );
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  const state = await page.evaluate(() => window.arke.call("state")),
    p = state.projects.find((p) => p.path === source),
    target = state.projects.find((p) => p.path === dest);
  const nav = (name) =>
    page.getByRole("navigation").getByRole("button", { name, exact: true });
  const capture = async (name) => {
    await page.mouse.move(1, 1);
    await page.evaluate(() => {
      document
        .querySelectorAll(
          ".sidebar,.classic-nav,.side-section,.canvas,.workarea",
        )
        .forEach((el) => el.scrollTo(0, 0));
      window.scrollTo(0, 0);
    });
    await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  };
  await page.getByLabel("Active project", { exact: true }).selectOption(p.id);
  await nav("Git").click();
  await page.getByLabel("Stage README.md", { exact: true }).click();
  await page.getByLabel("Unstage README.md", { exact: true }).waitFor();
  await page
    .locator(".git-change-row")
    .getByRole("button", { name: /README.md/ })
    .first()
    .click();
  await page
    .getByLabel("Commit message", { exact: true })
    .fill("reviewed source change");
  await capture("daily-git-staged-1512-v05.png");
  await page
    .getByRole("button", { name: "Create commit", exact: true })
    .click();
  await page
    .getByLabel("Unstage README.md", { exact: true })
    .waitFor({ state: "hidden" });
  assert.match(git(["log", "-1", "--format=%s"]), /reviewed source change/);
  await nav("Files and commands").click();
  await page
    .locator(".file-browser")
    .getByRole("button", { name: "README.md", exact: true })
    .click();
  await page
    .getByLabel("File content", { exact: true })
    .fill("# Acme Studio\nReusable source\n");
  await page
    .getByRole("button", { name: "Save file", exact: true })
    .click();
  await page.getByText("File saved to disk.", { exact: true }).waitFor();
  await capture("daily-files-detail-1512-v05.png");
  await page.getByRole("tab", { name: "npm scripts", exact: true }).click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForFunction(async () => {
    const s = await window.arke.call("state");
    return s.runs.some(
      (r) => r.status === "passed" && r.output.includes("WORKFLOW_SCRIPT_OK"),
    );
  });
  await page.locator(".run-record summary").first().click();
  await capture("daily-scripts-1512-v05.png");
  await nav("Templates").click();
  await page
    .getByRole("tab", { name: "Save a template from the project", exact: true })
    .click();
  await page.getByText("Make a template that asks for details", { exact: true }).click();
  await page.getByLabel("Template name", { exact: true }).fill("API starter");
  await page
    .getByRole("button", { name: "Show project files", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Add variable", exact: true })
    .click();
  await page.getByLabel("Variable name 1", { exact: true }).fill("companyName");
  await page.getByLabel("Current value 1", { exact: true }).fill("Acme Studio");
  await capture("daily-template-capture-1512-v05.png");
  await page
    .getByRole("button", { name: "Review before saving", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save template to library", exact: true })
    .click();
  await page.getByLabel("Active project", { exact: true }).selectOption(target.id);
  await page
    .getByLabel("Template value companyName", { exact: true })
    .fill("Arke Studio");
  await page
    .getByRole("button", { name: "Review the target files", exact: true })
    .click();
  await capture("daily-template-plan-1512-v05.png");
  await page
    .getByRole("button", {
      name: "Apply the file plan I reviewed",
      exact: true,
    })
    .click();
  await page.locator(".files-plan").waitFor({ state: "hidden" });
  assert.equal(
    fs.readFileSync(path.join(dest, "README.md"), "utf8"),
    "# Arke Studio\nReusable source\n",
  );
  await page
    .getByRole("button", {
      name: "Download the script that asks the questions (.cjs)",
      exact: true,
    })
    .click();
  assert.match(fs.readFileSync(script, "utf8"), /readline/);
  await nav("AI tools").click();
  await page
    .getByRole("button", { name: "Choose skill folder", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save the reviewed setting", exact: true })
    .click();
  await page.getByText("fixture-review", { exact: true }).waitFor();
  assert.ok(
    fs.existsSync(path.join(dest, ".claude/skills/fixture-review/SKILL.md")),
  );
  await capture("daily-ai-skills-1512-v05.png");
  await page.getByRole("tab", { name: "Hooks", exact: true }).click();
  await page
    .getByLabel("Hook command", { exact: true })
    .fill("node scripts/check.cjs");
  await page
    .getByRole("button", { name: "Review the hook change", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save the reviewed setting", exact: true })
    .click();
  await page.locator(".config-plan").waitFor({ state: "hidden" });
  assert.equal(
    JSON.parse(
      fs.readFileSync(path.join(dest, ".claude/settings.json"), "utf8"),
    ).hooks.SessionStart[0].hooks[0].command,
    "node scripts/check.cjs",
  );
  await capture("daily-ai-hooks-1512-v05.png");
  await page.getByRole("tab", { name: "MCP servers", exact: true }).click();
  await page
    .getByLabel("AI setting provider", { exact: true })
    .selectOption("codex");
  await page.getByLabel("MCP name", { exact: true }).fill("project-docs");
  await page
    .getByLabel("MCP address", { exact: true })
    .fill("https://example.org/mcp");
  await page
    .getByRole("button", { name: "Review the MCP change", exact: true })
    .click();
  await page.locator(".config-plan details").first().locator("summary").click();
  await page.getByRole("heading", { name: "Before", exact: true }).waitFor();
  await page.getByRole("heading", { name: "After", exact: true }).waitFor();
  await capture("daily-ai-mcp-plan-1512-v05.png");
  await page.setViewportSize({ width: 940, height: 640 });
  await capture("daily-ai-mcp-plan-940-v05.png");
  await page.setViewportSize({ width: 1512, height: 1000 });
  await page
    .getByRole("button", { name: "Save the reviewed setting", exact: true })
    .click();
  await page.locator(".config-plan").waitFor({ state: "hidden" });
  assert.match(
    fs.readFileSync(path.join(dest, ".codex/config.toml"), "utf8"),
    /project-docs/,
  );
  for (const width of [1512, 940]) {
    await page.setViewportSize({ width, height: width === 940 ? 640 : 1000 });
    await capture(`daily-ai-mcp-${width}-v05.png`);
    await nav("Git").click();
    await page.getByLabel("Active project", { exact: true }).selectOption(p.id);
    await page.locator(".git-workspace").waitFor();
    await capture(`daily-git-${width}-v05.png`);
    await nav("Templates").click();
    await capture(`daily-templates-${width}-v05.png`);
    await nav("Files and commands").click();
    await page.locator(".file-browser").waitFor();
    await capture(`daily-files-${width}-v05.png`);
    await nav("AI tools").click();
    await page
      .getByRole("tab", { name: "MCP servers", exact: true })
      .click();
  }
  // Drafts survive another file, another screen, another project and a renderer reload.
  await nav("Files and commands").click();
  await page
    .locator(".file-browser")
    .getByRole("button", { name: "README.md", exact: true })
    .click();
  const saved = fs.readFileSync(path.join(source, "README.md"), "utf8");
  await page
    .getByLabel("File content", { exact: true })
    .fill("UNSAVED DRAFT retained");
  await page
    .locator(".file-browser")
    .getByRole("button", { name: "package.json", exact: true })
    .click();
  await nav("Git").click();
  await page.getByLabel("Active project", { exact: true }).selectOption(target.id);
  await nav("Files and commands").click();
  await page.getByLabel("Active project", { exact: true }).selectOption(p.id);
  await page.reload();
  await page.getByLabel("Active project", { exact: true }).selectOption(p.id);
  await nav("Files and commands").click();
  await page
    .getByRole("button", { name: "Open the draft: README.md", exact: true })
    .click();
  assert.equal(
    await page.getByLabel("File content", { exact: true }).inputValue(),
    "UNSAVED DRAFT retained",
  );
  assert.equal(fs.readFileSync(path.join(source, "README.md"), "utf8"), saved);
  await capture("daily-file-draft-940-v05.png");
  // Restore the disk content in the editor, removing the test draft without writing.
  await page.getByLabel("File content", { exact: true }).fill(saved);
  // Inject delayed backend reads in this owned app to exercise selection races.
  fs.writeFileSync(path.join(source, "Other.txt"), "other file content");
  await app.evaluate(({ app }) => {
    const path = process.getBuiltinModule("node:path"),
      requireLocal = process
        .getBuiltinModule("node:module")
        .createRequire(path.join(app.getAppPath(), "electron/main.cjs")),
      { Services } = requireLocal("./services.cjs");
    const original = Services.prototype.gitFileDiff;
    Services.prototype.gitFileDiff = async function (id, file, staged) {
      if (file === "README.md")
        await new Promise((resolve) => setTimeout(resolve, 350));
      return original.call(this, id, file, staged);
    };
    const reuse = Services.prototype.reusePlan;
    Services.prototype.reusePlan = async function (...args) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      return reuse.apply(this, args);
    };
    const ai = Services.prototype.aiToolsPlan;
    Services.prototype.aiToolsPlan = async function (id, args) {
      if (args.name === "slow-server")
        await new Promise((resolve) => setTimeout(resolve, 350));
      return ai.call(this, id, args);
    };
  });
  await nav("Git").click();
  await page
    .locator(".git-change-row")
    .filter({ hasText: "README.md" })
    .getByRole("button")
    .first()
    .click();
  await page
    .locator(".git-change-row")
    .filter({ hasText: "Other.txt" })
    .getByRole("button")
    .first()
    .click();
  await page.waitForFunction(() =>
    document
      .querySelector(".git-diff-pane pre")
      ?.textContent.includes("other file content"),
  );
  await page.waitForTimeout(500);
  assert.match(
    await page.locator(".git-diff-pane pre").innerText(),
    /other file content/,
  );
  await capture("daily-git-selected-940-v05.png");
  await nav("Templates").click();
  await page.getByRole("button", { name: /API starter/ }).click();
  await page
    .getByRole("button", { name: "Review the target files", exact: true })
    .click();
  await page.getByLabel("Active project", { exact: true }).selectOption(target.id);
  await page.waitForTimeout(500);
  assert.equal(await page.locator(".files-plan").count(), 0);
  await nav("AI tools").click();
  await page.getByRole("tab", { name: "MCP servers", exact: true }).click();
  await page.getByLabel("MCP name", { exact: true }).fill("slow-server");
  await page
    .getByLabel("MCP address", { exact: true })
    .fill("https://example.org/mcp");
  await page
    .getByRole("button", { name: "Review the MCP change", exact: true })
    .click();
  await page.getByLabel("Active project", { exact: true }).selectOption(p.id);
  await page.waitForTimeout(500);
  assert.equal(await page.locator(".config-plan").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "State protection PASS: persisted draft recovery and delayed Git/reuse/AI scope races",
  );
  console.log(
    "Daily UX PASS: real Git stage/commit/diff, file save/npm output, parameter capture/target render/script export, skill import, Claude hook and Codex MCP plans/apply; no agent inference or remote MCP connection",
  );
} catch (error) {
  const page = await app.firstWindow().catch(() => null);
  if (page) {
    console.error((await page.locator("body").innerText()).slice(-3500));
    await page
      .screenshot({ path: path.join(artifacts, "daily-workflow-failure.png") })
      .catch(() => {});
  }
  throw error;
} finally {
  await app.close();
}
