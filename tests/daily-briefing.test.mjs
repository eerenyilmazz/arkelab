import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {Services}=require('../electron/services.cjs');
const {DailyBriefing,snapshot,parse}=require('../electron/daily-briefing.cjs');

test('daily briefing stays idle until requested and summarizes bounded project facts with Luna',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-briefing-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const s=new Services(path.join(root,'state.json'));
 s.data.projects=[{id:'p',name:'Invoice',path:root,kind:'project'}];
 s.data.tasks=[{id:'t',projectId:'p',key:'ARKE-1',title:'Finish the invoice flow',status:'in_progress',history:[{at:new Date().toISOString(),field:'status',from:'todo',to:'in_progress'}]}];
 const facts=await snapshot(s);assert.equal(facts.projects[0].name,'Invoice');assert.equal(facts.active[0].key,'ARKE-1');assert.equal(facts.changes.length,1);assert.ok(!JSON.stringify(facts).includes(root));
 const briefing=new DailyBriefing(s);t.after(()=>briefing.shutdown());let calls=0;
 briefing.transport.execute=async(record,prompt,model)=>{calls++;assert.equal(model,'gpt-6-luna');assert.ok(prompt.includes('ARKE-1'));return JSON.stringify({summary:'Invoice work is ongoing.',done:[],doing:['ARKE-1 is in progress.'],next:[],attention:[]});};
 assert.equal(calls,0);const {id}=briefing.start();
 const deadline=Date.now()+3000;while(briefing.get(id).status==='running'&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));
 const record=briefing.get(id);assert.equal(record.status,'completed');assert.equal(record.result.doing[0],'ARKE-1 is in progress.');assert.equal(calls,1);assert.equal(briefing.latest().id,id);
 assert.throws(()=>parse('{"summary":"x","done":[1],"doing":[],"next":[],"attention":[]}'),/[Ii]nvalid/);
});
