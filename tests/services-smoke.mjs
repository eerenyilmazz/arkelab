import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";
const artifacts = path.resolve(".test-artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const root = fs.mkdtempSync(path.join(artifacts, "services-")),
  project = path.join(root, "service-ui");
fs.mkdirSync(project);
fs.writeFileSync(
  path.join(project, "package.json"),
  JSON.stringify({ name: "service-ui", scripts: { dev: "node server.cjs" } }),
);
fs.writeFileSync(
  path.join(project, "server.cjs"),
  `require('node:http').createServer((req,res)=>{if(req.url==='/api')return res.end('ARKE_HTTP_ACTUAL');res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><body><h1>ARKE_PREVIEW_ACTUAL</h1><script>document.body.dataset.runtime="running"</script></body></html>')}).listen(Number(process.env.PORT),'127.0.0.1',()=>console.log('UI_SERVICE_READY_Zürich'));`,
);
const probe = net.createServer();
await new Promise((r) => probe.listen(0, "127.0.0.1", r));
const port = probe.address().port;
await new Promise((r) => probe.close(r));
const env = { ...process.env, ARKELAB_DATA_DIR: path.join(root, "data") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  ...(process.env.ARKE_PACKAGED_EXE
    ? { executablePath: path.resolve(process.env.ARKE_PACKAGED_EXE) }
    : { args: ["."] }),
  env,
});
if (process.env.ARKE_DEBUG_TEST) {
  app.process().stderr.on("data", (data) => process.stderr.write(data));
  app.process().stdout.on("data", (data) => process.stdout.write(data));
}
let serviceId, projectId;
try {
  const page = await app.firstWindow();
  installStateWait(page);
  const capture = async name => {
    await page.mouse.move(1, 1);
    await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('.sidebar,.side-section,.navigation-area nav,.canvas,.workarea').forEach(el => el.scrollTo(0, 0)); });
    await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
  };
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(({ dialog }, project) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [project],
    });
  }, project);
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  const initial = await page.evaluate(() => window.arke.call("state"));
  projectId = initial.projects.find((p) => p.path === project).id;
  await page.locator(".project-link").filter({ hasText: "service-ui" }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Development servers", exact: true })
    .click();
  await page.getByRole("heading", { name: "Run services" }).waitFor();
  await capture("services-empty-v03.png");
  await page.getByRole("button", { name: "Scan project scripts" }).click();
  await page.getByLabel("Service script", { exact: true }).selectOption("dev");
  await page.getByLabel("Service port", { exact: true }).fill(String(port));
  await page.getByRole("button", { name: "Review the launch plan" }).click();
  await page
    .getByRole("button", { name: "Start the service I reviewed" })
    .click();
  if (process.env.ARKE_DEBUG_TEST) console.log("UI start clicked");
  await page.waitForFunction(
    async (projectId) =>
      (
        await window.arke.call("service:list", { projectId })
      )[0]?.output.includes("UI_SERVICE_READY_Zürich"),
    projectId,
  );
  serviceId = await page.evaluate(
    async (projectId) =>
      (await window.arke.call("service:list", { projectId }))[0].id,
    projectId,
  );
  await page
    .locator(".service-record")
    .getByText("Show recent logs", { exact: true })
    .click();
  await page.getByText("Local API request", { exact: true }).click();
  await page.getByLabel("API path", { exact: true }).fill("/api");
  await page
    .getByRole("button", { name: "Send request", exact: true })
    .click();
  await page.getByText("ARKE_HTTP_ACTUAL", { exact: true }).waitFor();
  await page
    .getByText("Live local browser preview", { exact: true })
    .click();
  const newWindow = app.waitForEvent("window");
  await page
    .getByRole("button", { name: "Open local preview with JavaScript" })
    .click();
  const preview = await newWindow;
  await preview.getByRole("heading", { name: "ARKE_PREVIEW_ACTUAL" }).waitFor();
  assert.equal(
    await preview.evaluate(() => document.body.dataset.runtime),
    "running",
  );
  assert.deepEqual(
    await preview.evaluate(() => [typeof window.arke, typeof require]),
    ["undefined", "undefined"],
  );
  const blocked = preview.waitForEvent("requestfailed", {
    predicate: (request) => request.url() === "http://127.0.0.1:1/",
  });
  await preview.evaluate(() => fetch("http://127.0.0.1:1/").catch(() => null));
  assert.match((await blocked).failure().errorText, /BLOCKED_BY_CLIENT/);
  assert.equal(
    await preview.evaluate(() => window.open("https://example.com") === null),
    true,
  );
  await preview.screenshot({
    path: path.join(artifacts, "local-live-preview-v03.png"),
  });
  await page
    .getByRole("button", { name: /save the image as PNG to the project/ })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Saved: arkelab-feedback-" })
    .waitFor();
  const captured = fs
    .readdirSync(project)
    .find((f) => /^arkelab-feedback-.*\.png$/.test(f));
  assert.ok(captured);
  assert.equal(
    fs.readFileSync(path.join(project, captured)).subarray(1, 4).toString(),
    "PNG",
  );
  await preview.close();
  await page.getByLabel("Service limit", { exact: true }).fill("1");
  await page.getByLabel("Recipe / build limit", { exact: true }).fill("1");
  await page.getByLabel("Agent terminal limit", { exact: true }).fill("1");
  await page
    .getByRole("button", { name: "Save limits", exact: true })
    .click();
  await page.waitForFunction(
    async () =>
      (await window.arke.call("state")).preferences.resourceLimits
        .maxServices === 1,
  );
  for (const width of [1512, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    await capture(`services-active-${width}-v03.png`);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  }
  await page.getByLabel("API method", { exact: true }).selectOption("POST");
  await page
    .getByLabel("API JSON body", { exact: true })
    .fill('{"smoke":"local only"}');
  await page.getByLabel("API JSON body", { exact: true }).focus();
  await capture("services-api-post-v03.png");
  await assert.rejects(
    page.evaluate(() => window.arke.call("profile:switch", { id: "default" })),
    /services/,
  );
  await page
    .getByRole("button", { name: "Stop the process tree", exact: true })
    .click();
  await page.waitForFunction(
    async (projectId) =>
      (await window.arke.call("service:list", { projectId }))[0]?.status ===
      "stopped",
    projectId,
  );
  // Start another real server and verify normal application exit closes its port.
  const plan = await page.evaluate(
    ({ projectId, port }) =>
      window.arke.call("service:plan", { projectId, script: "dev", port }),
    { projectId, port },
  );
  await page.evaluate(
    (plan) =>
      window.arke.call("service:start", { id: plan.id, hash: plan.hash }),
    plan,
  );
  await page.waitForFunction(
    async (projectId) =>
      (await window.arke.call("service:list", { projectId }))
        .at(-1)
        ?.output.includes("UI_SERVICE_READY_Zürich"),
    projectId,
  );
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log(
    "Services UI smoke PASS: script plan, real HTTP/logs, local API, limits, profile-switch guard, stop; closing app now",
  );
} finally {
  await app.close();
}
const records = JSON.parse(
  fs.readFileSync(path.join(root, "data", "state.json"), "utf8"),
).localServices;
assert.ok(
  records.every((r) => r.status === "stopped" || r.status === "exited"),
);
console.log("Services normal shutdown PASS: all managed records stopped");
