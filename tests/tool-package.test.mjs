import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),tools=require('../electron/tool-catalog.cjs'),plugins=require('../electron/plugin-catalog.cjs'),toolFetch=require('../electron/tool-fetch.cjs'),notes=require('../electron/scope-notes.cjs');
const COMMIT='c'.repeat(40),DIR='skills/pack';
const FILES={'SKILL.md':'# Package skill\nuse python scripts/search.py\n','scripts/search.py':'print("ara")\n','data/colors.csv':'a,b\n1,2\n','reference/ek.md':'# ek\n'};
const blob=(name)=>toolFetch.blobSha(Buffer.from(FILES[name]));
const treeRows=(files=FILES)=>Object.keys(files).map(name=>({path:DIR+'/'+name,type:'blob',mode:'100644',sha:toolFetch.blobSha(Buffer.from(files[name])),size:Buffer.byteLength(files[name])}));
function fakeGithub(calls,{files=FILES,extra=[],tamper=null}={}){
 return async(url)=>{calls.push(String(url));
  const u=String(url);
  if(u.includes('/git/trees/'))return {ok:true,status:200,json:async()=>({truncated:false,tree:[...treeRows(files),...extra]}),headers:{get:()=>null}};
  if(u.includes('/commits/'))return {ok:true,status:200,json:async()=>({sha:COMMIT}),headers:{get:()=>null}};
  const rel=u.split('/'+DIR+'/')[1];
  if(rel===undefined||!(rel in files))return {ok:false,status:404};
  const body=tamper&&tamper===rel?'CHANGED':files[rel];
  return {ok:true,status:200,arrayBuffer:async()=>new Uint8Array(Buffer.from(body)).buffer,headers:{get:()=>null}};};
}
const base={id:'pack',name:'Package skill',type:'skill',summary:'Uses a multi-file skill package as a link.',pros:'Works fully with its script and data files.',cons:'A few megabytes are downloaded on first use.',file:'SKILL.md',trigger:'When style and palette are needed while designing a UI.'};
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-package-'));t.after(()=>{toolFetch.setFetcher(null);fs.rmSync(root,{recursive:true,force:true});});
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 s.save();
 return {s,p,source};
}
test('a folder link is pinned to a commit and a digest of its files, and every file is checked against its Git blob hash',async t=>{
 const {s}=setup(t),calls=[];
 toolFetch.setFetcher(fakeGithub(calls));
 const link=await toolFetch.pin(s,{repo:'o/r',ref:'main',path:DIR});
 assert.deepEqual([link.ref,link.path,/^[0-9a-f]{64}$/.test(link.digest),link.sha256],[COMMIT,DIR,true,undefined]);
 assert.equal(toolFetch.isCached(s,link),true);
 assert.deepEqual(toolFetch.listPackage(toolFetch.packageDir(s,link)),['SKILL.md','data/colors.csv','reference/ek.md','scripts/search.py']);
 // if the package is in the cache it is not downloaded again
 const before=calls.length;await toolFetch.ensure(s,link);assert.equal(calls.length,before);
 // if the content is changed (blob digest mismatch) it is refused and no half package is left
 const other=setup(t);
 toolFetch.setFetcher(fakeGithub([],{tamper:'scripts/search.py'}));
 await assert.rejects(toolFetch.pin(other.s,{repo:'o/r',ref:'main',path:DIR}),/File digest does not match/);
 assert.ok(!fs.existsSync(path.join(path.dirname(other.s.file),'tool-cache'))||!fs.readdirSync(path.join(path.dirname(other.s.file),'tool-cache')).some(n=>n.startsWith('pkg-')));
 // the source changed later (different tree) → digest mismatch
 toolFetch.setFetcher(fakeGithub([],{files:{...FILES,'SKILL.md':'# other\n'}}));
 await assert.rejects(toolFetch.ensure(other.s,{...link,digest:'0'.repeat(64)}),/The package digest does not match/);
});
test('unsafe packages are refused: path escapes, symlinks, reserved names, oversize and too many files',async t=>{
 const {s}=setup(t);
 const run=(files,extra)=>{toolFetch.setFetcher(fakeGithub([],{files,extra}));return toolFetch.pin(s,{repo:'o/r',ref:'main',path:DIR});};
 await assert.rejects(run({...FILES,'../escape.md':'x'}),/Unsafe file path/);
 await assert.rejects(run({...FILES,'.git/config':'x'}),/Unsafe file path/);
 await assert.rejects(run({...FILES,'nul.txt':'x'}),/Unsafe file path/);
 await assert.rejects(run(FILES,[{path:DIR+'/link',type:'blob',mode:'120000',sha:'a'.repeat(40),size:3}]),/symbolic link/);
 await assert.rejects(run(FILES,[{path:DIR+'/mod',type:'commit',mode:'160000',sha:'a'.repeat(40)}]),/submodule/);
 await assert.rejects(run(FILES,[{path:DIR+'/buyuk.bin',type:'blob',mode:'100644',sha:'a'.repeat(40),size:3000000}]),/file exceeding/);
 const many=Object.fromEntries(Array.from({length:201},(_,i)=>['f'+i+'.md','x']));
 await assert.rejects(run(many),/more than/);
 await assert.rejects(run({},[]),/not found or empty/);
});
test('installing a package writes only inside .arkelab/tools/<id>/, refuses symlinked managed folders and replaces old content when the digest changes',async t=>{
 const {s,source}=setup(t);
 toolFetch.setFetcher(fakeGithub([]));
 const link=await toolFetch.pin(s,{repo:'o/r',ref:'main',path:DIR});
 assert.equal(toolFetch.installPackage(s,link,source,'u-ayaz-pack'),true);
 const dest=path.join(source,'.arkelab/tools/u-ayaz-pack');
 assert.equal(fs.readFileSync(path.join(dest,'scripts/search.py'),'utf8'),FILES['scripts/search.py']);
 assert.equal(JSON.parse(fs.readFileSync(path.join(dest,'.arkelab-tool.json'),'utf8')).digest,link.digest);
 assert.equal(toolFetch.installPackage(s,link,source,'u-ayaz-pack'),false);
 fs.writeFileSync(path.join(dest,'artik.txt'),'old');
 const next={...FILES,'SKILL.md':'# new version\n'};
 toolFetch.setFetcher(fakeGithub([],{files:next}));
 const updated=await toolFetch.pin(s,{repo:'o/r',ref:'main',path:DIR});
 assert.notEqual(updated.digest,link.digest);
 assert.equal(toolFetch.installPackage(s,updated,source,'u-ayaz-pack'),true);
 assert.equal(fs.readFileSync(path.join(dest,'SKILL.md'),'utf8'),'# new version\n');assert.ok(!fs.existsSync(path.join(dest,'artik.txt')));
 // if the managed folder is a symbolic link/junction it is not written
 const outside=fs.mkdtempSync(path.join(os.tmpdir(),'arke-outside-'));t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 const hijack=path.join(source,'.arkelab/tools/u-ayaz-kacis');
 try{fs.symlinkSync(outside,hijack,'junction');}catch{t.skip('could not create a symbolic link');return;}
 assert.throws(()=>toolFetch.installPackage(s,updated,source,'u-ayaz-kacis'),/not safe/);
 assert.deepEqual(fs.readdirSync(outside),[]);
});
test('an agent adds a folder skill, it is installed for the user right away, and the shared manifest stays tiny',async t=>{
 const {s,p,source}=setup(t);
 toolFetch.setFetcher(fakeGithub([]));
 p.kind='arkelab-source';s.save();
 const {Bridge}=require('../electron/bridge.cjs'),bridge=await new Bridge().start();t.after(()=>bridge.close());
 s.preferences({agentTools:true,agentToolPermissions:['packages']});
 const grant=bridge.grant(s,p.id);
 const call=async(action,args={})=>{const response=await fetch(grant.ARKELAB_ENDPOINT+'/action',{method:'POST',headers:{Authorization:'Bearer '+grant.ARKELAB_TOKEN},body:JSON.stringify({action,args})});return {status:response.status,data:await response.json()};};
 const added=await call('extension.add',{manifest:{...base,link:{repo:'o/r',ref:'main',path:DIR}},enable:'global'});
 assert.equal(added.status,200);
 assert.deepEqual([added.data.result.id,added.data.result.state,added.data.result.scope],['u-local-pack','on','global']);
 assert.deepEqual(added.data.result.installed,['u-local-pack']);
 assert.ok(fs.existsSync(path.join(source,'.arkelab/tools/u-local-pack/scripts/search.py')));
 const md=notes.markdown(s,p.id);
 assert.match(md,/### Call when needed/);assert.match(md,/When style and palette are needed while designing a UI.*folder: \.arkelab\/tools\/u-local-pack\//);
 assert.equal(tools.effective(s,p.id).find(x=>x.id==='u-local-pack').pending,undefined);
 // a non-user scope is refused, other scopes are not affected
 assert.notEqual((await call('extension.add',{manifest:{...base,id:'baska',link:{repo:'o/r',ref:'main',path:DIR}},enable:'nowhere'})).status,200);
 // sharing: only the small manifest (no content and no 4 files)
 s.data.customTools['u-local-pack'].manifest.author='ayaz';
 const shared=tools.sharePlan(s,'u-local-pack');
 assert.deepEqual(shared.files.map(f=>f.path),['plugins/ayaz/pack/manifest.json']);
 assert.ok(shared.files[0].after.length<600);assert.ok(JSON.parse(shared.files[0].after).link.digest);
});
test('the three shared design skills are folder links, off by default and valid offline',()=>{
 const {plugins:list,invalid}=plugins.load();
 assert.deepEqual(invalid,[]);
 for(const name of ['ui-ux-pro-max','taste-skill','impeccable']){
  const item=list.find(x=>x.id==='p-arkelab-'+name);
  assert.ok(item,name+' must be found as a shared extension');
  assert.equal(item.defaultState,'off');assert.ok(item.link.digest&&/^[0-9a-f]{40}$/.test(item.link.ref));assert.equal(item.mode,'on-demand');assert.match(item.rule,/folder: \.arkelab\/tools\/p-arkelab-/);
 }
});
