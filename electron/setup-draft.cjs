function draft(s,a){
 if(a.type!=='project'||typeof a.name!=='string'||!a.name.trim()||a.name.length>80||typeof a.purpose!=='string'||a.purpose.length>1500)throw Error('Invalid name or job description');
 if(!a.existingId&&a.direct&&!a.adviceId)throw Error('Finish the AI review before adding the project directly');
 let rules='',tools={};
 if(a.adviceId){
  const record=s.data.setupAdvice?.find(r=>r.id===a.adviceId);
  if(!record||record.status!=='completed'||record.type!==a.type||record.name!==a.name.trim()||record.purpose!==a.purpose.trim())throw Error('The job description changed; prepare the AI suggestions again');
  if(!Array.isArray(a.selected)||new Set(a.selected).size!==a.selected.length||a.selected.some(id=>!record.suggestions.some(item=>item.id===id)))throw Error('Invalid suggestion choice');
  const chosen=record.suggestions.filter(item=>a.selected.includes(item.id));
  for(const item of chosen)if(item.kind==='catalog'){require('./tool-catalog.cjs').entry(item.toolId);tools[item.toolId]='on';}
  rules=chosen.filter(item=>item.kind!=='catalog').map(item=>item.kind==='rule'?'- '+item.text:`- Suggested ${item.kind}: ${item.title} — ${item.url}. ${item.reason} (Selected; nothing installed.)`).join('\n');
 }
 if(rules.length>6000)throw Error('The selected suggestions are too long; remove a few and try again');
 require('./scope-notes.cjs').validate({purpose:a.purpose.trim(),rules});return {name:a.name.trim(),purpose:a.purpose.trim(),rules,tools};
}
module.exports={draft};
