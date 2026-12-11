import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { DevelopmentReleases } = require("../electron/development-releases.cjs");
test('shortcut cleanup backs up only known ArkeLab entries and preserves the canonical shortcut',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-shortcuts-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const folder=path.join(root,'desktop');fs.mkdirSync(folder);
  const links={
    'ARKELAB.lnk':{target:'C:\\ArkeLab\\ArkeLab Dev.exe'},
    'ArkeLab UX Preview.lnk':{target:'C:\\Windows\\powershell.exe',args:'-File "C:\\ArkeLab\\launch-ux-preview.ps1"'},
    'ArkeLab Previous Version.lnk':{target:'C:\\ArkeLab\\ArkeLab Dev.exe'},
    'ArkeLab Personal.lnk':{target:'C:\\Other\\other.exe'},
    'ARKESTUDIO.lnk':{target:'C:\\ArkeLab\\ArkeLab Dev.exe'},
  };
  for(const name of Object.keys(links))fs.writeFileSync(path.join(folder,name),name);
  const {cleanupShortcuts}=require('../electron/shortcut-cleanup.cjs');
  const removed=cleanupShortcuts([folder],path.join(root,'backup'),file=>links[path.basename(file)]);
  assert.equal(removed.length,2);
  for(const entry of removed){assert.equal(fs.existsSync(entry.file),false);assert.equal(fs.readFileSync(entry.backup,'utf8'),path.basename(entry.file));}
  for(const name of ['ARKELAB.lnk','ARKESTUDIO.lnk','ArkeLab Personal.lnk'])assert.ok(fs.existsSync(path.join(folder,name)));
  assert.equal(cleanupShortcuts([folder],path.join(root,'backup'),file=>links[path.basename(file)]).length,0);
});
test(
  "development previews isolate data, require review, preserve binaries and roll selection back without downgrading data",
  { skip: process.platform !== "win32" },
  async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-release-"));
    t.after(() => {
      assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
      assert.ok(path.basename(root).startsWith("arke-release-"));
      fs.rmSync(root, { recursive: true, force: true });
    });
    const launched = [],
      spawn = (exe, args, options) => {
        launched.push({ exe, options });
        const child = new EventEmitter();
        child.unref = () => {};
        child.pid = 123;
        queueMicrotask(() => child.emit("spawn"));
        return child;
      };
    const manager = new DevelopmentReleases(path.join(root, "personal"), spawn);
    for (const name of ["first", "second"]) {
      const folder = path.join(root, name);
      fs.mkdirSync(path.join(folder, "resources"), { recursive: true });
      fs.writeFileSync(
        path.join(folder, "ArkeLab Dev.exe"),
        "fixture binary " + name,
      );
      fs.writeFileSync(
        path.join(folder, "resources", "app.asar"),
        "fixture archive " + name,
      );
      manager.register(path.join(folder, "ArkeLab Dev.exe"), name);
    }
    const [a, b] = manager.data.builds;
    manager.seedMigrationBackup(
      a.id,
      {
        schema: 2,
        projects: [],
        tasks: [{ id: "preserved" }],
        sessions: [{ id: "live" }],
        integrations: [{ secret: "exclude" }],
        runs: [{ id: "run", output: "RAW_OUTPUT", status: "running" }],
      },
      "Personal",
    );
    const seeded = JSON.parse(
      fs.readFileSync(path.join(a.dataDir, "state.json"), "utf8"),
    );
    assert.equal(seeded.schema, 2);
    assert.equal(seeded.tasks[0].id, "preserved");
    assert.deepEqual(seeded.integrations, []);
    assert.deepEqual(seeded.sessions, []);
    assert.equal(seeded.runs[0].output, undefined);
    assert.throws(
      () => manager.seedMigrationBackup(a.id, seeded, "Again"),
      /written over/,
    );
    assert.throws(() => manager.select(a.id), /review/);
    assert.throws(
      () =>
        manager.review(a.id, {
          tested: true,
          reviewed: true,
          note: "reviewed",
        }),
      /preview/,
    );
    await manager.start(a.id);
    manager.review(a.id, {
      tested: true,
      reviewed: true,
      note: "Tests and diff reviewed",
    });
    manager.select(a.id);
    fs.writeFileSync(
      path.join(a.dataDir, "state.json"),
      "old schema preserved",
    );
    await manager.start(b.id);
    manager.review(b.id, {
      tested: true,
      reviewed: true,
      note: "New version verified",
    });
    manager.select(b.id);
    const locations = { desktop: path.join(root, "desktop"), programs: path.join(root, "programs"), powershell: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" };
    const stale = manager.launcherPlan(locations);
    fs.writeFileSync(
      path.join(b.dataDir, "state.json"),
      "new schema preserved",
    );
    manager.rollback();
    assert.throws(() => manager.launcherApply(stale.id, stale.hash, () => true), /again/);
    const plan = manager.launcherPlan(locations), links = [];
    fs.mkdirSync(locations.desktop,{recursive:true});fs.writeFileSync(plan.shortcuts[0],'canonical');
    const result = manager.launcherApply(plan.id, plan.hash, (file, options) => { links.push({file, options}); return true; },()=>({appUserModelId:'existing.pinned.identity'}));
    assert.equal(result.written, 2);
    assert.ok(links.every(link => link.options.args.includes('-WindowStyle Hidden')));
    assert.equal(links[0].options.appUserModelId,'existing.pinned.identity');
    assert.equal(links[1].options.appUserModelId,'lab.arke.desktop');
    assert.ok(plan.shortcuts.every(file=>path.basename(file)==='ARKELAB.lnk'));
    assert.match(fs.readFileSync(plan.script, 'utf8'), /Get-FileHash/);
    assert.match(plan.content, /ARKELAB_CHANNEL = 'personal'/);
    const another = manager.launcherPlan(locations);
    fs.appendFileSync(plan.script, '\n# personal edit');
    assert.throws(() => manager.launcherApply(another.id, another.hash, () => true), /personal change/);
    assert.equal(manager.data.selectedId, a.id);
    assert.notEqual(a.dataDir, b.dataDir);
    assert.equal(launched[0].options.env.ARKELAB_DATA_DIR, a.dataDir);
    assert.equal(
      fs.readFileSync(path.join(a.dataDir, "state.json"), "utf8"),
      "old schema preserved",
    );
    assert.equal(
      fs.readFileSync(path.join(b.dataDir, "state.json"), "utf8"),
      "new schema preserved",
    );
    fs.appendFileSync(a.archive, "changed");
    await assert.rejects(manager.start(a.id), /changed/);
    assert.equal(launched.length, 2);
    const reopened = new DevelopmentReleases(
      path.join(root, "personal"),
      spawn,
    );
    assert.equal(reopened.data.selectedId, a.id);
  },
);
