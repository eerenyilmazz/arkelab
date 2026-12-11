import {_electron as electron} from 'playwright';
import {installStateWait} from './wait-state.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{Services}=require('../electron/services.cjs');
const root=fs.mkdtempSync(path.resolve('.test-artifacts/session-reuse-ui-'));
const source=path.join(root,'project'),bin=path.join(root,'bin'),data=path.join(root,'data'),log=path.join(root,'input.json');
fs.mkdirSync(source);fs.mkdirSync(bin);
fs.writeFileSync(path.join(source,'package.json'),JSON.stringify({name:'fixture',scripts:{build:'node -e "console.log(1)"'}}));
const s=new Services(path.join(data,'state.json')),p=s.addProject(source);
const fake=path.join(bin,'fake.cjs');
fs.writeFileSync(fake,`const fs=require('fs');if(process.argv.includes('--version')){console.log('fixture-codex');process.exit(0);}process.stdin.setRawMode(true);process.stdout.write('\\x1b[?2004hREUSE_READY\\r\\n');let input='';process.stdin.on('data',chunk=>{input+=chunk.toString();fs.writeFileSync(${JSON.stringify(log)},JSON.stringify(input));if(input.includes('\\x03'))process.exit(0);});`);
fs.writeFileSync(path.join(bin,'codex.cmd'),`@echo off\r\n"${process.execPath}" "${fake}" %*\r\n`);
const env={...process.env,ARKELAB_DATA_DIR:data,PATH:bin+path.delimiter+process.env.PATH};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({executablePath:path.resolve(process.env.ARKE_PACKAGED_EXE||'release/v0.9.0/win-unpacked/ArkeLab Dev.exe'),env});
try{
 const page=await app.firstWindow();installStateWait(page);
 await page.getByLabel('Active project',{exact:true}).selectOption(p.id);
 await page.getByRole('navigation').getByRole('button',{name:/^Terminals/}).click();
 assert.equal(await page.getByRole('button',{name:'Prepare the project for the agent',exact:true}).count(),0);
 await page.locator('.terminal-toolbar').getByRole('button',{name:'Codex',exact:true}).click();
 await page.waitForFunction(async()=>{const state=await window.arke.call('state');return state.sessions.some(s=>s.provider==='codex'&&s.status==='running');},null,{timeout:30000});
 await page.waitForFunction(async()=>{const state=await window.arke.call('state');const session=state.sessions.find(s=>s.provider==='codex'&&s.status==='running');return (await window.arke.call('terminal:buffer',{id:session.id})).includes('REUSE_READY');},null,{timeout:30000});
 assert.ok(fs.existsSync(path.join(source,'AGENTS.md')));
 for(const [label,expected] of [['Create a script that asks for the details','mode="template"'],['Keep files as they are','mode="snapshot"']]){
   await page.getByRole('button',{name:'Save this job',exact:true}).click();
   await page.getByRole('button',{name:label,exact:true}).click();
   await page.getByRole('status').filter({hasText:'Send with Enter'}).waitFor();
   const deadline=Date.now()+10000;
   while(Date.now()<deadline&&(!fs.existsSync(log)||!JSON.parse(fs.readFileSync(log,'utf8')).includes(expected)))await new Promise(r=>setTimeout(r,100));
   assert.ok(JSON.parse(fs.readFileSync(log,'utf8')).includes(expected));
 }
 await page.setViewportSize({width:940,height:780});
 await page.getByRole('button',{name:'Save this job',exact:true}).click();
 await page.screenshot({path:path.resolve('.test-artifacts/session-reuse-940.png'),fullPage:true});
 await page.setViewportSize({width:1512,height:980});
 await page.screenshot({path:path.resolve('.test-artifacts/session-reuse-1512.png'),fullPage:true});
 console.log('PASS: automatic setup and both save choices reach the selected real PTY; no model call.');
}finally{await app.close();}
