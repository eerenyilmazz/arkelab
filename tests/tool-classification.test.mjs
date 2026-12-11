import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),tools=require('../electron/tool-catalog.cjs'),plugins=require('../electron/plugin-catalog.cjs');
const base={schema:1,id:'review',name:'Code review',author:'ayaz',type:'skill',summary:'Applies a checklist in PR reviews.',pros:'Consistent review reduces missed bugs.',cons:'Can be needlessly long for small changes.',file:'SKILL.md',trigger:'When a checklist is needed while reviewing a PR.'};
const make=(manifest)=>plugins.validate(manifest,'ayaz','review',()=>'# content');
test('every built-in tool is classified: behaviour rules are always, the rest is called only on a concrete trigger',()=>{
 for(const item of tools.catalog){
  // A main-flow feature is not an agent tool: it carries no rule, says what it does, and starts off.
  if(item.kind==='feature'){assert.equal(item.defaultState,'off',item.id+' must be off by default');assert.ok(item.summary&&item.pros&&item.cons,item.id+' must carry a description, pros and cons');assert.equal(item.rule,undefined);continue;}
  assert.ok(['always','on-demand'].includes(item.mode),item.id+' mode must be explicit for');
  assert.ok(item.whenToUse&&item.whenToUse.length>10,item.id+' when to use it must be written for');
  assert.ok(item.rule||item.guidePrefix,item.id+' must carry a rule or guide line');
  if(item.mode==='on-demand'&&item.rule)assert.doesNotMatch(item.rule,/always|in every job|every session/i,item.id+' trigger must be concrete');
 }
 assert.deepEqual(tools.catalog.filter(x=>x.mode==='always').map(x=>x.id).sort(),['i-have-adhd','ponytail']);
});
test('a new plugin must say when it is called; a vague trigger or a wrong class is refused',()=>{
 const ok=make(base);
 assert.equal(ok.mode,'on-demand');assert.equal(ok.whenToUse,base.trigger);
 assert.match(ok.rule,/^When a checklist is needed while reviewing a PR/);assert.match(ok.rule,/\.arkelab\/tools\/p-ayaz-review\/SKILL\.md/);
 assert.throws(()=>make({...base,trigger:undefined}),/Trigger/);
 assert.throws(()=>make({...base,trigger:'short'}),/Trigger/);
 assert.throws(()=>make({...base,trigger:'Always use this skill, in every job.'}),/mode: always/);
 assert.throws(()=>make({...base,mode:'sometimes'}),/mode must be always or on-demand/);
 const always=make({...base,mode:'always',trigger:'Reply briefly with numbered steps.'});
 assert.equal(always.mode,'always');assert.match(always.rule,/^Code review \(ayaz\): Reply briefly/);
 const hook={...base,type:'hook',runs:'Runs a local script before every tool call.',hook:{event:'PreToolUse',command:'node guard.cjs'}};
 assert.equal(make(hook).mode,'on-demand');
 assert.throws(()=>make({...hook,mode:'always'}),/only when needed/);
});
test('the section reaches the agent: plugin triggers land under the call-when-needed list, always-plugins under the always list',t=>{
 const {Services}=require('../electron/services.cjs'),notes=require('../electron/scope-notes.cjs');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-class-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dirs=path.join(root,'plugins');
 for(const [id,extra] of [['review',{}],['style',{mode:'always',trigger:'Use the ayaz style in code samples (two-space indent).'}]]){
  const d=path.join(dirs,'ayaz',id);fs.mkdirSync(d,{recursive:true});
  fs.writeFileSync(path.join(d,'manifest.json'),JSON.stringify({...base,id,name:id==='review'?'Code review':'Style',...extra}));fs.writeFileSync(path.join(d,'SKILL.md'),'# content');
 }
 const original=plugins.load;t.after(()=>{plugins.load=original;});plugins.load=()=>original(dirs);
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 tools.setState(s,'project',p.id,'a-ayaz','on');
 const md=notes.markdown(s,p.id),[head,rest]=md.split('### Call when needed');
 assert.match(head,/Style \(ayaz\)/);assert.doesNotMatch(head,/Code review/);
 assert.match(rest,/When a checklist is needed while reviewing a PR\. → Code review/);
});
