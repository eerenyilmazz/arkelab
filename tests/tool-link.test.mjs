import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),tools=require('../electron/tool-catalog.cjs'),plugins=require('../electron/plugin-catalog.cjs'),toolFetch=require('../electron/tool-fetch.cjs'),notes=require('../electron/scope-notes.cjs');
const COMMIT='a'.repeat(40),BODY='# Design skill\nChecklist and rules.\n',SHA=toolFetch.sha256(BODY);
const link={repo:'pbakaus/impeccable',ref:COMMIT,path:'plugin/skills/impeccable/SKILL.md',sha256:SHA};
const base={id:'imp',name:'Impeccable link',type:'skill',summary:'Uses the design skill on GitHub as a link.',pros:'No size, always the same pinned version.',cons:'Needs internet on first use.',file:'SKILL.md',trigger:'When polishing or critiquing an existing UI.'};
function fakeFetch(calls,{body=BODY,commit=COMMIT,ok=true}={}){
 return async(url)=>{calls.push(String(url));
  if(!ok)return {ok:false,status:404};
  if(String(url).includes('/git/trees/'))return {ok:true,status:200,json:async()=>({truncated:false,tree:[{path:'plugin/skills/impeccable/SKILL.md',type:'blob',mode:'100644',sha:'1'.repeat(40),size:Buffer.byteLength(body)}]}),headers:{get:()=>null}};
  if(String(url).startsWith('https://api.github.com/repos/'))return {ok:true,status:200,json:async()=>({sha:commit}),headers:{get:()=>null}};
  return {ok:true,status:200,text:async()=>body,headers:{get:()=>String(Buffer.byteLength(body))}};};
}
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-link-'));t.after(()=>{toolFetch.setFetcher(null);fs.rmSync(root,{recursive:true,force:true});});
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 s.save();
 return {s,p,source,root};
}
test('a linked manifest carries no content, must be pinned to a commit and a hash, and is for docs and skills only',()=>{
 const noRead=()=>{throw Error('must not be read');};
 const entry=plugins.validate({...base,schema:1,author:'ayaz',link},'ayaz','imp',noRead);
 assert.deepEqual([entry.linked,entry.link.ref,entry.mode],[true,COMMIT,'on-demand']);
 const bad=(over,re)=>assert.throws(()=>plugins.validate({...base,schema:1,author:'ayaz',link:{...link,...over}},'ayaz','imp',noRead),re);
 bad({ref:'main'},/40-character commit/);bad({sha256:'abc'},/sha256/);bad({path:'../x.md'},/path/);bad({repo:'single-part'},/owner\/name/);bad({extra:1},/undefined/);
 assert.throws(()=>plugins.validate({...base,schema:1,author:'ayaz',type:'hook',runs:'Runs a script before every tool call.',hook:{event:'Stop',command:'node a.cjs'},link},'ayaz','imp',noRead),/documents and skills/);
});
test('content is downloaded once, verified against the pinned hash, cached, and a changed source is refused',async t=>{
 const {s}=setup(t),calls=[];
 toolFetch.setFetcher(fakeFetch(calls));
 assert.equal(await toolFetch.ensure(s,link),BODY);assert.equal(await toolFetch.ensure(s,link),BODY);
 assert.equal(calls.length,1);assert.equal(toolFetch.readCached(s,link),BODY);
 const other={...link,sha256:toolFetch.sha256('other')};
 await assert.rejects(toolFetch.ensure(s,other),/digest does not match/);
 toolFetch.setFetcher(fakeFetch([],{body:'x'.repeat(200001)}));
 await assert.rejects(toolFetch.ensure(s,{...link,sha256:toolFetch.sha256('x'.repeat(200001))}),/exceeds/);
 toolFetch.setFetcher(fakeFetch([],{ok:false}));
 await assert.rejects(toolFetch.ensure(s,{...link,sha256:'f'.repeat(64)}),/HTTP 404/);
});
test('adding a GitHub link pins the branch to a commit and stores only the link',async t=>{
 const {s}=setup(t),calls=[];
 toolFetch.setFetcher(fakeFetch(calls,{commit:'b'.repeat(40)}));
 const entry=await tools.addLinked(s,'ayaz',{...base,link:{repo:'pbakaus/impeccable',ref:'main',path:'plugin/skills/impeccable/SKILL.md'}});
 assert.deepEqual([entry.linked,entry.link.ref,entry.link.sha256],[true,'b'.repeat(40),SHA]);
 assert.equal(s.data.customTools['u-ayaz-imp'].content,null);
 assert.ok(calls[0].includes('/commits/main'));assert.ok(calls.some(c=>c.startsWith('https://raw.githubusercontent.com/pbakaus/impeccable/'+'b'.repeat(40)+'/')));
 await assert.rejects(tools.addLinked(s,'ayaz',{...base,id:'x2'}),/link/);
});
test('an enabled linked tool is pending until its content arrives, then rules and files appear; opening a project syncs it by itself',async t=>{
 const {s,p,source}=setup(t),calls=[];
 toolFetch.setFetcher(fakeFetch(calls));
 tools.addCustom(s,'ayaz',{...base,link},null);
 tools.setState(s,'global','arkelab','u-ayaz-imp','on');
 const item=()=>tools.effective(s,p.id).find(x=>x.id==='u-ayaz-imp');
 assert.equal(item().state,'on');assert.equal(item().pending,true);
 assert.doesNotMatch(notes.markdown(s,p.id),/Impeccable link/);
 assert.ok(!(tools.plan(s,p.id).files||[]).some(f=>f.path.startsWith('.arkelab/tools/')));
 const result=await tools.syncContent(s,p.id);
 assert.deepEqual([result.fetched,result.failed,result.applied],[['u-ayaz-imp'],[],true]);
 assert.equal(fs.readFileSync(path.join(source,'.arkelab/tools/u-ayaz-imp/SKILL.md'),'utf8'),BODY);
 assert.equal(item().pending,undefined);
 assert.match(fs.readFileSync(path.join(source,'arkelab-scope.md'),'utf8'),/When polishing or critiquing an existing UI.*\.arkelab\/tools\/u-ayaz-imp\/SKILL\.md/);
 assert.equal((await tools.syncContent(s,p.id)).applied,false);
 assert.equal(calls.length,1);
});
test('automatic sync writes only inert files, never commands: hooks, MCP and plugin settings still need an approved plan',async t=>{
 const {s,p,source}=setup(t);
 toolFetch.setFetcher(fakeFetch([]));
 tools.addCustom(s,'ayaz',{...base,link},null);
 tools.addCustom(s,'ayaz',{...base,id:'lookup',type:'mcp',file:'README.md',runs:'Starts a sample search MCP server with npx.',mcp:{command:'npx',args:['-y','example-mcp']}},'content');
 tools.setState(s,'global','arkelab','a-ayaz','on');
 await tools.syncContent(s,p.id);
 assert.ok(fs.existsSync(path.join(source,'.arkelab/tools/u-ayaz-imp/SKILL.md')));
 for(const f of ['.mcp.json','.claude/settings.local.json','.gemini/settings.json'])assert.ok(!fs.existsSync(path.join(source,f)),f+' must not be written automatically');
 const plan=tools.plan(s,p.id);
 assert.ok(plan.files.some(f=>f.path==='.mcp.json'));
});
test('a failed download does not break the others or the agent start',async t=>{
 const {s,p}=setup(t);
 toolFetch.setFetcher(fakeFetch([],{ok:false}));
 tools.addCustom(s,'ayaz',{...base,link},null);tools.setState(s,'global','arkelab','u-ayaz-imp','on');
 const result=await tools.syncContent(s,p.id);
 assert.equal(result.failed.length,1);assert.match(result.failed[0].error,/HTTP 404/);
 assert.equal(tools.effective(s,p.id).find(x=>x.id==='u-ayaz-imp').pending,true);
});
test('sharing writes only the small manifest for a link, content too for hand-written tools, and the shared copy replaces the personal one',t=>{
 const {s,p,root}=setup(t);
 p.kind='arkelab-source';s.save();
 tools.addCustom(s,'ayaz',{...base,link},null);
 tools.addCustom(s,'ayaz',{...base,id:'manual',name:'Manually written'},'# content');
 const linked=tools.sharePlan(s,'u-ayaz-imp'),hand=tools.sharePlan(s,'u-ayaz-manual');
 assert.deepEqual(linked.files.map(f=>f.path),['plugins/ayaz/imp/manifest.json']);
 assert.deepEqual(hand.files.map(f=>f.path).sort(),['plugins/ayaz/manual/SKILL.md','plugins/ayaz/manual/manifest.json']);
 assert.equal(JSON.parse(linked.files[0].after).link.sha256,SHA);
 tools.addCustom(s,'local',{...base,id:'single'},'x');
 assert.throws(()=>tools.sharePlan(s,'u-local-single'),/team account/);
 tools.setState(s,'global','arkelab','u-ayaz-imp','on');
 // after sharing, the repo record is visible, the personal copy is hidden and the on state is inherited
 const shared=path.join(root,'shared');fs.mkdirSync(path.join(shared,'ayaz','imp'),{recursive:true});
 fs.writeFileSync(path.join(shared,'ayaz','imp','manifest.json'),JSON.stringify({...base,schema:1,author:'ayaz',link}));
 const original=plugins.load;t.after(()=>{plugins.load=original;});plugins.load=()=>original(shared);
 const ids=tools.effective(s,p.id).map(x=>x.id);
 assert.ok(ids.includes('p-ayaz-imp')&&!ids.includes('u-ayaz-imp'));
 assert.equal(tools.effective(s,p.id).find(x=>x.id==='p-ayaz-imp').state,'on');
});
