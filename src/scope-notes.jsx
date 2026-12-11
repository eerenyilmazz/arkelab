import { msg } from './i18n.mjs';
import React,{useState,useEffect} from 'react';
export function ScopeNotes({state,type,id,call,update,onConsult}){
 const initial=state.scopeNotes?.[type+':'+id]||{};
 const [purpose,setPurpose]=useState(initial.purpose||''),[rules,setRules]=useState(initial.rules||''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 useEffect(()=>{setPurpose(initial.purpose||'');setRules(initial.rules||'');},[initial.purpose,initial.rules]);
 const save=()=>update('scope:notes',{type,id,values:{purpose,rules}});
 return <details className="terminal-assistant scope-notes"><summary>{msg("m_9560462194f64857")}</summary>
  <label>{msg("m_cd26b5f92b0f2f7d")}<textarea aria-label={msg("m_cd26b5f92b0f2f7d")} value={purpose} onChange={e=>setPurpose(e.target.value)} maxLength={1500} rows={2}/></label>
  <label>{msg("m_b54a31883dfc5950")}<textarea aria-label={msg("m_b54a31883dfc5950")} value={rules} onChange={e=>setRules(e.target.value)} maxLength={6000} rows={3}/></label>
  <button disabled={busy} onClick={async()=>{if(await save())setNotice('Purpose and rules saved. A new agent session uses the current parent scope info.');}}>{msg("m_e6730d6acda2611a")}</button>
  <p>{msg("m_11c82b425e759bf6")}</p>
  <p>{type==='global'?msg("m_b8a3c7d0bfac89eb"):type==='project'?msg("m_6441dc1d0b99ee36"):msg("m_77ac776d8b82f32a")}</p>
  {onConsult&&<button onClick={async()=>{if(await save())onConsult();}}>{msg("m_5533b98ddf0c2e21")}</button>}
  {notice&&<p role="status">{notice}</p>}
 </details>;
}
