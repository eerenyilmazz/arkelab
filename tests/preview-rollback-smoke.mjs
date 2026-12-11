import { _electron as electron, chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";
const root = path.resolve(".test-artifacts");
fs.mkdirSync(root, { recursive: true });
const folder = fs.mkdtempSync(path.join(root, "preview-rollback-")),
  data = path.join(folder, "personal"),
  project = path.join(folder, "source");
fs.mkdirSync(data);
fs.mkdirSync(project);
const oldExe = path.resolve("release/v0.2.2/win-unpacked/ArkeLab Dev.exe"),
  newExe = path.resolve(
    process.env.ARKE_PACKAGED_EXE ||
      "release/v0.3.0/win-unpacked/ArkeLab Dev.exe",
  );
const original = {
  schema: 2,
  studios: [{ id: "arke", name: "ArkeLab" }],
  workspaces: [{ id: "development", studioId: "arke", name: "Development" }],
  projects: [
    {
      id: "fixture-project",
      name: "Personal fixture",
      path: project,
      workspaceId: "development",
    },
  ],
  tasks: [
    {
      id: "preserved-task",
      projectId: "fixture-project",
      title: "Preserved personal task",
      status: "planned",
    },
  ],
  sessions: [],
};
fs.writeFileSync(path.join(data, "state.json"), JSON.stringify(original));
const probe = net.createServer();
await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const env = { ...process.env, ARKELAB_DATA_DIR: data };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: newExe, env });
let cdp;
try {
  const page = await app.firstWindow();
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  const current = await page.evaluate(() => window.arke.call("state"));
  assert.equal(current.schema, 3);
  assert.equal(current.tasks[0].id, "preserved-task");
  const backupFile = path.join(data, "state.json.pre-v3.json"),
    backup = fs.readFileSync(backupFile, "utf8");
  assert.deepEqual(JSON.parse(backup), original);
  await app.evaluate(({ app }, port) => {
    const localRequire = process
      .getBuiltinModule("node:module")
      .createRequire(
        process
          .getBuiltinModule("node:path")
          .join(app.getAppPath(), "electron", "main.cjs"),
      );
    const { DevelopmentReleases } = localRequire("./development-releases.cjs"),
      start = DevelopmentReleases.prototype.start;
    DevelopmentReleases.prototype.start = function (...args) {
      this.launch = (exe, argv, options) => {
        globalThis.fixturePreviewExited = false;
        globalThis.fixturePreviewStderr = "";
        options = { ...options, stdio: ["ignore", "pipe", "pipe"] };
        const child = localRequire("node:child_process").spawn(
          exe,
          [...argv, "--remote-debugging-port=" + port],
          options,
        );
        globalThis.fixturePreviewChild = child;
        child.stderr.on("data", (data) => {
          globalThis.fixturePreviewStderr = (
            globalThis.fixturePreviewStderr + data
          ).slice(-8000);
        });
        child.once("exit", () => {
          globalThis.fixturePreviewExited = true;
        });
        return child;
      };
      return start.apply(this, args);
    };
  }, port);
  const register = async (exe, label) => {
    await app.evaluate(({ dialog }, exe) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [exe],
      });
    }, exe);
    const result = await page.evaluate(
      (label) => window.arke.call("dev:register", { label }),
      label,
    );
    return result.builds.at(-1);
  };
  const connect = async () => {
    let error;
    for (let i = 0; i < 100; i++) {
      try {
        const targets = await (
          await fetch("http://127.0.0.1:" + port + "/json/list")
        ).json();
        if (
          !targets.some(
            (t) => t.type === "page" && t.url.includes("index.html"),
          )
        )
          throw Error("Preview document not ready");
        return await chromium.connectOverCDP("http://127.0.0.1:" + port);
      } catch (e) {
        error = e;
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
    throw error;
  };
  const closePreview = async (preview) => {
    await preview.evaluate(() => window.close()).catch(() => {});
    await cdp.close().catch(() => {});
    cdp = null;
    for (
      let i = 0;
      i < 50 && !(await app.evaluate(() => globalThis.fixturePreviewExited));
      i++
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(
      await app.evaluate(() => globalThis.fixturePreviewExited),
      true,
      "owned preview exits normally",
    );
  };
  const old = await register(oldExe, "0.2.2 rollback fixture");
  await page.evaluate(
    (id) => window.arke.call("dev:seed-migration", { id }),
    old.id,
  );
  await page.evaluate((id) => window.arke.call("dev:launch", { id }), old.id);
  cdp = await connect();
  let preview =
    cdp.contexts()[0].pages()[0] ||
    (await cdp.contexts()[0].waitForEvent("page"));
  await preview
    .getByRole("heading", { name: "Continue production from here." })
    .waitFor();
  const oldState = await preview.evaluate(() => window.arke.call("state"));
  assert.equal(oldState.schema, 2);
  assert.equal(oldState.tasks[0].id, "preserved-task");
  await preview.evaluate(() =>
    window.arke.call("task:move", { id: "preserved-task", status: "running" }),
  );
  await preview.screenshot({
    path: path.join(root, "rollback-old-version-v03.png"),
  });
  await closePreview(preview);
  await page.evaluate(
    (id) =>
      window.arke.call("dev:review", {
        id,
        values: {
          tested: true,
          reviewed: true,
          note: "Actual old packaged UI opened with schema 2 copy; own task mutation preserved separately",
        },
      }),
    old.id,
  );
  await page.evaluate((id) => window.arke.call("dev:select", { id }), old.id);
  const next = await register(newExe, "0.3.0 separate preview fixture");
  await page.evaluate((id) => window.arke.call("dev:launch", { id }), next.id);
  cdp = await connect();
  preview =
    cdp.contexts()[0].pages()[0] ||
    (await cdp.contexts()[0].waitForEvent("page"));
  await preview
    .getByRole("heading", { name: "Continue production from here." })
    .waitFor();
  const nextState = await preview.evaluate(() => window.arke.call("state"));
  assert.equal(nextState.schema, 3);
  assert.equal(nextState.tasks.length, 0);
  assert.ok(nextState.previewLabel.includes("0.3.0"));
  await preview.screenshot({
    path: path.join(root, "preview-new-version-v03.png"),
  });
  await closePreview(preview);
  await page.evaluate(
    (id) =>
      window.arke.call("dev:review", {
        id,
        values: {
          tested: true,
          reviewed: true,
          note: "Actual new packaged UI opened with separate fresh schema 3 data",
        },
      }),
    next.id,
  );
  await page.evaluate((id) => window.arke.call("dev:select", { id }), next.id);
  const rolled = await page.evaluate(() => window.arke.call("dev:rollback"));
  assert.equal(rolled.selectedId, old.id);
  assert.equal(
    (await page.evaluate(() => window.arke.call("state"))).tasks[0].status,
    "todo",
  );
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(old.dataDir, "state.json"), "utf8"))
      .tasks[0].status,
    "running",
  );
  assert.equal(fs.readFileSync(backupFile, "utf8"), backup);
  console.log(
    "Packaged preview/rollback PASS: real 0.2.2 and 0.3.0 launches, separate schema/data, preserved migration backup, reviewed selection/rollback, normal owned process shutdown; no models/remote writes",
  );
} catch (error) {
  console.error(
    await app
      .evaluate(() => ({
        exited: globalThis.fixturePreviewExited,
        stderr: globalThis.fixturePreviewStderr,
      }))
      .catch(() => ({})),
  );
  throw error;
} finally {
  await cdp?.close().catch(() => {});
  await app
    .evaluate(() => {
      const child = globalThis.fixturePreviewChild;
      if (child && child.exitCode === null && child.signalCode === null)
        child.kill();
    })
    .catch(() => {});
  await app.close();
}
