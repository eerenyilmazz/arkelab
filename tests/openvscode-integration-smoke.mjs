// Opt-in: manual server proof or ARKE_MANAGED_IDE=1 for real one-click download/start in owned fixtures.
import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { killTree } = createRequire(import.meta.url)(
  "../electron/process-utils.cjs",
);
if (!process.env.ARKE_REAL_IDE_PROOF && !process.env.ARKE_MANAGED_IDE)
  throw Error(
    "ARKE_REAL_IDE_PROOF required; run only with a temporary IDE/project record that belongs to you.",
  );
const proof = process.env.ARKE_MANAGED_IDE
    ? (() => {
        const folder = fs.mkdtempSync(
          path.resolve(".test-artifacts/managed-project-"),
        );
        fs.writeFileSync(
          path.join(folder, "README.md"),
          "# Managed IDE fixture\n",
        );
        return { folder };
      })()
    : JSON.parse(fs.readFileSync(process.env.ARKE_REAL_IDE_PROOF, "utf8")),
  artifacts = path.resolve(".test-artifacts");
assert.ok(path.resolve(proof.folder).startsWith(artifacts + path.sep));
const env = {
  ...process.env,
  ARKELAB_DATA_DIR: fs.mkdtempSync(path.join(artifacts, "real-ide-ui-")),
};
delete env.ELECTRON_RUN_AS_NODE;
if (process.env.ARKE_MANAGED_CACHE) {
  fs.mkdirSync(path.join(env.ARKELAB_DATA_DIR, "managed-ide"), {
    recursive: true,
  });
  fs.copyFileSync(
    path.resolve(process.env.ARKE_MANAGED_CACHE),
    path.join(env.ARKELAB_DATA_DIR, "managed-ide/openvscode-1.109.5.tar.gz"),
  );
}
const app = await electron.launch({
  ...(process.env.ARKE_PACKAGED_EXE
    ? { executablePath: path.resolve(process.env.ARKE_PACKAGED_EXE) }
    : { args: ["."] }),
  env,
});
let childId;
const js = (code) =>
  app.evaluate(
    async ({ webContents }, { id, code }) =>
      webContents.fromId(id).executeJavaScript(code, true),
    { id: childId, code },
  );
const key = (keyCode) =>
  app.evaluate(
    ({ webContents }, { id, keyCode }) => {
      const wc = webContents.fromId(id);
      wc.focus();
      wc.sendInputEvent({ type: "keyDown", keyCode, modifiers: ["control"] });
      wc.sendInputEvent({ type: "keyUp", keyCode, modifiers: ["control"] });
    },
    { id: childId, keyCode },
  );
const wait = async (fn, label) => {
  const end = Date.now() + 45000;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw Error("Real IDE timeout: " + label);
};
try {
  const page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, proof.folder);
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  const state = await page.evaluate(() => window.arke.call("state")),
    project = state.projects.find((p) => p.path === proof.folder);
  assert.ok(project);
  await page
    .getByLabel("Active project", { exact: true })
    .selectOption(project.id);
  if (process.env.ARKE_MANAGED_IDE) {
    await page.getByRole("button", { name: "Open editor", exact: true }).click();
  } else {
    await page
      .getByLabel("Active project", { exact: true })
      .selectOption(project.id);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "IDE", exact: true })
      .click();
    await page
      .getByText("Use your own editor link", { exact: true })
      .click();
    await page
      .getByLabel("Local web IDE address", { exact: true })
      .fill(proof.endpoint);
    await page
      .getByRole("button", { name: "Save and connect", exact: true })
      .click();
  }
  await page.locator(".ide-host").waitFor({ timeout: 240000 });
  await page.locator(".ide-host").scrollIntoViewIfNeeded();
  childId = await app.evaluate(
    ({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children.find(
        (v) =>
          v.webContents &&
          v.webContents !== BrowserWindow.getAllWindows()[0].webContents,
      )?.webContents.id,
  );
  assert.ok(childId);
  await wait(
    () => js("!!document.querySelector('.monaco-workbench')"),
    "workbench",
  );
  assert.equal(await js("typeof window.arke"), "undefined");
  assert.equal(await js("typeof require"), "undefined");
  if (process.env.ARKE_MANAGED_IDE) {
    await wait(
      () =>
        js(
          "Array.from(document.querySelectorAll('button,[role=button],a.monaco-button')).some(b=>b.textContent.includes(\"No, I don't trust\"))",
        ),
      "workspace trust choice",
    );
    await js(
      "Array.from(document.querySelectorAll('button,[role=button],a.monaco-button')).find(b=>b.textContent.includes(\"No, I don't trust\")).click()",
    );
  }
  await key("P");
  await app.evaluate(
    async ({ webContents }, id) =>
      webContents.fromId(id).insertText("README.md"),
    childId,
  );
  await wait(
    () =>
      js(
        "Array.from(document.querySelectorAll('.quick-input-list .monaco-list-row')).some(el=>el.textContent.includes('README.md'))",
      ),
    "quick open README",
  );
  await app.evaluate(({ webContents }, id) => {
    const wc = webContents.fromId(id);
    wc.sendInputEvent({ type: "keyDown", keyCode: "Return" });
    wc.sendInputEvent({ type: "keyUp", keyCode: "Return" });
  }, childId);
  await wait(
    () =>
      js(
        "!!document.querySelector('.part.editor .monaco-editor .native-edit-context,.part.editor .monaco-editor textarea.inputarea')",
      ),
    "real file editor",
  );
  await js(
    "document.querySelector('.part.editor .monaco-editor .native-edit-context,.part.editor .monaco-editor textarea.inputarea').focus()",
  );
  await key("A");
  const text = `# ARKELAB_REAL_OPENVSCODE_SAVE_${Date.now()}\nUnicode: Zürich ñandú\n`;
  await app.evaluate(
    async ({ webContents }, { id, text }) =>
      webContents.fromId(id).insertText(text),
    { id: childId, text },
  );
  await key("S");
  await wait(
    async () =>
      fs.readFileSync(path.join(proof.folder, "README.md"), "utf8") === text,
    "server-backed filesystem save",
  );
  await app.evaluate(async ({ webContents }, id) => {
    const fs = process.getBuiltinModule("node:fs"),
      path = process.getBuiltinModule("node:path");
    fs.writeFileSync(
      path.resolve(".test-artifacts/openvscode-real-editor-v04.png"),
      (await webContents.fromId(id).capturePage()).toPNG(),
    );
  }, childId);
  await app.evaluate(async ({ desktopCapturer, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0],
      sources = await desktopCapturer.getSources({
        types: ["window"],
        thumbnailSize: { width: 1600, height: 1100 },
        fetchWindowIcons: false,
      }),
      own = sources.find((source) => source.id === win.getMediaSourceId());
    if (!own) throw Error("Owned application capture unavailable");
    const fs = process.getBuiltinModule("node:fs"),
      path = process.getBuiltinModule("node:path");
    fs.writeFileSync(
      path.resolve(".test-artifacts/openvscode-native-window-v04.png"),
      own.thumbnail.toPNG(),
    );
  });
  console.log(
    "Real OpenVSCode PASS: embedded VS Code OSS workbench, Ctrl+P README, real Monaco editing/Unicode/Ctrl+S persisted through WSL to owned fixture; no app bridge or renderer Node access",
  );
  if (process.env.ARKE_MANAGED_IDE) {
    const endpoint = await app.evaluate(
      ({ webContents }, id) => webContents.fromId(id).getURL(),
      childId,
    );
    const origin = new URL(endpoint).origin;
    const unauthenticated = await fetch(origin);
    assert.equal(unauthenticated.status, 403);
    await unauthenticated.body?.cancel();
    const state = await page.evaluate(() => window.arke.call("state"));
    assert.ok(!JSON.stringify(state).includes("tkn="));
    const cookies = await app.evaluate(
      async ({ webContents }, id) =>
        webContents.fromId(id).session.cookies.get({}),
      childId,
    );
    assert.ok(cookies.some((cookie) => /^[a-f0-9]{64}$/.test(cookie.value)));
    for (const cookie of cookies)
      if (/^[a-f0-9]{64}$/.test(cookie.value))
        assert.ok(!JSON.stringify(state).includes(cookie.value));
    await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1;});
    await page
      .getByRole("button", { name: "Close the IDE connection", exact: true })
      .click();
    await page
      .locator(".ide-host")
      .waitFor({ state: "hidden", timeout: 15000 });
    await wait(async () => {
      try {
        await fetch(origin, { signal: AbortSignal.timeout(1000) });
        return false;
      } catch {
        return true;
      }
    }, "managed server stopped");
    console.log(
      "Managed IDE PASS: one-click prepare/start, token protection, no token in state, normal disconnect stops owned server",
    );
    // A second open uses the same verified archive/runtime and persisted editor state.
    await page.locator('.page-heading').getByRole('button',{name:'Open editor',exact:true}).click();
    await page.locator('.ide-host').waitFor({timeout:30000});
    const reopened=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents&&v.webContents!==BrowserWindow.getAllWindows()[0].webContents)?.webContents.id);
    const reopenedUrl=await app.evaluate(({webContents},id)=>webContents.fromId(id).getURL(),reopened);
    await killTree(app.process().pid);
    await wait(async()=>{try{await fetch(new URL(reopenedUrl).origin,{signal:AbortSignal.timeout(1000)});return false;}catch{return true;}},'server stopped after owner crash');
    console.log('Managed IDE PASS: cached reopen and owner-crash cleanup');
  }
} catch (error) {
  console.error(error.message);
  if (childId)
    console.error(
      await js(
        "JSON.stringify({text:document.body.innerText.slice(0,2000),editables:Array.from(document.querySelectorAll('.monaco-editor textarea,.monaco-editor [contenteditable]')).map(e=>({tag:e.tagName,cls:e.className}))})",
      ).catch(() => ""),
    );
  throw error;
} finally {
  await app
    .evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1;
    })
    .catch(() => {});
  let finished = false;
  await Promise.race([
    app
      .close()
      .then(() => {
        finished = true;
      })
      .catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);
  if (!finished) await killTree(app.process().pid);
}
