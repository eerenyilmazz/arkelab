import {_electron as electron} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'arke-briefing-ui-'));
const env={...process.env,ARKELAB_DATA_DIR:path.join(root,'data')};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({args:['.'],env});
try{
 const page=await app.firstWindow();
 await page.getByRole('button',{name:'Overview',exact:true}).waitFor();
 await app.evaluate(({app})=>{
  const p=process.getBuiltinModule('node:path');
  const req=process.getBuiltinModule('node:module').createRequire(p.join(app.getAppPath(),'electron','main.cjs'));
  req('./branch-reviews.cjs').BranchReviews.prototype.execute=async()=>JSON.stringify({summary:'ArkeLab records were reviewed today.',done:['A task was completed.'],doing:['Project work is ongoing.'],next:['Plan the next task.'],attention:[]});
 });
 await page.getByRole('button',{name:'Overview',exact:true}).click();
 await page.getByRole('button',{name:'Create briefing'}).click();
 await page.getByText('ArkeLab records were reviewed today.').waitFor();
 assert.equal(await page.getByRole('heading',{name:'Daily briefing'}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Regenerate'}).count(),1);
 await page.screenshot({path:path.join(root,'briefing.png'),fullPage:true});
 console.log('PASS daily briefing UI',path.join(root,'briefing.png'));
}finally{await app.close();}
