const fs=require('node:fs');
const path=require('node:path');
const names=['ArkeLab UX Preview.lnk','ArkeLab Previous Version.lnk','ArkeLab Personal.lnk'];
function cleanupShortcuts(folders,backupRoot,readLink){
  const removed=[];
  for(const folder of folders)for(const name of names){
    const file=path.join(folder,name);
    if(!fs.existsSync(file)||fs.lstatSync(file).isSymbolicLink())continue;
    let link;try{link=readLink(file);}catch{continue;}
    const target=link.target||link.TargetPath||'';
    const args=link.args||link.Arguments||'';
    if(!(/^ArkeLab(?: Dev)?\.exe$/i.test(path.win32.basename(target))||(/^powershell\.exe$/i.test(path.win32.basename(target))&&/-(?:File)\s+"[^"\r\n]*[\\/](?:launch-(?:main|previous|preview|ux-preview|[\d.]+)|personal-launcher|arkelab-launcher)\.ps1"\s*$/i.test(args))))continue;
    const backup=path.join(backupRoot,require('node:crypto').randomUUID(),name);
    fs.mkdirSync(path.dirname(backup),{recursive:true});
    fs.copyFileSync(file,backup,fs.constants.COPYFILE_EXCL);
    fs.unlinkSync(file);
    removed.push({file,backup});
  }
  return removed;
}
module.exports={cleanupShortcuts};
