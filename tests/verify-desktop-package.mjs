import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {createHash} from 'node:crypto';import vm from 'node:vm';
const require=createRequire(import.meta.url),asar=require('@electron/asar'),directory=path.resolve(process.argv[2]||'release/v0.16.0/win-unpacked'),resources=directory.endsWith('.app')?path.join(directory,'Contents','Resources'):path.join(directory,'resources'),archive=path.join(resources,'app.asar'),hash=value=>createHash('sha256').update(value).digest('hex');let count=0;
for(const entry of asar.listPackage(archive)){const name=entry.replace(/^[/\\]/,'').replaceAll('\\','/');if(!name.startsWith('electron/')||!name.endsWith('.cjs'))continue;const packed=asar.extractFile(archive,name.split('/').join(path.sep)),source=fs.readFileSync(path.resolve(name));if(hash(packed)!==hash(source))throw Error('Packaged source mismatch: '+name);new vm.Script(packed.toString('utf8'),{filename:name});count++;}
if(hash(fs.readFileSync(path.join(resources,'arke-tools','cli.cjs')))!==hash(fs.readFileSync('electron/cli.cjs')))throw Error('Agent CLI resource is stale');
if(hash(fs.readFileSync(path.join(resources,'arke-tools','task-gate-hook.cjs')))!==hash(fs.readFileSync('electron/task-gate-hook.cjs')))throw Error('Agent hook dependency is missing or stale');
if(hash(fs.readFileSync(path.join(resources,'build-retention.cjs')))!==hash(fs.readFileSync('electron/build-retention.cjs')))throw Error('Updater build cleanup resource is missing or stale');
const packedFiles = new Set(asar.listPackage(archive).map(entry => entry.replace(/^[/\\]/, '').replaceAll('\\', '/')));
for (const rendererDependency of ['react', 'three', 'hls.js', 'lucide-react']) {
  if (packedFiles.has('node_modules/' + rendererDependency))
    throw Error('Bundled renderer dependency also shipped as a Node module: ' + rendererDependency);
}
console.log('PASS: '+count+' packaged backend modules match source and parse; agent CLI and hook resources match.');

let guideCount=0;
for(const entry of asar.listPackage(archive)){const name=entry.replace(/^[/\\]/,'').replaceAll('\\','/');if(!name.startsWith('electron/agent-guides/')||!Object.hasOwn(require('../electron/agent-guidance.cjs').resources,'arkelab-agent/'+name.slice('electron/agent-guides/'.length)))continue;if(hash(asar.extractFile(archive,name.split('/').join(path.sep)))!==hash(fs.readFileSync(path.resolve(name))))throw Error('Packaged agent guide mismatch: '+name);guideCount++;}
const requiredGuides=Object.keys(require('../electron/agent-guidance.cjs').resources).length;if(guideCount!==requiredGuides)throw Error('Missing packaged agent guides');console.log('PASS: '+guideCount+' on-demand agent guides match source.');
