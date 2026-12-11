import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs'),notes=require('../electron/scope-notes.cjs'),tools=require('../electron/tool-catalog.cjs'),plugins=require('../electron/plugin-catalog.cjs');
const good={schema:1,id:'review',name:'Code review',author:'ayaz',type:'skill',summary:'Applies a checklist in PR reviews.',pros:'Consistent review reduces missed bugs.',cons:'Can be needlessly long for small changes.',file:'SKILL.md',trigger:'When a checklist is needed while reviewing a PR.'};
function write(base,author,id,manifest,content='# Skill\nContent'){
 const dir=path.join(base,author,id);fs.mkdirSync(dir,{recursive:true});
 if(manifest)fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest));
 if(content!==null)fs.writeFileSync(path.join(dir,'SKILL.md'),content);return dir;
}
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-plugins-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const base=path.join(root,'plugins');fs.mkdirSync(base);
 const original=plugins.load;t.after(()=>{plugins.load=original;});plugins.load=()=>original(base);
 const source=path.join(root,'source');fs.mkdirSync(source);
 const s=new Services(path.join(root,'data/state.json')),p=s.addProject(source);
 s.save();
 return {s,p,base};
}
const state=(s,p,id)=>tools.effective(s,p.id).find(item=>item.id===id);
test('a complete manifest becomes an off-by-default catalog entry with its author',t=>{
 const {s,p,base}=setup(t);write(base,'ayaz','review',good);
 const item=state(s,p,'p-ayaz-review');
 assert.deepEqual([item.state,item.author,item.pluginType,item.kind],['off','ayaz','skill','repo-plugin']);
 assert.match(item.rule,/ayaz/);assert.match(item.rule,/\.arkelab\/tools\/p-ayaz-review\/SKILL\.md/);
 assert.ok(item.pros&&item.cons);
});
test('manifests without pros/cons, with a foreign author, traversal or hook type are rejected without breaking the rest',t=>{
 const {s,p,base}=setup(t);
 write(base,'ayaz','review',good);
 write(base,'eren','nocons',{...good,author:'eren',id:'nocons',cons:''});
 write(base,'eren','foreign',{...good,author:'ayaz',id:'foreign'});
 write(base,'eren','trav',{...good,author:'eren',id:'trav',file:'../../secret.md'});
 write(base,'eren','hooked',{...good,author:'eren',id:'hooked',type:'hook'});
 write(base,'eren','missing',{...good,author:'eren',id:'missing'},null);
 write(base,'eren','broken',null);
 const {plugins:ok,invalid}=plugins.load(base);
 assert.deepEqual(ok.map(x=>x.id),['p-ayaz-review']);assert.equal(invalid.length,6);
 assert.ok(invalid.some(x=>/What it runs/.test(x.error)));
 assert.ok(state(s,p,'p-ayaz-review'));assert.equal(state(s,p,'p-eren-nocons'),undefined);
});
test('plugins toggle per scope, an author toggle covers all of that author and a plugin choice overrides it',t=>{
 const {s,p,base}=setup(t);write(base,'ayaz','review',good);write(base,'ayaz','docs',{...good,id:'docs',type:'doc'});write(base,'eren','x1',{...good,author:'eren',id:'x1'});
 tools.setState(s,'global','arkelab','a-ayaz','on');
 assert.deepEqual([state(s,p,'p-ayaz-review').state,state(s,p,'p-ayaz-docs').state,state(s,p,'p-eren-x1').state],['on','on','off']);
 tools.setState(s,'global','arkelab','p-ayaz-docs','off');
 assert.equal(state(s,p,'p-ayaz-docs').state,'off');assert.equal(state(s,p,'p-ayaz-review').state,'on');
 tools.setState(s,'project',p.id,'a-ayaz','off');
 assert.equal(state(s,p,'p-ayaz-review').state,'off');
 assert.throws(()=>tools.setState(s,'global','arkelab','a-nobody','on'),/catalog/);
 const view=tools.view(s,'global','arkelab');
 assert.deepEqual(view.authors.map(a=>[a.author,a.count,a.state]),[['ayaz',2,'on'],['eren',1,'off']]);
});
test('only enabled plugins reach the scope markdown, labelled with their author',t=>{
 const {s,p,base}=setup(t);write(base,'ayaz','review',good);
 assert.ok(!notes.markdown(s,p.id).includes('Code review'));
 tools.setState(s,'global','arkelab','p-ayaz-review','on');
 const md=notes.markdown(s,p.id);assert.match(md,/Code review \(ayaz\)/);
});
