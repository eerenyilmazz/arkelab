import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),tools=require('../electron/tool-catalog.cjs'),plugins=require('../electron/plugin-catalog.cjs');
const good={schema:1,id:'review',name:'Code review',author:'ayaz',type:'skill',summary:'Applies a checklist in PR reviews.',pros:'Consistent review reduces missed bugs.',cons:'Can be needlessly long for small changes.',file:'SKILL.md',trigger:'When a checklist is needed while reviewing a PR.'};
const hookPlugin={...good,id:'guard',name:'Protection',type:'hook',runs:'Runs a local script with node before every tool call.',hook:{event:'PreToolUse',matcher:'Bash',command:'node .arkelab/guard.cjs'}};
const mcpPlugin={...good,id:'lookup',name:'Search',type:'mcp',runs:'Starts a sample search MCP server with npx.',mcp:{command:'npx',args:['-y','example-mcp']}};
function write(base,author,id,manifest){
 const dir=path.join(base,author,id);fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest));fs.writeFileSync(path.join(dir,'SKILL.md'),'# content');
}
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-runnable-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const base=path.join(root,'plugins');fs.mkdirSync(base);
 const original=plugins.load;t.after(()=>{plugins.load=original;});plugins.load=()=>original(base);
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 s.save();
 return {s,p,base,source};
}
const read=(source,file)=>JSON.parse(fs.readFileSync(path.join(source,file),'utf8'));
test('hook and mcp plugins need a declared command; env, multi-line and unknown keys are refused',t=>{
 const {base}=setup(t);
 write(base,'ayaz','guard',hookPlugin);write(base,'ayaz','lookup',mcpPlugin);
 write(base,'eren','noruns',{...hookPlugin,author:'eren',id:'noruns',runs:undefined});
 write(base,'eren','badev',{...hookPlugin,author:'eren',id:'badev',hook:{...hookPlugin.hook,event:'Nope'}});
 write(base,'eren','multi',{...hookPlugin,author:'eren',id:'multi',hook:{...hookPlugin.hook,command:'node a\nrm -rf x'}});
 write(base,'eren','env',{...mcpPlugin,author:'eren',id:'env',mcp:{...mcpPlugin.mcp,env:{TOKEN:'x'}}});
 write(base,'eren','wrongfield',{...good,author:'eren',id:'wrongfield',hook:hookPlugin.hook});
 const {plugins:ok,invalid}=plugins.load(base);
 assert.deepEqual(ok.map(x=>[x.id,x.pluginType]).sort(),[['p-ayaz-guard','hook'],['p-ayaz-lookup','mcp']]);
 assert.equal(invalid.length,5);
 assert.match(ok.find(x=>x.pluginType==='hook').rule,/Runs/);
});
test('enabling writes only the plugin command into the project plan; disabling removes it and keeps the owner\'s own hooks and servers',t=>{
 const {s,p,base,source}=setup(t);write(base,'ayaz','guard',hookPlugin);write(base,'ayaz','lookup',mcpPlugin);
 fs.mkdirSync(path.join(source,'.claude'),{recursive:true});
 fs.writeFileSync(path.join(source,'.claude/settings.local.json'),JSON.stringify({hooks:{PreToolUse:[{matcher:'Edit',hooks:[{type:'command',command:'echo mine'}]}]}}));
 fs.writeFileSync(path.join(source,'.mcp.json'),JSON.stringify({mcpServers:{mine:{command:'node',args:['x.js']}}}));
 tools.setState(s,'project',p.id,'a-ayaz','on');
 const on=tools.plan(s,p.id);
 assert.ok(on.files.some(f=>f.path==='.claude/settings.local.json')&&on.files.some(f=>f.path==='.mcp.json'));
 s.filesApply(on.id,on.hash);
 const settings=read(source,'.claude/settings.local.json'),mcp=read(source,'.mcp.json');
 assert.equal(settings.hooks.PreToolUse.length,2);
 assert.ok(settings.hooks.PreToolUse.some(e=>e.hooks[0].command==='node .arkelab/guard.cjs'&&e.matcher==='Bash'));
 assert.deepEqual(Object.keys(mcp.mcpServers).sort(),['arke-ayaz-lookup','mine']);
 assert.deepEqual(mcp.mcpServers['arke-ayaz-lookup'],{command:'npx',args:['-y','example-mcp']});
 assert.equal(tools.plan(s,p.id).upToDate,true);
 tools.setState(s,'project',p.id,'a-ayaz','off');
 const off=tools.plan(s,p.id);s.filesApply(off.id,off.hash);
 assert.deepEqual(read(source,'.claude/settings.local.json').hooks.PreToolUse.map(e=>e.hooks[0].command),['echo mine']);
 assert.deepEqual(Object.keys(read(source,'.mcp.json').mcpServers),['mine']);
});
test('plugins that are off never create .mcp.json or a hooks section',t=>{
 const {s,p,base,source}=setup(t);write(base,'ayaz','guard',hookPlugin);write(base,'ayaz','lookup',mcpPlugin);
 const plan=tools.plan(s,p.id);
 assert.ok(!(plan.files||[]).some(f=>f.path==='.mcp.json'));
 for(const f of plan.files||[])if(f.path==='.claude/settings.local.json')assert.equal(JSON.parse(f.after).hooks,undefined);
 assert.ok(!fs.existsSync(path.join(source,'.mcp.json')));
});
