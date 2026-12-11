const fs=require('node:fs'),path=require('node:path');
const names=["mcp.cjs", "references/project.md", "references/board.md", "references/templates.md", "references/commands.md", "references/routines.md","references/usage.md", "references/extensions.md", "references/contribution.md", "skills/debugging/SKILL.md", "skills/skill-creator/SKILL.md"];
const resources=Object.fromEntries(names.map(name=>['arkelab-agent/'+name,fs.readFileSync(path.join(__dirname,'agent-guides',name),'utf8')]));
// Track only files whose previous generated content still matches. Custom edits win.
function effects(services,projectId){
 const hash=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
 const manifestPath='arkelab-agent/manifest.json',current=services.fileOptional(projectId,manifestPath);
 const previous=current.content?JSON.parse(current.content):{schema:1,files:{}};
 if(previous.schema!==1||!previous.files||Array.isArray(previous.files)||typeof previous.files!=='object')throw Error('The ArkeLab guide record is invalid; existing files were kept');
 const files={},result=[];
 for(const [path,after] of Object.entries(resources)){
  const before=services.fileOptional(projectId,path);
  if(before.content===null||before.content===after||before.hash===previous.files[path]){
   result.push({path,after,expectedHash:before.hash});files[path]=hash(after);
  }else if(Object.hasOwn(previous.files,path))files[path]=previous.files[path];
 }
 result.push({path:manifestPath,after:JSON.stringify({schema:1,files},null,2)+'\n',expectedHash:current.hash});
 return result;
}
module.exports={resources,effects};
