import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),{SetupAdvisor}=require('../electron/setup-advisor.cjs'),{draft}=require('../electron/setup-draft.cjs');
async function done(advisor,id){const deadline=Date.now()+5000;while(Date.now()<deadline){const value=advisor.get(id);if(value.status!=='running')return value;await new Promise(r=>setTimeout(r,10));}throw Error('Advisor timeout');}
test('optional advisor derives GitHub query, filters invented tools and applies only selected recommendations',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-advisor-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const s=new Services(path.join(root,'state.json')),advisor=new SetupAdvisor(s);t.after(()=>advisor.shutdown());
 let calls=0,queries=[];const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async url=>{queries.push(decodeURIComponent(url));return {ok:true,json:async()=>({items:[{full_name:'example/repo',html_url:'https://github.com/example/repo',stargazers_count:432,license:{spdx_id:'MIT'},pushed_at:'2026-10-21'}]})};};
 advisor.transport.execute=async(record,prompt)=>{calls++;return JSON.stringify(calls===1?{query:'react accessibility',rules:[{title:'Accessibility',text:'All interactions must be usable with the keyboard.',reason:'Showcase site goal'}]}:{tools:[{url:'https://github.com/example/repo',kind:'skill',reason:'Suitable for React UI work; check install compatibility.'},{url:'https://github.com/invented/tool',kind:'mcp',reason:'Not verified'}]});};
 assert.equal(calls,0);assert.equal(queries.length,0);
 const input={type:'project',name:'Web',purpose:'We build showcase sites',provider:'codex'};
 const start=advisor.start(input),record=await done(advisor,start.id);assert.equal(record.status,'completed');assert.equal(calls,2);assert.equal(queries.length,3);assert.ok(queries.every(q=>q.includes('react accessibility')));
 assert.equal(record.suggestions.length,2);assert.equal(record.suggestions[1].stars,432);
 const selected=draft(s,{...input,adviceId:record.id,selected:['rule-0']});assert.ok(selected.rules.includes('with the keyboard'));assert.ok(!selected.rules.includes('example/repo'));
 assert.throws(()=>draft(s,{...input,purpose:'Changed',adviceId:record.id,selected:['rule-0']}),/changed/);
 assert.throws(()=>draft(s,{...input,adviceId:record.id,selected:['unknown']}),/choice/);
 assert.equal(draft(s,{type:'project',name:'No AI',purpose:''}).rules,'');
 assert.throws(()=>advisor.start({type:'studio',name:'Web',purpose:'Web',provider:'codex'}),/Invalid setup type/);
});
test('cancelled consultation cannot continue into GitHub searches or a second model turn',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-advisor-cancel-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const s=new Services(path.join(root,'state.json')),advisor=new SetupAdvisor(s);
 let calls=0;advisor.transport.execute=async(record,prompt,model,endpoint,cwd,signal)=>{calls++;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true}));};
 const {id}=advisor.start({type:'project',name:'Web',purpose:'Web interfaces',provider:'codex'});advisor.cancel(id);assert.equal((await done(advisor,id)).status,'cancelled');assert.equal(calls,1);
});
test('direct project add requires completed advice; a normal project does not',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-project-advisor-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const s=new Services(path.join(root,'state.json')),advisor=new SetupAdvisor(s);t.after(()=>advisor.shutdown());
 assert.equal(draft(s,{type:'project',name:'Invoice',purpose:'Invoice tracking'}).rules,'');
 assert.throws(()=>draft(s,{type:'project',name:'Invoice',purpose:'Invoice tracking',direct:true}),/AI review/);
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});globalThis.fetch=async()=>({ok:true,json:async()=>({items:[]})});
 advisor.transport.execute=async()=>JSON.stringify({query:'invoice tracking',rules:[{title:'Security',text:'Protect invoice data.',reason:'Financial data'}]});
 const input={type:'project',name:'Invoice',purpose:'Invoice tracking',provider:'codex'};
 const record=await done(advisor,advisor.start(input).id);assert.equal(record.status,'completed');assert.equal(record.placement,undefined);
 assert.equal(draft(s,{...input,adviceId:record.id,selected:['rule-0']}).rules,'- Protect invoice data.');
 assert.throws(()=>draft(s,{...input,purpose:'Other work',adviceId:record.id,selected:[]}),/changed/);
});
