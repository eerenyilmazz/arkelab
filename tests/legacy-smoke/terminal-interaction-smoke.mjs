import { _electron as electron } from 'playwright';
import { installStateWait } from '../wait-state.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const artifacts=path.resolve('.test-artifacts'); fs.mkdirSync(artifacts,{recursive:true});
const data=fs.mkdtempSync(path.join(artifacts,'terminal-interaction-'));
const env={...process.env,ARKELAB_DATA_DIR:data};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({...process.env.ARKE_PACKAGED_EXE?{executablePath:path.resolve(process.env.ARKE_PACKAGED_EXE)}:{args:['.']},env});
let clipboardSaved=false;
let currentPage;
try {
  const page=await app.firstWindow();currentPage=page;installStateWait(page);page.on('dialog',dialog=>dialog.accept());page.on('pageerror',error=>console.error('Renderer:',error.message));
  await page.locator('.app').waitFor();
  await page.getByRole('button',{name:'Terminals',exact:true}).click();await page.getByRole('button',{name:'Shell',exact:true}).click();
  const input=page.locator('.xterm-helper-textarea');await input.focus();
  const session=await page.evaluate(async()=> (await window.arke.call('state')).sessions.at(-1));
  const output=async marker=>page.waitForFunction(async({id,marker})=>(await window.arke.call('terminal:buffer',{id})).includes(marker),{id:session.id,marker},{timeout:20000});
  // The output marker is not present in the typed input: echoes cannot pass these assertions.
  const encoded=Buffer.from('KEYBOARD_Zürich_ñandú_åøé').toString('base64');
  await page.keyboard.insertText(`Write-Output ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')))`);await page.keyboard.press('Enter');await output('KEYBOARD_Zürich_ñandú_åøé');
  await page.keyboard.press('Control+k');assert.equal(await page.locator('.palette').count(),0);
  // Preserve supported OS clipboard formats in main-process memory only; never log clipboard contents.
  clipboardSaved=await app.evaluate(({clipboard})=>{
    const known=['text/plain','text/html','text/rtf','image/png','image/bmp','image/tiff','text/uri-list'];
    if(clipboard.availableFormats().some(format=>!known.includes(format)))return false;
    globalThis.savedInteractionClipboard={text:clipboard.readText(),html:clipboard.readHTML(),rtf:clipboard.readRTF(),image:clipboard.readImage()};return true;
  });
  if(clipboardSaved){
    const first=Buffer.from('PASTE_FIRST_Å').toString('base64'),second=Buffer.from('PASTE_SECOND_Ø').toString('base64');
    await app.evaluate(({clipboard},{first,second})=>clipboard.writeText(`Write-Output ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${first}')))\r\nWrite-Output ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${second}')))`),{first,second});
    await input.focus();await page.keyboard.press('Control+Shift+v');
    await page.waitForFunction(async({id,second})=>(await window.arke.call('terminal:buffer',{id})).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/[\r\n]/g,'').includes(second),{id:session.id,second});
    await page.keyboard.press('Enter');await output('PASTE_FIRST_Å');await output('PASTE_SECOND_Ø');
    const pasted=await page.evaluate(id=>window.arke.call('terminal:buffer',{id}),session.id);
    assert.equal(pasted.split('PASTE_FIRST_Å').length-1,1,'clipboard text must not be pasted twice');
    assert.equal(pasted.split('PASTE_SECOND_Ø').length-1,1,'second pasted command executes once');
  }
  await page.keyboard.insertText('Start-Sleep -Seconds 30');await page.keyboard.press('Enter');await page.waitForTimeout(350);await page.keyboard.press('Control+c');
  await page.waitForFunction(async id=>{const text=(await window.arke.call('terminal:buffer',{id})).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'');return text.lastIndexOf('PS ')>text.lastIndexOf('Start-Sleep');},session.id);
  await input.focus();
  const after=Buffer.from('INTERRUPT_RETURNED').toString('base64');await page.keyboard.insertText(`Write-Output ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${after}')))`);await page.keyboard.press('Enter');await output('INTERRUPT_RETURNED');
  await page.evaluate(id=>window.arke.call('terminal:resize',{id,cols:100,rows:28}),session.id);await page.reload();await page.locator('.app').waitFor();
  assert.equal(await page.evaluate(async id=>(await window.arke.call('state')).sessions.find(s=>s.id===id).status,session.id),'running');
  await page.getByRole('navigation').getByRole('button',{name:/^Terminals/}).click();await page.mouse.move(1,1);
  await page.locator('.terminal-workspace').getByRole('button',{name:'shell',exact:true}).click();
  await page.locator('.xterm-helper-textarea').focus();
  const reconnected=Buffer.from('RECONNECTED_NATIVE_INPUT').toString('base64');await page.keyboard.insertText(`Write-Output ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${reconnected}')))`);await page.keyboard.press('Enter');await output('RECONNECTED_NATIVE_INPUT');
  await page.screenshot({path:path.join(artifacts,'terminal-interaction-v06.png'),fullPage:true});
  await page.evaluate(id=>window.arke.call('terminal:stop',{id}),session.id);
  console.log(`Terminal interaction PASS: real keyboard Unicode, Ctrl+K, Ctrl+C, resize/reload; multiline OS clipboard ${clipboardSaved?'PASS':'not tested: unsupported original format preserved'}; no native IME candidate-window claim`);
}catch(error){await currentPage?.screenshot({path:path.join(artifacts,'terminal-interaction-error.png'),fullPage:true}).catch(()=>{});throw error;}finally{
  if(clipboardSaved)await app.evaluate(({clipboard})=>{const data=globalThis.savedInteractionClipboard;if(data){if(data.image.isEmpty())delete data.image;clipboard.write(data);delete globalThis.savedInteractionClipboard;}}).catch(()=>{});
  await app.close();
}
