import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const root = path.resolve(".test-artifacts");
fs.mkdirSync(root, { recursive: true });
const env = {
  ...process.env,
  ARKELAB_DATA_DIR: fs.mkdtempSync(path.join(root, "jira-ui-")),
};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
try {
  const page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(() => {
    globalThis.fixturePosts = 0;
    globalThis.fixtureCreated = false;
    const issue = (key) => ({
      key,
      fields: {
        project: { key: "WEB" },
        summary:
          key === "WEB-7" ? "Existing Jira fixture" : "Create Jira fixture",
        updated: "2026-10-19T12:00:00Z",
        status: {
          id: "2",
          name: "In progress",
          statusCategory: { key: "indeterminate" },
        },
      },
    });
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith("https://fixture.atlassian.net/"))
        throw Error("UI fixture denied network");
      let result;
      if (url.endsWith("/rest/api/3/myself"))
        result = {
          accountId: "fixture-account",
          displayName: "Fixture",
          emailAddress: "fixture@example.invalid",
        };
      else if (url.endsWith("/rest/api/3/project/WEB"))
        result = { id: "42", key: "WEB", name: "Fixture" };
      else if (options.method === "POST") {
        if (!url.endsWith("/rest/api/3/issue"))
          throw Error("Unexpected fixture POST");
        globalThis.fixturePosts++;
        globalThis.fixtureCreated = true;
        result = { key: "WEB-8" };
      } else if (url.includes("/createmeta/WEB/issuetypes/100"))
        result = {
          fields: [
            { fieldId: "summary", required: true },
            { fieldId: "labels", required: false },
          ],
          total: 2,
        };
      else if (url.includes("/createmeta/WEB/issuetypes"))
        result = {
          issueTypes: [{ id: "100", name: "Task", subtask: false }],
          total: 1,
        };
      else if (url.includes("/issue/WEB-7?")) result = issue("WEB-7");
      else if (url.includes("/issue/WEB-8?")) result = issue("WEB-8");
      else if (url.includes("/search/jql?"))
        result = { issues: globalThis.fixtureCreated ? [issue("WEB-8")] : [] };
      else throw Error("Unexpected fixture request");
      return new Response(JSON.stringify(result), {
        status: options.method === "POST" ? 201 : 200,
        headers: { "Content-Type": "application/json" },
      });
    };
  });
  const initial = await page.evaluate(async () => {
    const s = await window.arke.call("state"),
      projectId = s.projects[0].id;
    await window.arke.call("task:add", {
      projectId,
      title: "Link local fixture",
    });
    await window.arke.call("task:add", {
      projectId,
      title: "Create local fixture",
    });
    return window.arke.call("integration:save", {
      projectId,
      type: "jira",
      site: "https://fixture.atlassian.net",
      projectKey: "WEB",
      email: "fixture@example.invalid",
      token: "UI_FIXTURE_ONLY",
    });
  });
  const originalIds = initial.tasks.map((t) => t.id);
  await page.reload();
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Links", exact: true })
    .click();
  await page
    .getByLabel("Local task to link to Jira")
    .selectOption(originalIds[0]);
  await page.getByLabel("Jira key to map").fill("WEB-7");
  await page
    .getByRole("button", { name: "Review the mapping to an existing task" })
    .click();
  await page
    .getByRole("button", { name: "Apply the task mapping I reviewed" })
    .click();
  await page
    .getByLabel("Local task to link to Jira")
    .selectOption(originalIds[1]);
  await page
    .getByRole("button", { name: "Fetch Jira issue types" })
    .click();
  await page.getByLabel("New Jira issue type").selectOption("100");
  await page
    .getByRole("button", { name: "Review the Jira creation plan" })
    .click();
  assert.equal(await app.evaluate(() => globalThis.fixturePosts), 0);
  await page
    .getByText("Board / filter scope and status ownership", { exact: true })
    .click();
  await page.getByLabel("Jira in progress mapping").selectOption("in_review");
  await page
    .getByRole("button", { name: "Save Jira scope and mapping" })
    .click();
  for (const width of [1512, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.mouse.move(1, 1);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelector(".sidebar").scrollTo(0, 0);
    });
    await page.screenshot({
      path: path.join(root, `jira-plan-${width}-v03.png`),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  }
  await page
    .getByRole("button", { name: "Queue the creation I reviewed" })
    .click();
  assert.equal(await app.evaluate(() => globalThis.fixturePosts), 0);
  await page
    .getByRole("button", { name: "Send to Jira", exact: true })
    .click();
  await page.waitForFunction(
    async () =>
      (await window.arke.call("state")).integrations[0].outbox[0].status ===
      "completed",
  );
  const final = await page.evaluate(() => window.arke.call("state"));
  assert.deepEqual(
    final.tasks.map((t) => t.id),
    originalIds,
  );
  assert.equal(final.tasks[1].status, "in_review");
  assert.equal(await app.evaluate(() => globalThis.fixturePosts), 1);
  console.log(
    "Jira UI PASS: scoped mock link/create plan, explicit queue/send, mapping and stable local IDs; no real network or remote issue",
  );
} finally {
  await app.close();
}
