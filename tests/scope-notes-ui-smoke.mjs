import {_electron as electron} from 'playwright';
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs');
const root=fs.mkdtempSync(path.resolve('.test-artifacts/scope-ui-')),source=path.join(root,'source'),data=path.join(root,'data');fs.mkdirSync(source);
const s=new Services(path.join(data,'state.json')),p=s.addProject(source);
if(process.env.ARKE_SCOPE_SHARE_TEST){s.data.sharedProjectNotes=[{id:'test-shared-note',workspaceId:p.workspaceId,key:'common-project-v1',name:'Shared project',notes:{purpose:'Shared project purpose',rules:'Shared project rule'}}];s.save();}
const env={...process.env,ARKELAB_DATA_DIR:data};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({executablePath:path.resolve(process.env.ARKE_PACKAGED_EXE||'release/v0.11.0/win-unpacked/ArkeLab Dev.exe'),env});
try{
 await app.evaluate(()=>{const original=globalThis.fetch;globalThis.scopeCalls=0;globalThis.fetch=async(url,...args)=>{if(String(url).startsWith('https://api.github.com/search/repositories')){globalThis.scopeCalls++;return {ok:true,json:async()=>({items:[{full_name:'example/skill',html_url:'https://github.com/example/skill',stargazers_count:321,pushed_at:'2026-10-21',license:{spdx_id:'MIT'},description:'Fixture recommendation'}]})};}return original(url,...args);};});
 const page=await app.firstWindow();await page.getByLabel('Active project',{exact:true}).selectOption(p.id);
 const panel=page.locator('details').filter({has:page.locator('summary').filter({hasText:'Purpose, rules and research (optional)'})}).first();
 await panel.locator('summary').first().click();
 await panel.getByLabel('Short purpose',{exact:true}).fill('Accessible interfaces for showcase sites');
 await panel.getByLabel('Rules for this scope',{exact:true}).fill('Use existing components first.');
 await panel.getByRole('button',{name:'Save purpose and rules',exact:true}).click();
 await panel.getByRole('status').filter({hasText:'saved'}).waitFor();
 assert.equal(await app.evaluate(()=>globalThis.scopeCalls),0);
 await panel.getByLabel('GitHub search words',{exact:true}).fill('react accessibility');
 await panel.getByRole('button',{name:'Search GitHub candidates',exact:true}).click();
 await panel.getByText('skill',{exact:true}).waitFor();
 assert.equal(await app.evaluate(()=>globalThis.scopeCalls),3);
 assert.equal(await panel.getByRole('link',{name:'example/skill',exact:true}).count(),3);
 assert.ok((await panel.innerText()).includes('321'));
 const saved=JSON.parse(fs.readFileSync(path.join(data,'state.json'),'utf8'));assert.equal(saved.scopeNotes['project:'+p.id].purpose,'Accessible interfaces for showcase sites');
 if(process.env.ARKE_SCOPE_SHARE_TEST){
  await panel.getByText('Share project notes or take from shared notes',{exact:true}).click();
  await panel.getByLabel('Shared project key',{exact:true}).fill('source-v1');
  assert.equal(await panel.getByRole('button',{name:'Share these project notes with the team',exact:true}).isEnabled(),true);
  await panel.getByRole('button',{name:'Take into this project (replaces existing notes)',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'The shared notes you chose'}).waitFor();
  assert.equal(await panel.getByLabel('Short purpose',{exact:true}).inputValue(),'Shared project purpose');
 }
 await page.setViewportSize({width:940,height:850});await page.screenshot({path:path.resolve('.test-artifacts/scope-notes-940.png'),fullPage:true});
 console.log('PASS: packaged purpose/rules save, no automatic network call, explicit GitHub candidates rendered with verified fixture fields.');
}finally{await app.close();}
