import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),tools=require('../electron/tool-catalog.cjs'),notes=require('../electron/scope-notes.cjs'),guide=require('../electron/daily-agent-guide.cjs');
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-guide-tools-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 s.save();
 return {s,p,source};
}
const state=(s,p,id)=>tools.effective(s,p.id).find(item=>item.id===id);
test('debugging and skill-creator are visible, on by default, and switching them off removes their guide line',t=>{
 const {s,p}=setup(t);
 assert.equal(state(s,p,'debugging').state,'on');assert.equal(state(s,p,'skill-creator').state,'on');
 const on=tools.guideFor(s,p.id,String(guide));
 assert.match(on,/skills\/debugging\/SKILL\.md/);assert.match(on,/skills\/skill-creator\/SKILL\.md/);
 tools.setState(s,'global','arkelab','debugging','off');
 const off=tools.guideFor(s,p.id,String(guide));
 assert.doesNotMatch(off,/skills\/debugging\/SKILL\.md/);assert.match(off,/skills\/skill-creator\/SKILL\.md/);
 assert.ok(off.length<String(guide).length&&off.includes('references/board.md'));
 tools.setState(s,'project',p.id,'debugging','on');
 assert.match(tools.guideFor(s,p.id,String(guide)),/skills\/debugging\/SKILL\.md/);
});
test('a tool that is off for the project is written as an explicit false so a user-level plugin cannot leak in; sibling scopes never change the result',t=>{
 const {s,p,source}=setup(t);
 const siblingDir=path.join(path.dirname(source),'sibling');fs.mkdirSync(siblingDir);const sibling=s.addProject(siblingDir);
 tools.setState(s,'global','arkelab','context-mode','off');
 tools.setState(s,'project',sibling.id,'ponytail','off');tools.setState(s,'project',sibling.id,'i-have-adhd','off');
 assert.equal(state(s,p,'context-mode').state,'off');
 assert.equal(state(s,p,'ponytail').state,'on');assert.equal(state(s,p,'i-have-adhd').state,'off');
 const plan=tools.plan(s,p.id);s.filesApply(plan.id,plan.hash);
 const settings=JSON.parse(fs.readFileSync(path.join(source,'.claude/settings.local.json'),'utf8'));
 assert.equal(settings.enabledPlugins['context-mode@context-mode'],false);
 assert.equal(settings.enabledPlugins['ponytail@ponytail'],true);assert.equal(settings.enabledPlugins['i-have-adhd@i-have-adhd'],false);
 const scope=fs.readFileSync(path.join(source,'arkelab-scope.md'),'utf8');
 assert.doesNotMatch(scope,/context-mode/);assert.match(scope,/Ponytail/);
 assert.deepEqual(tools.view(s,'project',p.id).tools.find(x=>x.id==='ponytail').elsewhere.map(x=>x.name),[]);
});
test('behaviour rules apply always while skills are listed as call-when-needed triggers, with long lists shortened',t=>{
 const {s,p}=setup(t);
 const md=notes.markdown(s,p.id);
 const always=md.split('### Call when needed')[0],onDemand=md.split('### Call when needed')[1];
 assert.match(always,/### Always applies/);assert.match(always,/Ponytail/);assert.doesNotMatch(always,/i-have-adhd/);assert.doesNotMatch(always,/context-mode/);
 assert.match(onDemand,/Use only in the stated situation/);assert.match(onDemand,/context-mode/);assert.doesNotMatch(onDemand,/Ponytail/);
 const rules=tools.activeRules(s,p.id);
 assert.deepEqual(rules.filter(x=>x.mode==='always').map(x=>x.id).sort(),['ponytail']);
});
