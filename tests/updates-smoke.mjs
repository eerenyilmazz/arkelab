import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const artifacts = path.resolve(".test-artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const root = fs.mkdtempSync(path.join(artifacts, "updates-"));
const env = { ...process.env, ARKELAB_DATA_DIR: path.join(root, "data") };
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
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [root],
    });
    globalThis.arkeMockPosts = 0;
    globalThis.arkeMockStatus = "1";
    globalThis.fetch = async (url, options) => {
      if (url.endsWith("/rest/api/3/myself"))
        return {
          ok: true,
          status: 200,
          json: async () => ({
            accountId: "fixture-account",
            displayName: "Fixture",
            emailAddress: "dev@example.invalid",
          }),
        };
      if (url.endsWith("/rest/api/3/project/WEB"))
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: "42", key: "WEB", name: "Fixture" }),
        };
      if (!url.startsWith("https://test.atlassian.net/rest/api/3/issue/WEB-1"))
        throw Error("Unexpected mock request");
      if (options.method === "POST") {
        globalThis.arkeMockPosts++;
        globalThis.arkeMockStatus = "2";
        return { ok: true, status: 204 };
      }
      return {
        ok: true,
        status: 200,
        json: async () =>
          url.includes("/transitions")
            ? {
                transitions: [
                  {
                    id: "21",
                    name: "Start",
                    to: { id: "2", name: "In progress" },
                    fields: {},
                  },
                ],
              }
            : {
                key: "WEB-1",
                fields: {
                  project: { key: "WEB" },
                  summary: "Verify the queue UI",
                  updated: "2026-10-19T12:00:00Z",
                  status: { id: globalThis.arkeMockStatus, name: "To do" },
                },
              },
      };
    };
  }, root);
  await page.evaluate(() =>
    window.arke.call("template:create", { name: "update-demo" }),
  );
  const state = await page.evaluate(() => window.arke.call("state"));
  const p = state.projects.find((p) => p.name === "update-demo");
  assert.ok(p);
  await page.evaluate(async (projectId) => {
    const file = await window.arke.call("file:read", {
      projectId,
      path: "index.html",
    });
    await window.arke.call("file:write", {
      projectId,
      path: "index.html",
      content: file.content.replace("<main>", '<main class="personal">'),
      hash: file.hash,
    });
  }, p.id);
  await page.reload();
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await page
    .locator(".project-link")
    .filter({ hasText: "update-demo" })
    .click();
  const nav = (name) =>
    page.getByRole("navigation").getByRole("button", { name, exact: true });
  await nav("Templates").click();
  await page.getByText('Ready-made examples and advanced operations',{exact:true}).click();
  await page.getByRole('button',{name:'Open advanced package management',exact:true}).click();
  // Existing-project operations are a tab alongside starter templates.
  await page.getByRole("button", { name: "Package for an existing project" }).click();
  await page
    .getByRole("button", { name: "Prepare a three-way update plan" })
    .click();
  await page
    .getByRole("button", { name: "Apply the update I reviewed" })
    .waitFor();
  await page
    .getByText("Compare base, local and new version")
    .first()
    .click();
  await page
    .getByLabel("Conflict resolution · index.html", { exact: true })
    .selectOption("manual");
  await page
    .getByLabel("Merged content · index.html", { exact: true })
    .focus();
  await page
    .locator(".template-updates")
    .screenshot({
      path: path.join(artifacts, "template-update-manual-v021.png"),
    });
  await page
    .getByLabel("Conflict resolution · index.html", { exact: true })
    .selectOption("local");
  await page
    .getByRole("heading", { name: "Update the template version" })
    .scrollIntoViewIfNeeded();
  await page
    .locator(".template-updates")
    .screenshot({ path: path.join(artifacts, "template-update-v021.png") });
  await page
    .getByRole("button", { name: "Apply the update I reviewed" })
    .click();
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("state")).templateUpdates?.some(
        (r) => r.projectId === id && r.status === "applied",
      ),
    p.id,
  );
  await page.getByRole("button", { name: "Review the rollback plan" }).click();
  await page
    .getByRole("button", { name: "Apply the rollback I reviewed" })
    .click();
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("state")).templateUpdates?.some(
        (r) => r.projectId === id && r.status === "rolled-back",
      ),
    p.id,
  );
  await page.evaluate(
    (projectId) =>
      window.arke.call("integration:save", {
        projectId,
        type: "jira",
        site: "https://test.atlassian.net",
        email: "dev@example.invalid",
        projectKey: "WEB",
        token: "LOCAL_MOCK_ONLY",
      }),
    p.id,
  );
  await page.reload();
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await page
    .locator(".project-link")
    .filter({ hasText: "update-demo" })
    .click();
  await nav("Links").click();
  await page.getByLabel("Jira task", { exact: true }).fill("WEB-1");
  await page.getByRole("button", { name: "Fetch transitions" }).click();
  await page.getByLabel("Target status", { exact: true }).selectOption("21");
  await page.getByRole("button", { name: "Queue", exact: true }).click();
  await page.getByRole("button", { name: "Send to Jira" }).waitFor();
  for (const width of [1512, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    await page
      .getByRole("heading", { name: "Status change", exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(artifacts, `jira-queue-${width}-v021.png`),
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  }
  await page.getByRole("button", { name: "Send to Jira" }).click();
  await page.waitForFunction(
    async (id) =>
      (await window.arke.call("state")).integrations.find(
        (c) => c.projectId === id,
      )?.outbox?.[0]?.status === "completed",
    p.id,
  );
  assert.equal(await app.evaluate(() => globalThis.arkeMockPosts), 1);
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log(
    "Updates UI smoke PASS: real template merge/apply/rollback, Jira plan/queue/mock dispatch, 1512/1024 widths; no real remote writes",
  );
} finally {
  await app.close();
}
