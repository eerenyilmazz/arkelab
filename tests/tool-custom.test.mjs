import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),tools=require('../electron/tool-catalog.cjs'),notes=require('../electron/scope-notes.cjs');
const manifest={id:'review',name:'Code review',type:'skill',summary:'Applies a checklist in PR reviews.',pros:'Consistent review reduces missed bugs.',cons:'Can be needlessly long for small changes.',file:'SKILL.md',trigger:'When a checklist is needed while reviewing a PR.'};
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-custom-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 s.save();
 return {s,p,source};
}
const state=(s,p,id)=>tools.effective(s,p.id).find(item=>item.id===id);
test('a tool added by hand or by an agent is validated like a repo plugin, starts off and is listed with its author',t=>{
 const {s,p}=setup(t);
 const entry=tools.addCustom(s,'ayaz',manifest,'# Checklist\n1. Run the tests');
 assert.deepEqual([entry.id,entry.origin,entry.mode,entry.kind],['u-ayaz-review','personal','on-demand','repo-plugin']);
 const item=state(s,p,'u-ayaz-review');
 assert.deepEqual([item.state,item.author,item.pluginType],['off','ayaz','skill']);
 assert.equal(tools.view(s,'project',p.id).authors.find(a=>a.author==='ayaz').count,1);
 // the same validation: trigger, class, pros/cons, hook command
 assert.throws(()=>tools.addCustom(s,'ayaz',{...manifest,id:'a1',trigger:undefined},'x'),/Trigger/);
 assert.throws(()=>tools.addCustom(s,'ayaz',{...manifest,id:'a2',trigger:'Always use this, in every job.'},'x'),/mode: always/);
 assert.throws(()=>tools.addCustom(s,'ayaz',{...manifest,id:'a3',cons:''},'x'),/Cons/);
 assert.throws(()=>tools.addCustom(s,'ayaz',{...manifest,id:'a4',type:'hook'},'x'),/What it runs/);
 assert.throws(()=>tools.addCustom(s,'ayaz',{...manifest,id:'a5',file:'../x.md'},'x'),/in the extension folder/);
 assert.throws(()=>tools.addCustom(s,'ayaz',{...manifest,id:'a6'},''),/empty/);
 // for local use "local" is used if there is no author
 assert.equal(tools.addCustom(s,undefined,{...manifest,id:'local-one'},'content').author,'local');
});
test('enabling a personal or repo tool writes its content into the project so every project can find it; the rule points there',t=>{
 const {s,p,source}=setup(t);
 tools.addCustom(s,'ayaz',manifest,'# Checklist');
 tools.setState(s,'global','arkelab','u-ayaz-review','on');
 const plan=tools.plan(s,p.id);
 assert.ok(plan.files.some(f=>f.path==='.arkelab/tools/u-ayaz-review/SKILL.md'));
 s.filesApply(plan.id,plan.hash);
 assert.equal(fs.readFileSync(path.join(source,'.arkelab/tools/u-ayaz-review/SKILL.md'),'utf8'),'# Checklist');
 const md=notes.markdown(s,p.id);
 assert.match(md,/### Call when needed/);assert.match(md,/When a checklist is needed while reviewing a PR.*\.arkelab\/tools\/u-ayaz-review\/SKILL\.md/);
 assert.equal(tools.plan(s,p.id).upToDate,true);
 tools.setState(s,'global','arkelab','u-ayaz-review','off');
 assert.doesNotMatch(notes.markdown(s,p.id),/u-ayaz-review/);
});
test('only the author removes a personal tool and its states disappear everywhere',t=>{
 const {s,p}=setup(t);
 tools.addCustom(s,'ayaz',manifest,'content');
 tools.setState(s,'global','arkelab','u-ayaz-review','on');tools.setState(s,'project',p.id,'u-ayaz-review','on');
 assert.throws(()=>tools.removeCustom(s,'eren','u-ayaz-review'),/you added/);
 tools.removeCustom(s,'ayaz','u-ayaz-review');
 assert.equal(state(s,p,'u-ayaz-review'),undefined);
 assert.equal(s.data.scopeNotes['global:arkelab'].tools['u-ayaz-review'],undefined);
 assert.equal(s.data.projectTools?.[p.id]?.['u-ayaz-review'],undefined);
 assert.throws(()=>tools.removeCustom(s,'ayaz','u-ayaz-review'),/you added/);
});
test('an agent adds a tool through the bridge, it shows up in the catalog off, and only then can be switched on',async t=>{
 const {s,p}=setup(t);
 const {Bridge}=require('../electron/bridge.cjs'),bridge=await new Bridge().start();t.after(()=>bridge.close());
 s.preferences({agentTools:true,agentToolPermissions:['packages']});
 const grant=bridge.grant(s,p.id);
 const call=async(action,args={})=>{const response=await fetch(grant.ARKELAB_ENDPOINT+'/action',{method:'POST',headers:{Authorization:'Bearer '+grant.ARKELAB_TOKEN},body:JSON.stringify({action,args})});return {status:response.status,data:await response.json()};};
 const bad=await call('extension.add',{manifest:{...manifest,trigger:'Always, in every job.'},content:'x'});assert.notEqual(bad.status,200);
 const added=await call('extension.add',{manifest,content:'# content'});assert.equal(added.status,200);
 assert.deepEqual([added.data.result.id,added.data.result.state,added.data.result.mode],['u-local-review','off','on-demand']);
 const listed=await call('extension.list');assert.equal(listed.data.result.tools.find(x=>x.id==='u-local-review').state,'off');
 const set=await call('extension.set',{scope:'global',toolId:'u-local-review',state:'on'});assert.equal(set.status,200);
 assert.equal(set.data.result.tools.find(x=>x.id==='u-local-review').state,'on');
 const removed=await call('extension.remove',{id:'u-local-review'});assert.equal(removed.status,200);
 assert.equal(removed.data.result.tools.find(x=>x.id==='u-local-review'),undefined);
});
