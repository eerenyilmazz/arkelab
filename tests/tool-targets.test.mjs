import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),tools=require('../electron/tool-catalog.cjs');
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-targets-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const a=path.join(root,'alpha'),b=path.join(root,'beta');fs.mkdirSync(a);fs.mkdirSync(b);
 const s=new Services(path.join(root,'data/state.json')),p1=s.addProject(a),p2=s.addProject(b);
 s.save();
 return {s,p1,p2};
}
test('ArkeLab-wide scope and every project can be picked and edited on its own',t=>{
 const {s,p1,p2}=setup(t);
 const list=tools.targets(s);
 assert.equal(list.global.id,'arkelab');
 assert.equal(list.studios,undefined);assert.equal(list.workspaces,undefined);
 const has=(items,expected)=>expected.every(e=>items.some(x=>JSON.stringify(x)===JSON.stringify(e)));
 assert.ok(has(list.projects,[{type:'project',id:p1.id,name:'alpha'},{type:'project',id:p2.id,name:'beta'}]));
 tools.setState(s,'project',p2.id,'ponytail','off');
 assert.equal(tools.view(s,'project',p2.id).tools.find(x=>x.id==='ponytail').state,'off');
 assert.equal(tools.view(s,'project',p1.id).tools.find(x=>x.id==='ponytail').state,'on');
});
test('a tool shows which other projects switch it on so it can be copied',t=>{
 const {s,p1,p2}=setup(t);
 tools.setState(s,'project',p2.id,'i-have-adhd','on');
 assert.deepEqual(tools.view(s,'project',p1.id).tools.find(x=>x.id==='i-have-adhd').elsewhere.map(x=>x.name),['beta']);
 assert.deepEqual(tools.view(s,'project',p2.id).tools.find(x=>x.id==='i-have-adhd').elsewhere,[]);
 // Turning on someone else's scoped tool in your own scope only changes your own scope.
 tools.setState(s,'project',p1.id,'i-have-adhd','on');
 assert.equal(s.data.projectTools[p2.id]['i-have-adhd'],'on');
 assert.equal(s.data.projectTools[p1.id]['i-have-adhd'],'on');
});
