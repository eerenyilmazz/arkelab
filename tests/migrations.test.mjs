import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { Services } = createRequire(import.meta.url)('../electron/services.cjs');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arke-migration-')), folder = path.join(root, 'project'); fs.mkdirSync(folder);
  const s = new Services(path.join(root, 'private', 'state.json')), p = s.addProject(folder);
  const original = '{\n  "old": { "title": "Zürich" },\n  "personal": 7\n}\n';
  fs.writeFileSync(path.join(folder, 'config.json'), original); fs.writeFileSync(path.join(folder, 'README.md'), '# Before\n');
  t.after(() => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('arke-migration-')); fs.rmSync(root, { recursive: true, force: true }); });
  return { s, p, folder, original };
}
const manifest = () => ({ format: 'arkelab-migration', schema: 1, id: 'config.upgrade', version: '1.0.0', files: [
  { path: 'config.json', adapter: 'json', operations: [{ op: 'rename', path: '/old', to: '/new', expected: {title:'Zürich'} }, {op:'add',path:'/enabled',value:true}] },
  { path:'README.md', adapter:'text', operations:[{op:'replace',from:'Before',to:'After',count:1}] }
] });
test('migration dry run writes nothing; apply is versioned, idempotent and rollback restores source plus ledger', t => {
  const {s,p,folder,original}=fixture(t), m=manifest(), plan=s.migrationPlan(p.id,m);
  assert.equal(fs.readFileSync(path.join(folder,'config.json'),'utf8'),original); assert.ok(!fs.existsSync(path.join(folder,'arkelab.migrations.json')));
  s.filesApply(plan.id,plan.hash); assert.equal(JSON.parse(fs.readFileSync(path.join(folder,'config.json'))).personal,7);
  const repeat=s.migrationPlan(p.id,m); assert.equal(repeat.source.idempotent,true); assert.ok(repeat.files.every(f=>f.before===f.after));
  const tx=s.data.fileTransactions.at(-1); const back=s.filesRollbackPlan(p.id,tx.id);s.filesApply(back.id,back.hash);
  assert.equal(fs.readFileSync(path.join(folder,'config.json'),'utf8'),original); assert.equal(fs.readFileSync(path.join(folder,'README.md'),'utf8'),'# Before\n'); assert.ok(!fs.existsSync(path.join(folder,'arkelab.migrations.json')));
});
test('migration rejects stale plan, personal changes, immutable-version edits and ambiguous text without partial writes', t => {
  const {s,p,folder}=fixture(t), m=manifest(), plan=s.migrationPlan(p.id,m);fs.appendFileSync(path.join(folder,'README.md'),'personal');
  assert.throws(()=>s.filesApply(plan.id,plan.hash),/changed/); assert.ok(!fs.existsSync(path.join(folder,'arkelab.migrations.json')));
  fs.writeFileSync(path.join(folder,'README.md'),'# Before\n'); const next=s.migrationPlan(p.id,m); s.filesApply(next.id,next.hash);
  const changed=structuredClone(m); changed.files[0].operations.push({op:'add',path:'/extra',value:1}); assert.throws(()=>s.migrationPlan(p.id,changed),/cannot be changed/);
  fs.appendFileSync(path.join(folder,'README.md'),'personal');assert.throws(()=>s.migrationPlan(p.id,m),/personal/);
  const bad=manifest();bad.id='another';bad.files[1].operations[0].count=2;assert.throws(()=>s.migrationPlan(p.id,bad));
});
test('migration rejects traversal, prototype keys, unknown commands, overwrite and unsupported array mutation', t => {
  const {s,p}=fixture(t);
  for(const mutate of [m=>m.files[0].path='../outside.json',m=>m.command='node unsafe',m=>m.files[0].operations[0].to='/__proto__/x',m=>m.files[0].operations[0].to='/personal',m=>m.files[0].operations[0].expected='wrong']) {
    const m=manifest();mutate(m);assert.throws(()=>s.migrationPlan(p.id,m));
  }
  assert.equal({}.polluted,undefined);
});
test('dependency planning changes only an explicit existing version; no install, lock rewrite or lifecycle execution', t => {
  const {s,p,folder}=fixture(t);fs.writeFileSync(path.join(folder,'package.json'),JSON.stringify({dependencies:{example:'^1.0.0'},scripts:{postinstall:'never execute'}}));fs.writeFileSync(path.join(folder,'package-lock.json'),'LOCK_UNCHANGED');
  const plan=s.dependencyPlan(p.id,'example','^1.0.0','2.0.0');assert.equal(plan.source.installs,false);s.filesApply(plan.id,plan.hash);
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder,'package.json'))).dependencies.example,'2.0.0');assert.equal(fs.readFileSync(path.join(folder,'package-lock.json'),'utf8'),'LOCK_UNCHANGED');
  assert.throws(()=>s.dependencyPlan(p.id,'example','^1.0.0','3.0.0'),/changed/);assert.throws(()=>s.dependencyPlan(p.id,'example','2.0.0','https://other'),/target/);
});
test('text migration rejects amplified output before allocating or writing the replacement', t => {
  const {s,p,folder}=fixture(t);const before='A'.repeat(1000);fs.writeFileSync(path.join(folder,'README.md'),before);
  const m=manifest();m.files=[{path:'README.md',adapter:'text',operations:[{op:'replace',from:'A',to:'B'.repeat(1000),count:1000}]}];
  assert.throws(()=>s.migrationPlan(p.id,m),/256KB/);assert.equal(fs.readFileSync(path.join(folder,'README.md'),'utf8'),before);assert.ok(!fs.existsSync(path.join(folder,'arkelab.migrations.json')));
});
