import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),notes=require('../electron/scope-notes.cjs'),tools=require('../electron/tool-catalog.cjs');
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-tools-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 s.save();
 return {s,p,source};
}
const state=(s,p,id)=>tools.effective(s,p.id).find(item=>item.id===id);
test('nearest explicit choice wins from project up to global and defaults apply otherwise',t=>{
 const {s,p}=setup(t);
 assert.equal(state(s,p,'ponytail').state,'on');assert.equal(state(s,p,'ponytail').from,null);
 tools.setState(s,'global','arkelab','ponytail','off');
 assert.deepEqual([state(s,p,'ponytail').state,state(s,p,'ponytail').from.type],['off','global']);
 tools.setState(s,'project',p.id,'ponytail','off');assert.deepEqual([state(s,p,'ponytail').state,state(s,p,'ponytail').from.type],['off','project']);
 tools.setState(s,'project',p.id,'ponytail','inherit');assert.equal(state(s,p,'ponytail').state,'off');
 tools.setState(s,'global','arkelab','ponytail','inherit');assert.equal(state(s,p,'ponytail').state,'on');
 assert.equal(state(s,p,'i-have-adhd').state,'off');
 assert.throws(()=>tools.setState(s,'global','arkelab','missing','on'),/catalog/);
 assert.throws(()=>tools.setState(s,'global','arkelab','ponytail','maybe'),/state/);
 assert.throws(()=>tools.setState(s,'project','nope','ponytail','on'),/not found/);
 assert.throws(()=>tools.setState(s,'studio','web','ponytail','on'),/not found/);
});
test('global carries tool states, project states stay personal',t=>{
 const {s,p}=setup(t);
 tools.setState(s,'global','arkelab','context-mode','off');tools.setState(s,'project',p.id,'ponytail','on');
 assert.deepEqual(s.data.scopeNotes['global:arkelab'].tools,{'context-mode':'off'});
 assert.equal(s.data.scopeNotes['project:'+p.id],undefined);
 assert.deepEqual(s.data.projectTools[p.id],{ponytail:'on'});
 // Editing the note text keeps tool states; clearing the last state drops the field.
 notes.save(s,'global','arkelab',{purpose:'General work',rules:'rule'});assert.deepEqual(s.data.scopeNotes['global:arkelab'].tools,{'context-mode':'off'});
 tools.setState(s,'global','arkelab','context-mode','inherit');assert.equal(s.data.scopeNotes['global:arkelab'].tools,undefined);assert.equal(s.data.scopeNotes['global:arkelab'].purpose,'General work');
 assert.throws(()=>notes.validate({purpose:'',rules:'',tools:{ponytail:'sometimes'}}),/[Ii]nvalid/);
 assert.throws(()=>notes.validate({purpose:'',rules:'',tools:{'../x':'on'}}),/[Ii]nvalid/);
});
test('scope markdown lists only the rules of tools that are on',t=>{
 const {s,p}=setup(t);
 assert.match(notes.markdown(s,p.id),/Active tool rules[\s\S]*ponytail[\s\S]*context-mode/);
 tools.setState(s,'global','arkelab','context-mode','off');
 const md=notes.markdown(s,p.id);assert.ok(md.includes('Ponytail')&&!md.includes('with context-mode'));
 for(const id of ['ponytail','i-have-adhd','context-mode'])tools.setState(s,'project',p.id,id,'off');
 assert.doesNotMatch(notes.markdown(s,p.id),/Active tool rules/);
});
test('plan writes Claude plugin settings and scope MD, keeps other settings, and stays idempotent',t=>{
 const {s,p,source}=setup(t);
 fs.mkdirSync(path.join(source,'.claude'));
 const file=path.join(source,'.claude/settings.local.json');
 fs.writeFileSync(file,JSON.stringify({enabledMcpjsonServers:['arkelab'],enabledPlugins:{'other@market':true,'ponytail@ponytail':true}},null,2));
 tools.setState(s,'global','arkelab','ponytail','off');
 const plan=tools.plan(s,p.id);
 assert.deepEqual(plan.files.map(f=>f.path).sort(),['.claude/settings.local.json','arkelab-scope.md']);
 s.filesApply(plan.id,plan.hash);
 const saved=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.deepEqual(saved.enabledMcpjsonServers,['arkelab']);
 assert.equal(saved.enabledPlugins['other@market'],true);assert.equal(saved.enabledPlugins['ponytail@ponytail'],false);
 assert.equal(saved.enabledPlugins['i-have-adhd@i-have-adhd'],false);assert.equal(saved.enabledPlugins['context-mode@context-mode'],true);
 assert.deepEqual(saved.extraKnownMarketplaces.ponytail,undefined);
 assert.deepEqual(saved.extraKnownMarketplaces['i-have-adhd'],undefined);
 assert.ok(fs.readFileSync(path.join(source,'arkelab-scope.md'),'utf8').includes('Active tool rules'));
 assert.deepEqual(tools.plan(s,p.id),{id:null,upToDate:true,files:[]});
});
test('plan refuses unreadable settings, unknown providers and never creates Claude files for other providers only',t=>{
 const {s,p,source}=setup(t);
 fs.mkdirSync(path.join(source,'.claude'));fs.writeFileSync(path.join(source,'.claude/settings.local.json'),'{broken');
 assert.throws(()=>tools.plan(s,p.id),/is not valid JSON/);
 fs.writeFileSync(path.join(source,'.claude/settings.local.json'),JSON.stringify({enabledPlugins:[]}));
 assert.throws(()=>tools.plan(s,p.id),/must be an object/);
 assert.throws(()=>tools.plan(s,p.id,['vim']),/provider/);
 fs.rmSync(path.join(source,'.claude'),{recursive:true});
 const plan=tools.plan(s,p.id,['codex','gemini']);
 assert.deepEqual(plan.files.map(f=>f.path),['arkelab-scope.md']);
});
test('agent bridge toggles only the project chain and prepares a plan the same token can apply',async t=>{
 const {s,p,source}=setup(t);
 const {Bridge}=require('../electron/bridge.cjs'),bridge=await new Bridge().start();t.after(()=>bridge.close());
 s.preferences({agentTools:true,agentToolPermissions:['packages']});
 const grant=bridge.grant(s,p.id);
 const call=async(action,args={})=>{const response=await fetch(grant.ARKELAB_ENDPOINT+'/action',{method:'POST',headers:{Authorization:'Bearer '+grant.ARKELAB_TOKEN},body:JSON.stringify({action,args})});return {status:response.status,data:await response.json()};};
 const listed=await call('extension.list');assert.equal(listed.status,200);
 assert.deepEqual(listed.data.result.chain.map(l=>l.type),['project','global']);
 const set=await call('extension.set',{scope:'global',toolId:'context-mode',state:'off'});assert.equal(set.status,200);
 assert.equal(set.data.result.tools.find(x=>x.id==='context-mode').state,'off');
 assert.notEqual((await call('extension.set',{scope:'global',toolId:'nope',state:'off'})).status,200);
 const plan=await call('extension.plan',{providers:['claude']});assert.equal(plan.status,200);assert.ok(plan.data.result.id);
 const applied=await call('package.apply',{id:plan.data.result.id,hash:plan.data.result.hash});assert.equal(applied.status,200);
 assert.equal(JSON.parse(fs.readFileSync(path.join(source,'.claude/settings.local.json'),'utf8')).enabledPlugins['ponytail@ponytail'],true);
});
test('setup advice catalog picks become tool states for the new scope and never leak into rules text',t=>{
 const {s,p}=setup(t),draft=require('../electron/setup-draft.cjs');
 s.data.setupAdvice=[{id:'a1',status:'completed',type:'project',name:'Mobile',purpose:'Mobile apps',suggestions:[
  {id:'rule-0',kind:'rule',title:'Rule',text:'Test yaz',reason:'x'},
  {id:'catalog-ponytail',kind:'catalog',toolId:'ponytail',title:'Ponytail',reason:'Code-heavy'},
  {id:'catalog-bad',kind:'catalog',toolId:'none',title:'None',reason:'x'}]}];
 const base={type:'project',name:'Mobile',purpose:'Mobile apps',adviceId:'a1'};
 const values=draft.draft(s,{...base,selected:['rule-0','catalog-ponytail']});
 assert.deepEqual(values.tools,{ponytail:'on'});assert.equal(values.rules,'- Test yaz');
 assert.throws(()=>draft.draft(s,{...base,selected:['catalog-bad']}),/catalog/);
 tools.applyDraft(s,'project',p.id,values.tools);
 assert.deepEqual(s.data.projectTools[p.id],{ponytail:'on'});
});
