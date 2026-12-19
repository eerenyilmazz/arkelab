import { launchOptions } from "../smoke-helpers.mjs";
import {_electron as electron} from 'playwright';
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
fs.mkdirSync(path.resolve('.test-artifacts'),{recursive:true});const root=fs.mkdtempSync(path.resolve('.test-artifacts/guidance-package-')),env={...process.env,ARKELAB_DATA_DIR:path.join(root,'app-data')};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch(launchOptions(env));
try{
 const result=await app.evaluate((_,root)=>{
  const req=process.mainModule.require.bind(process.mainModule),fs=req('node:fs'),path=req('node:path'),{Services}=req('./services.cjs'),{prepareAgentProject}=req('./agent-bootstrap.cjs'),{resources}=req('./agent-guidance.cjs');
  const folder=path.join(root,'fixture');fs.mkdirSync(folder);const s=new Services(path.join(root,'profile/state.json')),p=s.addProject(folder);fs.writeFileSync(path.join(folder,'AGENTS.md'),'# Keep my instructions\n');prepareAgentProject(s,p.id);
  const read=name=>fs.readFileSync(path.join(folder,name),'utf8');const first=read('arkelab-context.md');prepareAgentProject(s,p.id);
  return {guides:Object.entries(resources).every(([name,text])=>read(name)===text),count:Object.keys(resources).length,stable:first===read('arkelab-context.md'),preserved:read('AGENTS.md').startsWith('# Keep my instructions'),lean:first.length<3800};
 },root);
 assert.deepEqual(result,{guides:true,count:8,stable:true,preserved:true,lean:true});console.log('PASS: packaged desktop prepares all 8 optional guides, preserves custom rules and stays idempotent with compact context.');
}finally{await app.close();}
