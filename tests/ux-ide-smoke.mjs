import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
const artifacts = path.resolve(".test-artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const root = fs.mkdtempSync(path.join(artifacts, "ux-ide-"));
const folders = ["Project Alpha", "Project Beta"].map((name) => {
  const folder = path.join(root, name);
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "README.md"), "# " + name);
  return folder;
});
const fixture = http.createServer((req, res) => {
  if (req.url === "/save") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      fs.writeFileSync(path.join(folders[0], "fixture-code.txt"), body);
      res.end("saved");
    });
    return;
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(
    `<!doctype html><html><head><title>Local IDE integration fixture</title><style>body{background:#181818;color:#ddd;font:16px system-ui;padding:24px}textarea{display:block;width:90%;height:180px;background:#222;color:#eee}button{padding:12px;margin-top:12px}</style></head><body><h1>Local web IDE fixture</h1><p>Integration test — this is not VS Code.</p><textarea id="code">original fixture text</textarea><button id="save">Save fixture</button><output id="result"></output><script>let saved=code.value;save.onclick=async()=>{await fetch('/save',{method:'POST',body:code.value});saved=code.value;result.textContent='Saved'};window.onbeforeunload=e=>{if(code.value!==saved){e.preventDefault();e.returnValue='';return '';}};</script></body></html>`,
  );
});
await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
const endpoint = `http://127.0.0.1:${fixture.address().port}/`;
const env = { ...process.env, ARKELAB_DATA_DIR: path.join(root, "private") };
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
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(({ dialog, app }, folders) => {
    let cursor = 0;
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folders[cursor++]],
    });
    const path = process.getBuiltinModule("node:path"),
      { EventEmitter } = process.getBuiltinModule("node:events");
    const requireLocal = process
      .getBuiltinModule("node:module")
      .createRequire(path.join(app.getAppPath(), "electron/main.cjs"));
    const { Editors } = requireLocal("./editors.cjs");
    globalThis.editorRequests = [];
    const originalOpen = Editors.prototype.open;
    Editors.prototype.open = function (projectId, args = {}) {
      const launch = (exe, argv, options) => {
        globalThis.editorRequests.push({
          projectId,
          argv,
          shell: options.shell,
        });
        const child = new EventEmitter();
        child.unref = () => {};
        queueMicrotask(() => child.emit("spawn"));
        return child;
      };
      return originalOpen.call(
        new Editors(this.services, launch, [
          { id: "vscode", name: "VS Code", paths: [process.execPath] },
        ]),
        projectId,
        args,
      );
    };
  }, folders);
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  const state = await page.evaluate(() => window.arke.call("state")),
    alpha = state.projects.find((p) => p.path === folders[0]),
    beta = state.projects.find((p) => p.path === folders[1]);
  await page.getByLabel("Active project", { exact: true }).selectOption(alpha.id);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Git", exact: true })
    .click();
  await page.getByLabel("Active project", { exact: true }).selectOption(beta.id);
  await page
    .getByRole("heading", { name: "Git", exact: true, level: 1 })
    .waitFor();
  await page
    .locator(".project-link")
    .filter({ hasText: "Project Alpha" })
    .click();
  assert.equal(
    await page.getByLabel("Active project", { exact: true }).inputValue(),
    alpha.id,
  );
  await page
    .getByRole("heading", { name: "Git", exact: true, level: 1 })
    .waitFor();
  await page.getByRole('navigation').getByRole('button',{name:'IDE',exact:true}).click();
  for(const width of [1512,940]){
    await page.setViewportSize({width,height:width===940?640:1000});
    await page.screenshot({path:path.join(artifacts,`ide-auto-start-${width}-v041.png`),fullPage:true});
  }
  await page.setViewportSize({width:1512,height:1000});
  await page.getByText('Open the installed IDE in a separate window',{exact:true}).click();
  await page.getByRole("button", { name: "Open project in IDE", exact: true }).click();
  const requested = await app.evaluate(() => globalThis.editorRequests.at(-1));
  assert.equal(requested.projectId, alpha.id);
  assert.equal(requested.argv[1], fs.realpathSync(folders[0]));
  assert.equal(requested.shell, false);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Workflow", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Workflow", exact: true, level: 1 })
    .waitFor();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "IDE", exact: true })
    .click();
  await page.getByText('Use your own editor link',{exact:true}).click();
  await page.getByLabel("Local web IDE address", { exact: true }).fill(endpoint);
  await page
    .getByRole("button", { name: "Save and connect", exact: true })
    .click();
  await page.locator(".ide-host").waitFor();
  const childId = await app.evaluate(
    ({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children.find(
        (view) =>
          view.webContents &&
          view.webContents !== BrowserWindow.getAllWindows()[0].webContents,
      )?.webContents.id,
  );
  assert.ok(childId);
  const isolated = await app.evaluate(
    async ({ webContents }, id) =>
      webContents
        .fromId(id)
        .executeJavaScript(
          "({node:typeof require,bridge:typeof window.arke,title:document.title})",
        ),
    childId,
  );
  assert.equal(isolated.node, "undefined");
  assert.equal(isolated.bridge, "undefined");
  assert.equal(isolated.title, "Local IDE integration fixture");
  await app.evaluate(
    async ({ webContents }, id) =>
      webContents
        .fromId(id)
        .executeJavaScript(
          `code.value='explicit fixture save';save.click();`,
          true,
        ),
    childId,
  );
  await page.waitForFunction(
    async () =>
      (
        await window.arke.call("ide:connection", {
          projectId: document.querySelector('[aria-label="Active project"]').value,
        })
      ).status === "ready",
  );
  for (
    let i = 0;
    i < 30 && !fs.existsSync(path.join(folders[0], "fixture-code.txt"));
    i++
  )
    await page.waitForTimeout(50);
  assert.equal(
    fs.readFileSync(path.join(folders[0], "fixture-code.txt"), "utf8"),
    "explicit fixture save",
  );
  for (const width of [1512, 1024, 940]) {
    await page.setViewportSize({ width, height: width === 940 ? 640 : 1000 });
    await page.mouse.move(1, 1);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document
        .querySelectorAll(
          ".sidebar,.side-section,.navigation-area nav,.canvas,.workarea",
        )
        .forEach((el) => el.scrollTo(0, 0));
    });
    await page.screenshot({
      path: path.join(artifacts, `ide-connected-${width}-v04.png`),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const bounds = await page.locator(".ide-host").boundingBox();
    assert.ok(bounds.y < (width === 940 ? 400 : 600), JSON.stringify(bounds));
  }
  await page.getByRole("button", {name:"Connection settings", exact:true}).click();
  await page.getByText('Use your own editor link',{exact:true}).click();
  await page.getByLabel("Local web IDE address", {exact:true}).waitFor();
  await page.getByRole("button", {name:"Connection settings", exact:true}).click();
  await app.evaluate(async ({ webContents }, id) => {
    const wc = webContents.fromId(id);
    const fs = process.getBuiltinModule("node:fs"),
      path = process.getBuiltinModule("node:path");
    fs.writeFileSync(
      path.resolve(".test-artifacts/ide-child-fixture-v04.png"),
      (await wc.capturePage()).toPNG(),
    );
  }, childId);
  await app.evaluate(async ({ webContents, dialog }, id) => {
    dialog.showMessageBoxSync = () => 0;
    await webContents
      .fromId(id)
      .executeJavaScript("code.value='unsaved draft';code.focus();", true);
  }, childId);
  await assert.rejects(
    page.evaluate(() => window.arke.call("ide:close")),
    /The IDE did not close/,
  );
  assert.equal(
    (
      await page.evaluate(
        (id) => window.arke.call("ide:connection", { projectId: id }),
        alpha.id,
      )
    ).status,
    "ready",
  );
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1;
  });
  await page
    .getByRole("button", { name: "Close the IDE connection", exact: true })
    .click();
  await page.locator(".ide-host").waitFor({ state: "hidden" });
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Overview", exact: true })
    .click();
  await page.mouse.move(1, 1);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document
      .querySelectorAll(
        ".sidebar,.side-section,.navigation-area nav,.canvas,.workarea",
      )
      .forEach((el) => el.scrollTo(0, 0));
  });
  await page.screenshot({
    path: path.join(artifacts, "overview-ux-1024-v04.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 940, height: 640 });
  await page.screenshot({ path: path.join(artifacts, "overview-ux-940-v04.png"), fullPage: true });
  assert.deepEqual(errors, []);
  console.log(
    "UX/IDE PASS: classic navigation, project context retention, scoped external IDE request (spawn stub), real isolated WebContentsView+HTTP save, unsaved-close cancel/confirm; fixture is not a real VS Code server",
  );
} finally {
  await app
    .evaluate(({ dialog, BrowserWindow }) => {
      dialog.showMessageBoxSync = () => 1;
      for (const win of BrowserWindow.getAllWindows())
        for (const view of win.contentView.children)
          if (
            view.webContents &&
            view.webContents !== win.webContents &&
            !view.webContents.isDestroyed()
          )
            view.webContents.close({ waitForBeforeUnload: false });
    })
    .catch(() => {});
  await app.close();
  await new Promise((resolve) => fixture.close(resolve));
}
