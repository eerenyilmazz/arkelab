import {_electron as electron} from 'playwright';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
const root=fs.mkdtempSync(path.resolve('.test-artifacts/setup-ui-')),data=path.join(root,'data'),source=path.join(root,'source');fs.mkdirSync(source);
const env={...process.env,ARKELAB_DATA_DIR:data};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({executablePath:path.resolve('release/v0.13.0/win-unpacked/ArkeLab Dev.exe'),env});
try{
 await app.evaluate(({app,dialog},folder)=>{
  const nodeRequire=process.mainModule.require.bind(process.mainModule);
  const {BranchReviews}=nodeRequire(nodeRequire('node:path').join(app.getAppPath(),'electron/branch-reviews.cjs'));
  globalThis.setupTestCalls=0;
  BranchReviews.prototype.execute=async(record,prompt)=>{globalThis.setupTestCalls++;return JSON.stringify(prompt.includes('"query"')?{query:'react accessibility',rules:[{title:'Accessibility',text:'The UI must be usable with the keyboard.',reason:'Suitable for showcase sites.'},{title:'Other rule',text:'This will not be selected.',reason:'Optional'}]}:{tools:[{url:'https://github.com/example/skill',kind:'skill',reason:'Suitable for UI development.'}]});};
  const original=globalThis.fetch;globalThis.fetch=async(url,...args)=>String(url).startsWith('https://api.github.com/search/repositories')?{ok:true,json:async()=>({items:[{full_name:'example/skill',html_url:'https://github.com/example/skill',stargazers_count:321,pushed_at:'2026-10-21',license:{spdx_id:'MIT'}}]})}:original(url,...args);
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});
 },source);
 const page=await app.firstWindow();await page.getByRole('button',{name:'New studio',exact:true}).click();
 let wizard=page.getByRole('dialog');await wizard.getByLabel('Setup name',{exact:true}).fill('Web Guide');await wizard.getByLabel('Job description',{exact:true}).fill('We build accessible showcase sites.');
 assert.equal(await page.getByLabel('GitHub search words',{exact:true}).count(),0);assert.equal(await app.evaluate(()=>globalThis.setupTestCalls),0);
 await wizard.getByRole('button',{name:/Ask the AI/}).click();await wizard.getByRole('button',{name:'Evaluate my job description',exact:true}).click();
 await wizard.getByText('3 suggestions ready. Choose the ones you want to add.',{exact:true}).waitFor({timeout:15000});
 await wizard.getByRole('checkbox',{name:/Accessibility/}).check();
 await page.setViewportSize({width:940,height:850});await page.screenshot({path:path.resolve('.test-artifacts/setup-wizard-940.png'),fullPage:true});
 await wizard.getByRole('button',{name:'Create the studio and continue',exact:true}).click();
 await wizard.getByRole('heading',{name:'Define the workspace',exact:true}).waitFor();await wizard.getByLabel('Setup name',{exact:true}).fill('Showcase');await wizard.getByLabel('Job description',{exact:true}).fill('Campaign and product showcases');await wizard.getByRole('button',{name:'Create the workspace and continue',exact:true}).click();
 await wizard.getByRole('heading',{name:'Start your project',exact:true}).waitFor();await wizard.getByLabel('Setup name',{exact:true}).fill('landing-one');await wizard.getByRole('button',{name:'Choose and add folder',exact:true}).click();await wizard.waitFor({state:'hidden'});
 const state=await page.evaluate(()=>window.arke.call('state')),studio=state.studios.find(s=>s.name==='Web Guide'),workspace=state.workspaces.find(w=>w.name==='Showcase'),project=state.projects.find(p=>p.name==='landing-one');
 assert.equal(workspace.studioId,studio.id);assert.equal(project.workspaceId,workspace.id);assert.ok(state.scopeNotes['studio:'+studio.id].rules.includes('keyboard'));assert.ok(!state.scopeNotes['studio:'+studio.id].rules.includes('will not be selected'));assert.equal(await app.evaluate(()=>globalThis.setupTestCalls),2);
 await page.setViewportSize({width:1512,height:980});await page.screenshot({path:path.resolve('.test-artifacts/project-list-1512.png'),fullPage:true});await page.setViewportSize({width:940,height:780});
 const tree=page.getByRole('region',{name:'Studios and projects'});
 await tree.getByRole('button',{name:'landing-one',exact:true}).waitFor();
 const bounds=await tree.boundingBox(),entry=await tree.getByRole('button',{name:'landing-one',exact:true}).boundingBox();assert.ok(entry.y+entry.height<=bounds.y+bounds.height+1,'active project must not be clipped');
 await page.screenshot({path:path.resolve('.test-artifacts/project-list-940.png'),fullPage:true});
 assert.equal(await page.getByRole('button',{name:'Edit studios and areas',exact:true}).count(),0);
 console.log('PASS: guided studio/workspace/project flow, optional AI with automatic query, selected rules only, contextual sidebar.');
}finally{await app.close();}
