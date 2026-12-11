import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
const { Profiles } = require("../electron/profiles.cjs");
const wait = async (predicate, ms = 10000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error("Condition did not become true");
};
async function freePort() {
  const server = net.createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  return port;
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-service-"));
  const folder = path.join(root, "project");
  fs.mkdirSync(folder);
  fs.writeFileSync(
    path.join(folder, "package.json"),
    JSON.stringify({
      name: "service-fixture",
      scripts: {
        predev: "node -e \"console.log('PREDEV_ACTUAL')\"",
        dev: "node server.cjs",
        other: "node server.cjs",
      },
    }),
  );
  fs.writeFileSync(
    path.join(folder, "server.cjs"),
    `const fs=require('node:fs'), http=require('node:http'), {spawn}=require('node:child_process');
const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
fs.writeFileSync('descendant.pid',String(child.pid));
const server=http.createServer((req,res)=>{if(req.url==='/redirect'){res.writeHead(302,{Location:'http://example.invalid'});res.end();}else if(req.url==='/large'){res.end('L'.repeat(400000));}else{let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>res.end(req.method==='GET'?'ACTUAL_HTTP':body));}});
server.listen(Number(process.env.PORT),'127.0.0.1',()=>{console.log('x'.repeat(210000));console.log('SERVICE_READY_Zürich');});`,
  );
  const s = new Services(path.join(root, "private", "state.json")),
    p = s.addProject(folder);
  t.after(async () => {
    await s.servicesShutdown();
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-service-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { s, p, folder, root };
}
test("real npm service preserves lifecycle/Unicode, bounds logs, probes TCP and kills its descendant tree", async (t) => {
  const { s, p, folder } = fixture(t),
    port = await freePort(),
    plan = s.servicePlan(p.id, "dev", port);
  assert.deepEqual(
    plan.lifecycle.map((s) => s.name),
    ["predev", "dev"],
  );
  assert.equal(s.data.localServices.length, 0);
  await s.serviceStart(plan.id, plan.hash);
  await wait(async () =>
    (await s.servicesSnapshot(p.id))[0]?.output.includes(
      "SERVICE_READY_Zürich",
    ),
  );
  const snapshot = (await s.servicesSnapshot(p.id))[0];
  assert.equal(snapshot.status, "running");
  assert.equal(snapshot.portReachable, true);
  assert.equal(snapshot.portOwnership, "unknown");
  assert.ok(snapshot.output.length <= 200000);
  const response = await s.serviceRequest(p.id, snapshot.id, {
    method: "GET",
    path: "/",
  });
  assert.equal(response.text, "ACTUAL_HTTP");
  assert.equal(response.persisted, false);
  const post = await s.serviceRequest(p.id, snapshot.id, {
    method: "POST",
    path: "/echo",
    body: '{"test":true}',
  });
  assert.equal(post.text, '{"test":true}');
  const large = await s.serviceRequest(p.id, snapshot.id, {
    method: "GET",
    path: "/large",
  });
  assert.ok(large.truncated);
  assert.ok(large.bytes <= 262144);
  await assert.rejects(
    s.serviceRequest(p.id, snapshot.id, { method: "GET", path: "/redirect" }),
  );
  await assert.rejects(
    s.serviceRequest(p.id, snapshot.id, {
      method: "GET",
      path: "//example.invalid",
    }),
  );
  assert.ok(snapshot.discardedCharacters > 0);
  assert.ok(!("output" in s.data.localServices[0]));
  const descendant = Number(
    fs.readFileSync(path.join(folder, "descendant.pid"), "utf8"),
  );
  process.kill(descendant, 0);
  await s.serviceStop(p.id, snapshot.id);
  await wait(() => {
    try {
      process.kill(descendant, 0);
      return false;
    } catch {
      return true;
    }
  });
  assert.equal((await s.servicesSnapshot(p.id))[0].portReachable, false);
  assert.equal(s.data.localServices[0].status, "stopped");
  assert.equal(s.catalogExport().localServices, undefined);
  await assert.rejects(s.serviceStart(plan.id, plan.hash));
});
test("port collision and stale manifests never spawn; simultaneous starts honor configured limits", async (t) => {
  const { s, p, folder } = fixture(t),
    external = net.createServer();
  await new Promise((r) => external.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => external.close(r)));
  const occupied = s.servicePlan(p.id, "dev", external.address().port);
  await assert.rejects(
    s.serviceStart(occupied.id, occupied.hash),
    /is in use/,
  );
  assert.equal(external.listening, true);
  assert.equal(s.data.localServices.length, 0);
  const stale = s.servicePlan(p.id, "dev", await freePort());
  fs.appendFileSync(path.join(folder, "package.json"), "\n");
  await assert.rejects(s.serviceStart(stale.id, stale.hash), /changed/);
  assert.equal(s.data.localServices.length, 0);
  s.resourceLimits({ maxServices: 1 });
  const first = s.servicePlan(p.id, "dev", await freePort()),
    second = s.servicePlan(p.id, "other", await freePort());
  const result = await Promise.allSettled([
    s.serviceStart(first.id, first.hash),
    s.serviceStart(second.id, second.hash),
  ]);
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(s._serviceChildren.size, 1);
  assert.throws(() => s.servicePlan(p.id, "dev & echo bad", 3000));
  assert.throws(() => s.resourceLimits({ maxServices: 99 }));
});
test("restart marks ownership unknown, never kills a stored PID, and backup excludes service records/logs", async (t) => {
  const { s, p, root } = fixture(t),
    plan = s.servicePlan(p.id, "dev", await freePort());
  await s.serviceStart(plan.id, plan.hash);
  await wait(async () =>
    (await s.servicesSnapshot(p.id))[0]?.output.includes(
      "SERVICE_READY_Zürich",
    ),
  );
  const profiles = new Profiles(path.join(root, "private"), null),
    loaded = profiles.services;
  assert.equal(loaded.data.localServices[0].status, "interrupted");
  await assert.rejects(
    loaded.serviceStop(p.id, loaded.data.localServices[0].id),
    /not managed/,
  );
  const snap = (await loaded.servicesSnapshot(p.id))[0];
  assert.equal(snap.managed, false);
  assert.equal(snap.portReachable, true);
  assert.ok(snap.output.length <= 200000);
  assert.deepEqual(profiles.backup().data.localServices, []);
  const sample = s.resourcesSnapshot();
  assert.ok(sample.totalMemory > 0 && sample.mainProcessRss > 0);
  assert.equal(sample.gpu, null);
});
test("recipe limits cover different projects and do not cancel an already running build", async (t) => {
  const { s, p, root, folder } = fixture(t);
  fs.writeFileSync(
    path.join(folder, "package.json"),
    JSON.stringify({
      name: "check",
      scripts: { check: 'node -e "setTimeout(()=>console.log(123),1500)"' },
    }),
  );
  const otherFolder = path.join(root, "second");
  fs.mkdirSync(otherFolder);
  fs.copyFileSync(
    path.join(folder, "package.json"),
    path.join(otherFolder, "package.json"),
  );
  const other = s.addProject(otherFolder);
  s.resourceLimits({ maxRecipes: 1 });
  const first = s.recipeRun(p.id, "check");
  await wait(() => s._children?.size === 1);
  const denied = await s.recipeRun(other.id, "check");
  assert.equal(denied.status, "failed");
  assert.ok(denied.output.includes("limit (1)"));
  assert.equal((await first).status, "passed");
});
