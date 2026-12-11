import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),tools=require('../electron/tool-catalog.cjs'),block=require('../electron/agent-block.cjs');
const base={id:'review',name:'Code review',type:'skill',summary:'Applies a checklist in PR reviews.',pros:'Consistent review reduces missed bugs.',cons:'Can be needlessly long for small changes.',file:'SKILL.md',trigger:'When a checklist is needed while reviewing a PR.'};
const mcp={...base,id:'lookup',name:'Search',type:'mcp',file:'README.md',runs:'Starts a sample search MCP server with npx.',mcp:{command:'npx',args:['-y','example-mcp']}};
const hook={...base,id:'guard',name:'Protection',type:'hook',file:'README.md',runs:'Runs a local script before every tool call.',hook:{event:'PreToolUse',command:'node guard.cjs'}};
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-providers-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 s.save();
 for(const m of [base,mcp,hook])tools.addCustom(s,'ayaz',m,'# content '+m.id);
 return {s,p,source};
}
const read=(source,file)=>fs.readFileSync(path.join(source,file),'utf8');
const exists=(source,file)=>fs.existsSync(path.join(source,file));
const apply=(s,plan)=>s.filesApply(plan.id,plan.hash);
test('startup keeps mandatory rules and defers optional skill descriptions and project guides',t=>{
 const {s,p}=setup(t);
 tools.setState(s,'project',p.id,'context-mode','on');
 const scope=require('../electron/scope-notes.cjs');
 scope.save(s,'project',p.id,{purpose:'Large project description',rules:'Project policy stays visible'});
 for(const provider of ['claude','gemini','codex']){
  const instructions=block.build(s,p.id,provider);
  assert.match(instructions,/read the relevant sections of arkelab-context\.md/);
  assert.match(instructions,/Ponytail/);
  assert.match(instructions,/rtk test.*original output/);
  assert.match(instructions,/graphify query --budget 350/);
  assert.doesNotMatch(instructions,/@(?:\.\/)?arkelab-context|context-mode|Large project description/);
  if(provider!=='codex')assert.match(instructions,/Project policy stays visible/);
 }
 assert.match(scope.markdown(s,p.id),/context-mode/);
 tools.setState(s,'project',p.id,'ponytail','off');
 assert.doesNotMatch(block.build(s,p.id,'codex'),/Ponytail/);
});
test('tool changes refresh existing startup blocks and expose optional skills in the on-demand guide',t=>{
 const {s,p,source}=setup(t);
 const files={codex:'AGENTS.md',claude:'CLAUDE.md',gemini:'GEMINI.md'};
 let plan=tools.plan(s,p.id,Object.keys(files));
 assert.ok(!plan.files.some(f=>Object.values(files).includes(f.path)));apply(s,plan);
 for(const [provider,file] of Object.entries(files))
  fs.writeFileSync(path.join(source,file),block.replace('# My own instruction\n',block.build(s,p.id,provider)));
 tools.setState(s,'global','arkelab','u-ayaz-review','on');
 tools.setState(s,'project',p.id,'ponytail','off');
 plan=tools.plan(s,p.id,Object.keys(files));
 for(const file of Object.values(files)){
  const entry=plan.files.find(f=>f.path===file);
  assert.match(entry.after,/# My own instruction/);
  assert.doesNotMatch(entry.after,/Code review|Ponytail/);
 }
 assert.match(plan.files.find(f=>f.path==='arkelab-scope.md').after,/Code review/);
 apply(s,plan);assert.equal(tools.plan(s,p.id,Object.keys(files)).upToDate,true);
 tools.setState(s,'global','arkelab','u-ayaz-review','off');
 assert.doesNotMatch(tools.plan(s,p.id,Object.keys(files)).files.find(f=>f.path==='arkelab-scope.md').after,/Code review/);
});
test('a skill is written for every agent, MCP goes to Claude and Gemini files, hooks stay Claude only',t=>{
 const {s,p,source}=setup(t);
 tools.setState(s,'project',p.id,'a-ayaz','on');
 const gemini=tools.plan(s,p.id,['gemini']);apply(s,gemini);
 assert.equal(read(source,'.arkelab/tools/u-ayaz-review/SKILL.md'),'# content review');
 assert.deepEqual(Object.keys(JSON.parse(read(source,'.gemini/settings.json')).mcpServers),['arke-ayaz-lookup']);
 assert.ok(!exists(source,'.mcp.json')&&!exists(source,'.claude/settings.local.json'));
 const claude=tools.plan(s,p.id,['claude']);apply(s,claude);
 assert.ok(exists(source,'.mcp.json'));
 assert.equal(JSON.parse(read(source,'.claude/settings.local.json')).hooks.PreToolUse[0].hooks[0].command,'node guard.cjs');
 assert.ok(!JSON.stringify(JSON.parse(read(source,'.gemini/settings.json'))).includes('guard.cjs'));
 const codex=tools.plan(s,p.id,['codex']);assert.ok(codex.upToDate||!codex.files.some(f=>['.mcp.json','.gemini/settings.json','.claude/settings.local.json'].includes(f.path)));
 tools.setState(s,'project',p.id,'a-ayaz','off');
 const off=tools.plan(s,p.id,['gemini']);apply(s,off);
 assert.equal(JSON.parse(read(source,'.gemini/settings.json')).mcpServers,undefined);
});
test('support per agent is shown honestly, with a manual Codex line for MCP',t=>{
 const {s,p}=setup(t);
 const item=id=>tools.effective(s,p.id).find(x=>x.id===id);
 assert.deepEqual(item('u-ayaz-review').support,{claude:'auto',codex:'auto',gemini:'auto'});
 assert.deepEqual(item('u-ayaz-guard').support,{claude:'auto',codex:'none',gemini:'none'});
 assert.deepEqual(item('u-ayaz-lookup').support,{claude:'auto',codex:'manual',gemini:'auto'});
 assert.match(item('u-ayaz-lookup').manual.codex,/^\[mcp_servers\.arke-ayaz-lookup\]\ncommand = "npx"\nargs = \["-y","example-mcp"\]$/);
 assert.deepEqual(item('ponytail').support,{claude:'auto',codex:'manual',gemini:'rule'});
 assert.deepEqual(item('context-mode').support,{claude:'auto',codex:'rule',gemini:'rule'});
 assert.deepEqual(item('debugging').support,{claude:'auto',codex:'auto',gemini:'auto'});
});
