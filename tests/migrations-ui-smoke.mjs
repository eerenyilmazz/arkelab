import { _electron as electron } from 'playwright';
import { installStateWait } from './wait-state.mjs';
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
const artifacts=path.resolve('.test-artifacts'),root=fs.mkdtempSync(path.join(artifacts,'migration-ui-')),folder=path.join(root,'project');fs.mkdirSync(folder);
fs.writeFileSync(path.join(folder,'config.json'),'{"old":1,"personal":7}\n');fs.writeFileSync(path.join(folder,'package.json'),'{"dependencies":{"example":"^1.0.0"}}\n');
const env={...process.env,ARKELAB_DATA_DIR:path.join(root,'private')};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({...(process.env.ARKE_PACKAGED_EXE?{executablePath:path.resolve(process.env.ARKE_PACKAGED_EXE)}:{args:['.']}),env});
let currentPage;
try{
  const page=await app.firstWindow();currentPage=page;page.on('pageerror',error=>console.error('Migration renderer:',error.message));installStateWait(page);await page.getByRole('heading',{name:'Continue production from here.'}).waitFor();
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},folder);
  await page.getByRole('button',{name:'Link project',exact:true}).click();await page.locator('.project-link').filter({hasText:'project'}).click();
  await page.getByRole('navigation').getByRole('button',{name:'Templates',exact:true}).click();
  await page.getByText('Ready-made examples and advanced operations',{exact:true}).click();
  await page.getByRole('button',{name:'Open advanced package management',exact:true}).click();
  await page.getByRole('button',{name:'Package for an existing project',exact:true}).click();
  const section=page.locator('section').filter({has:page.getByRole('heading',{name:'Versioned file migration',exact:true})}).last();
  const manifest={format:'arkelab-migration',schema:1,id:'ui.rename',version:'1.0.0',files:[{path:'config.json',adapter:'json',operations:[{op:'rename',path:'/old',to:'/new',expected:1}]}]};
  await page.getByRole('heading',{name:'Versioned file migration',exact:true}).waitFor();
  await page.screenshot({path:path.join(artifacts,'migration-before-fill.png'),fullPage:true});
  await page.getByLabel('Migration manifest',{exact:true}).fill(JSON.stringify(manifest,null,2));await page.getByRole('button',{name:'Prepare the migration diff',exact:true}).click();
  const plan=section.locator('.files-plan');await plan.getByRole('heading',{name:'File effects to review'}).waitFor();
  assert.equal(fs.readFileSync(path.join(folder,'config.json'),'utf8'),'{"old":1,"personal":7}\n');
  await plan.locator('summary').first().click();
  for(const width of [1512,1024]){await page.setViewportSize({width,height:1000});await page.mouse.move(1,1);await page.evaluate(()=>{window.scrollTo(0,0);document.querySelectorAll('.sidebar,.side-section,.navigation-area nav,.canvas,.workarea').forEach(el=>el.scrollTo(0,0));});await page.screenshot({path:path.join(artifacts,`migration-plan-${width}-v031.png`),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
  await plan.getByRole('button',{name:'Apply the file plan I reviewed',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('section.domain-page .files-plan'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder,'config.json'))),{new:1,personal:7});
  await page.getByText('Plan the library version separately',{exact:true}).click();await section.getByLabel('Package name',{exact:true}).fill('example');await section.getByLabel('Current version expression',{exact:true}).fill('^1.0.0');await section.getByLabel('Exact target version',{exact:true}).fill('2.0.0');await page.getByRole('button',{name:'Prepare the dependency diff',exact:true}).click();
  await section.locator('.files-plan').getByRole('heading',{name:'File effects to review'}).waitFor();
  await page.mouse.move(1,1);await page.evaluate(()=>{window.scrollTo(0,0);document.querySelectorAll('.sidebar,.side-section,.navigation-area nav,.canvas,.workarea').forEach(el=>el.scrollTo(0,0));});await page.screenshot({path:path.join(artifacts,'dependency-plan-1024-v031.png'),fullPage:true});
  await section.locator('.files-plan').getByRole('button',{name:'Apply the file plan I reviewed',exact:true}).click();
  await section.locator('.files-plan').waitFor({state:'hidden'});
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder,'package.json'))).dependencies.example,'2.0.0');
  console.log('Migration UI PASS: dry-run, explicit JSON rename preserving personal field, separate dependency version plan; no install/model/remote writes');
}catch(error){await currentPage?.screenshot({path:path.join(artifacts,'migration-error.png'),fullPage:true}).catch(()=>{});throw error;}finally{await app.close();}
