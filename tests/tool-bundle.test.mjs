import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),tools=require('../electron/tool-catalog.cjs'),toolFetch=require('../electron/tool-fetch.cjs'),notes=require('../electron/scope-notes.cjs');
const COMMIT='d'.repeat(40),DIR='skills/pack';
const FILES={'SKILL.md':'# Studio skill\nuse scripts/run.py\n','scripts/run.py':'print(1)\n'};
const fakeGithub=(calls)=>async(url)=>{const u=String(url);calls.push(u);
 if(u.includes('/git/trees/'))return {ok:true,status:200,json:async()=>({truncated:false,tree:Object.keys(FILES).map(n=>({path:DIR+'/'+n,type:'blob',mode:'100644',sha:toolFetch.blobSha(Buffer.from(FILES[n])),size:Buffer.byteLength(FILES[n])}))}),headers:{get:()=>null}};
 if(u.includes('/commits/'))return {ok:true,status:200,json:async()=>({sha:COMMIT}),headers:{get:()=>null}};
 const rel=u.split('/'+DIR+'/')[1];if(!(rel in FILES))return {ok:false,status:404};
 return {ok:true,status:200,arrayBuffer:async()=>new Uint8Array(Buffer.from(FILES[rel])).buffer,headers:{get:()=>null}};};
const base={id:'pack',name:'Package skill',type:'skill',summary:'A multi-file skill package specific to the studio.',pros:'Works the same for everyone using the studio.',cons:'The content must be downloaded on first use.',file:'SKILL.md',trigger:'When doing studio-specific UI work.'};
function world(t,name){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-bundle-'+name+'-'));t.after(()=>{toolFetch.setFetcher(null);fs.rmSync(root,{recursive:true,force:true});});
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 s.save();
 return {s,p,source,root};
}
test('switching it off or back to inherit removes the definition from the record; removing the tool cleans it',async t=>{
 const {s}=world(t,'a');
 toolFetch.setFetcher(fakeGithub([]));
 await tools.addLinked(s,'burak',{...base,link:{repo:'o/r',ref:'main',path:DIR}});
 tools.setState(s,'global','arkelab','u-burak-pack','on');
 assert.equal(s.data.scopeNotes['global:arkelab'].toolDefs.length,1);
 tools.setState(s,'global','arkelab','u-burak-pack','off');
 assert.equal(s.data.scopeNotes['global:arkelab'].toolDefs,undefined);assert.equal(s.data.scopeNotes['global:arkelab'].tools['u-burak-pack'],'off');
 tools.setState(s,'global','arkelab','u-burak-pack','on');tools.removeCustom(s,'burak','u-burak-pack');
 assert.equal(s.data.scopeNotes['global:arkelab'].toolDefs,undefined);assert.equal(s.data.scopeNotes['global:arkelab'].tools['u-burak-pack'],undefined);
});
test('only inert tools can be bundled into a shared record: hooks, MCP and large hand-written content are refused before any state is written',t=>{
 const {s}=world(t,'a');
 tools.addCustom(s,'burak',{...base,id:'big'},'x'.repeat(4001));
 tools.addCustom(s,'burak',{...base,id:'hk',type:'hook',file:'README.md',runs:'Runs a local script before every tool call.',hook:{event:'Stop',command:'node a.cjs'}},'description');
 tools.addCustom(s,'burak',{...base,id:'mc',type:'mcp',file:'README.md',runs:'Starts a sample search MCP server with npx.',mcp:{command:'npx',args:['-y','x']}},'description');
 tools.addCustom(s,'burak',{...base,id:'small'},'# short content');
 assert.throws(()=>tools.setState(s,'global','arkelab','u-burak-big','on'),/[Aa]t most 4000 characters/);
 assert.throws(()=>tools.setState(s,'global','arkelab','u-burak-hk','on'),/documents and skills/);
 assert.throws(()=>tools.setState(s,'global','arkelab','u-burak-mc','on'),/documents and skills/);
 assert.equal(s.data.scopeNotes?.['global:arkelab']?.tools,undefined);
 tools.setState(s,'global','arkelab','u-burak-small','on');
 assert.equal(s.data.scopeNotes['global:arkelab'].toolDefs[0].content,'# short content');
 // hooks and MCP at the project level (personal) stay free
 tools.setState(s,'project',s.data.projects[0].id,'u-burak-hk','on');
 assert.equal(s.data.projectTools[s.data.projects[0].id]['u-burak-hk'],'on');
});
test('definitions are validated wherever a note is accepted, and note edits keep them',async t=>{
 const {s}=world(t,'a');
 toolFetch.setFetcher(fakeGithub([]));
 await tools.addLinked(s,'burak',{...base,link:{repo:'o/r',ref:'main',path:DIR}});
 tools.setState(s,'global','arkelab','u-burak-pack','on');
 const good=s.data.scopeNotes['global:arkelab'].toolDefs[0];
 const bad=(defs,re)=>assert.throws(()=>notes.validate({purpose:'',rules:'',toolDefs:defs}),re);
 bad([{...good,extra:1}],/[Ii]nvalid/);
 bad([good,good],/Duplicate/);
 bad(Array.from({length:21},(_,i)=>({manifest:{...good.manifest,id:'t'+i}})),/at most 20/);
 bad([{manifest:{...good.manifest,type:'hook'}}],/documents and skills/);
 bad([{manifest:{...good.manifest,link:{...good.manifest.link,ref:'main'}}}],/40-character commit/);
 bad('x',/at most 20/);
 // editing the note keeps the definitions
 notes.save(s,'global','arkelab',{purpose:'General work',rules:'rule'});
 assert.equal(s.data.scopeNotes['global:arkelab'].toolDefs.length,1);assert.equal(s.data.scopeNotes['global:arkelab'].tools['u-burak-pack'],'on');
});
