function entity(s,type,id){
  if(type==='global'&&id==='arkelab')return {id,name:'ArkeLab'};
  const item=type==='project'?s.data.projects.find(item=>item.id===id):null;
  if(!item)throw Error('Knowledge scope not found');return item;
}
function chain(s,projectId){
  const p=s.project(projectId);
  return [['global','arkelab'],['project',p.id]].map(([type,id])=>({type,id,name:entity(s,type,id).name,...(s.data.scopeNotes?.[type+':'+id]||{})}));
}
function markdown(s,projectId){
  const project=s.project(projectId), notes=s.data.scopeNotes||{}, own=notes['project:'+projectId]||{};
  const inherited=[notes['global:arkelab']].filter(item=>item?.purpose||item?.rules);
  const old=inherited.map(item=>[item.purpose,item.rules].filter(Boolean).join('\n')).join('\n').slice(0,1200);
  return '# ArkeLab project context\nThe company, the parent chain of the selected templates and the project team apply. Open detailed role/skill/workflow content with the index and single-record tools when needed.\n\n'
    +require('./company-system.cjs').markdown(s,projectId)
    +`\n\n## Project: ${project.name}\n${(own.purpose||'').slice(0,1500)}\n${(own.rules||'').slice(0,2500)}`
    +(old?'\n\n## Rules carried over from the old scope\n'+old:'')
    +toolRules(s,projectId);
}
function toolRules(s,projectId,includeOnDemand=true){
  const rules=require('./tool-catalog.cjs').activeRules(s,projectId)
    .filter(item=>includeOnDemand||item.mode==='always');
  if(!rules.length)return '';
  // Behavior rules always apply; skills/MCP/hooks/documents are only called on their trigger. With many records the lines get shorter so the context does not bloat.
  const cap=rules.length>12?140:260,line=item=>'- '+item.title+': '+(item.rule.length>cap?item.rule.slice(0,cap-1)+'…':item.rule);
  const always=rules.filter(item=>item.mode==='always'),onDemand=rules.filter(item=>item.mode!=='always');
  return '\n## Active tool rules\n'
    +(always.length?'### Always applies\n'+always.map(line).join('\n')+'\n':'')
    +(onDemand.length?'### Call when needed\nUse only in the stated situation; don\'t load or read it for other work. For details use context.search or the stated file.\n'+onDemand.map(line).join('\n')+'\n':'');
}

function startupRules(s, projectId) {
  const notes = s.data.scopeNotes || {};
  const global = notes['global:arkelab'];
  const project = notes['project:' + projectId];
  const required = [
    require('./company-system.cjs').startupRules(s, projectId),
    global?.rules ? '## General rules\n' + global.rules.slice(0, 1200) : '',
    project?.rules ? '## Project rules\n' + project.rules.slice(0, 2500) : '',
    toolRules(s, projectId, false).trim(),
  ];
  return required.filter(Boolean).join('\n\n');
}

function validate(values){
  if(!values||Object.keys(values).some(key=>!['purpose','rules','tools','toolDefs'].includes(key)))throw Error('Invalid purpose or rule fields');
  for(const key of ['purpose','rules'])if(typeof values[key]!=='string'||values[key].length>(key==='purpose'?1500:6000)||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(values[key]))throw Error('Invalid purpose or rule text');
  if(values.tools!==undefined)require('./tool-catalog.cjs').validateTools(values.tools);
  if(values.toolDefs!==undefined)require('./tool-catalog.cjs').validateToolDefs(values.toolDefs);
  return values;
}
function save(s,type,id,values){
  entity(s,type,id);validate(values);
  s.data.scopeNotes||={};const tools=values.tools??s.data.scopeNotes[type+':'+id]?.tools,toolDefs=values.toolDefs??s.data.scopeNotes[type+':'+id]?.toolDefs;
  s.data.scopeNotes[type+':'+id]={purpose:values.purpose.trim(),rules:values.rules.trim(),...(tools&&Object.keys(tools).length?{tools:structuredClone(tools)}:{}),...(toolDefs&&toolDefs.length?{toolDefs:structuredClone(toolDefs)}:{})};return s.save();
}
async function research(s,type,id,query){
  entity(s,type,id);
  return githubCandidates(query);
}
async function githubCandidates(query){
  if(typeof query!=='string'||query.trim().length<2||query.length>100||/[\r\n\x00-\x1f]/.test(query))throw Error('Enter 2–100 character general search words for GitHub');
  const rows=await Promise.allSettled(['skill','mcp','hook'].map(async kind=>{
    const q=query.trim()+' '+kind+' stars:>=50 archived:false';
    const response=await fetch('https://api.github.com/search/repositories?sort=stars&order=desc&per_page=5&q='+encodeURIComponent(q),{headers:{Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('GitHub search: HTTP '+response.status);
    const data=await response.json();
    return {kind,items:(data.items||[]).map(repo=>({name:repo.full_name,url:repo.html_url,stars:repo.stargazers_count,updatedAt:repo.pushed_at,license:repo.license?.spdx_id||'Not specified',description:repo.description?.slice(0,400)||''}))};
  }));
  return {checkedAt:new Date().toISOString(),query,results:rows.filter(r=>r.status==='fulfilled').map(r=>r.value),errors:rows.filter(r=>r.status==='rejected').map(r=>r.reason.message)};
}
module.exports={entity,chain,markdown,toolRules,startupRules,save,research,validate,githubCandidates};
