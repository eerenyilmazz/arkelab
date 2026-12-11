import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import servicesModule from "../electron/services.cjs";
import gatewayModule from "../electron/mobile-gateway.cjs";

test("removing a project with tasks unregisters it and linking the same folder restores its records", t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "arke-remove-project-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "state.json");
  const folder = path.join(directory, "source");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "README.md"), "project files");
  const services = new servicesModule.Services(file);
  const { id } = services.addProject(folder);
  services.addTask(id, "Local task");
  services.data.tasks.push({ id: "jira-task", title: "Jira task", projectId: id, source: "jira" });
  services.data.integrations.push({ id: "jira-link", projectId: id, type: "jira" });
  services.data.sessions.push({ id: "own-terminal", projectId: id, status: "running" });
  assert.throws(() => services.removeProject(id), /open terminal/);
  services.data.sessions[0].status = "exited";
  services.data.sessions.push({ id: "other-terminal", projectId: "other", status: "running" });
  const taskIds = services.data.tasks.map(task => task.id);

  services.removeProject(id);
  assert.deepEqual(services.visibleProjects(), []);
  assert.deepEqual(services.data.tasks, []);
  assert.deepEqual(services.data.integrations, []);
  assert.equal(services.data.sessions[0].id, "other-terminal");
  assert.equal(fs.readFileSync(path.join(folder, "README.md"), "utf8"), "project files");

  const reopened = new servicesModule.Services(file);
  assert.equal(reopened.addProject(folder).id, id);
  assert.deepEqual(reopened.data.tasks.map(task => task.id), taskIds);
  assert.equal(reopened.data.integrations[0].id, "jira-link");
});

test("mobile project removal needs the paired device's start permission and a visible project", async () => {
  const calls = [];
  const services = { data: { projects: [{ id: "shown" }, { id: "hidden", mobileAccess: false }] } };
  const gateway = new gatewayModule.MobileGateway({
    authenticate: (_services, id, _token, capability) => {
      assert.equal(capability, "start");
      if (id !== "trusted") throw Error("No permission");
      return { capabilities: ["start"] };
    },
  }, { removeProject: async (_profile, { projectId }) => { calls.push(projectId); return { removed: true }; } });
  const remove = (deviceId, projectId) => gateway.request(services, "profile", { deviceId }, "project.remove", { projectId });
  await assert.rejects(remove("untrusted", "shown"), /No permission/);
  await assert.rejects(remove("trusted", "hidden"), /not found/);
  assert.deepEqual(await remove("trusted", "shown"), { removed: true });
  assert.deepEqual(calls, ["shown"]);
});

test("mobile Jira only reads types or creates issues for a visible project with the right capability", async () => {
  const calls = [];
  const services = { data: { projects: [{ id: "shown" }, { id: "hidden", mobileAccess: false }] } };
  const gateway = new gatewayModule.MobileGateway({
    authenticate: (_services, id, _token, required) => {
      if (required === "start" && id === "reader") throw Error("No permission");
      return { capabilities: ["read", "start"] };
    },
  }, {
    jiraWrite: async (_profile, args, action) => { calls.push([action, args.projectId]); return { ok: true }; },
  });
  const request = (action, projectId, deviceId) => gateway.request(services, "profile", { deviceId }, action, { projectId });
  await assert.rejects(request("jira.create", "shown", "reader"), /No permission/);
  await assert.rejects(request("jira.create", "hidden", "writer"), /not found/);
  await request("jira.types", "shown", "reader");
  await request("jira.create", "shown", "writer");
  assert.deepEqual(calls, [["jira.types", "shown"], ["jira.create", "shown"]]);
});
