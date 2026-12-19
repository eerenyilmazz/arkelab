// Drives the refactored services through the real Electron IPC (window.arke.call) on a seeded project.
import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { installStateWait } from "./wait-state.mjs";
import { launchOptions } from "./smoke-helpers.mjs";

const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const { columns } = require("../electron/task-board.cjs");

const artifacts = path.resolve(".test-artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const root = fs.mkdtempSync(path.join(artifacts, "app-services-"));
const source = path.join(root, "project");
const data = path.join(root, "data");
fs.mkdirSync(source);
fs.writeFileSync(path.join(source, "index.html"), "<!doctype html><html><body><main>hello smoke</main></body></html>\n");
fs.writeFileSync(path.join(source, "package.json"), JSON.stringify({ name: "smoke-fixture", scripts: { test: "node -e 0" } }, null, 2) + "\n");
const git = (...args) => execFileSync("git", ["-c", "user.email=t@example.test", "-c", "user.name=T", ...args], { cwd: source, stdio: "pipe" });
git("init", "-q", "-b", "main");
git("add", ".");
git("commit", "-qm", "fixture");
const seeded = new Services(path.join(data, "state.json"));
const projectId = seeded.addProject(source).id;
seeded.save();

const env = { ...process.env, ARKELAB_DATA_DIR: data };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch(launchOptions(env));
const errors = [];
try {
  const page = await app.firstWindow();
  installStateWait(page);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.locator(".app").waitFor();
  const call = (action, args) => page.evaluate(([a, b]) => window.arke.call(a, b), [action, args]);
  const state = () => call("state");
  assert.ok((await state()).projects.some((p) => p.id === projectId), "the seeded project is loaded");

  await call("layout:save", { values: { dock: "bottom" } });
  assert.equal((await state()).preferences.layouts.default.dock, "bottom", "layout saved");

  await call("project:presentation", { projectId, values: { phase: "Smoke", nextStep: "Ship", blockers: "", color: "#336699", columns: Object.fromEntries(columns.map((k, i) => [k, "Column " + i])) } });
  assert.equal((await state()).projects.find((p) => p.id === projectId).presentation.phase, "Smoke", "presentation saved");

  await call("decision:save", { projectId, values: { title: "Smoke decision", content: "Recorded by the smoke test." } });
  assert.ok(fs.readdirSync(source).some((f) => f.startsWith("arkelab-decision-")), "decision file written");

  const feature = await call("feature:plan", { projectId, type: "html-lang-en" });
  await call("feature:apply", { id: feature.id, hash: feature.hash });
  assert.match(fs.readFileSync(path.join(source, "index.html"), "utf8"), /<html lang="en">/, "feature package applied");

  const definition = await call("definition:plan", { projectId, values: { commands: { test: "test" }, doneCriteria: "Smoke done", taskSource: "local", documents: [], paths: [] } });
  await call("files:apply", { id: definition.id, hash: definition.hash });
  assert.equal(JSON.parse(fs.readFileSync(path.join(source, "arkelab.project.json"), "utf8")).doneCriteria, "Smoke done", "definition written through a file plan");
  assert.equal((await call("definition:read", { projectId })).definition.taskSource, "local");

  const summary = await call("git:summary", { projectId });
  assert.equal(summary.repository, true);
  assert.equal(summary.branch, "main");
  assert.match(await call("git:file-diff", { projectId, path: "index.html", staged: false }), /lang="en"/, "git diff of the changed file");

  await call("task:add", { projectId, title: "Smoke task" });
  const task = (await state()).tasks.find((t) => t.projectId === projectId && t.title === "Smoke task");
  assert.ok(task, "task created");
  const links = await call("task:git-links", { projectId });
  assert.equal(links.repository, true, "task git links read the repository");
  await call("handoff", { projectId, taskId: task.id });
  assert.ok(fs.readdirSync(source).some((f) => f.startsWith("arkelab-handoff-" + task.id)), "handoff written");

  const cleanup = await call("storage:plan", { days: 30, types: ["runs"] });
  await call("storage:apply", { id: cleanup.id, hash: cleanup.hash });
  await call("records:clear", { type: "usage" });
  assert.equal((await state()).usage.length, 0);
  const search = await call("scope:search", { scope: { type: "project", id: projectId }, query: "hello smoke" });
  assert.ok(Array.isArray(search.results), "scope search answered");

  assert.deepEqual(errors, [], "no renderer errors");
  console.log("PASS: layout, presentation, decision, feature package, definition + file plan, git view, task links, handoff, storage, history and search work through IPC");
} finally {
  try { app.process()?.kill("SIGKILL"); } catch {}
}
