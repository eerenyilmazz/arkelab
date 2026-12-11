import { msg } from './i18n.mjs';
import React, {useState} from 'react';
export function TerminalAssistant({state,project,session,navigate,call}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const active=session&&state.sessions.find(s=>s.id===session.id&&s.projectId===project&&s.status==='running'&&['codex','claude','gemini'].includes(s.provider));
  const request=async mode=>{
    setBusy(true);setNotice('');
    try{
      const result=await call('terminal:reuse-request',{id:active.id,mode});
      if(result){setNotice('The request was written to the selected agent terminal. Check the text and send with Enter. The agent will report the result when saving finishes.');setOpen(false);}
    }finally{setBusy(false);}
  };
  return <section className="terminal-assistant">
    <div className="actions">
      <button disabled={!active||busy} aria-expanded={open} onClick={()=>{setOpen(!open);setNotice('');}}>{msg("m_c6e4bb35a91e0c75")}</button>
      <button onClick={()=>navigate('templates')}>{msg("m_7aab6de4d35717c1")}</button>
      <button disabled={!active||busy} onClick={async()=>{setBusy(true);try{const result=await call('terminal:routine-request',{id:active.id,description:'Save the repeated daily work we did together in this session as a workflow that asks for variables if needed and later runs without calling a model. If the scope is unclear, ask me.'});if(result)setNotice('The workflow preparation request was written to the selected terminal. Send with Enter.');}finally{setBusy(false);}}}>{msg("m_7d9890c60b75e0c1")}</button>
      <button onClick={()=>navigate('routines')}>{msg("m_d6b3340ba570fd8b")}</button>
    </div>
    {!active&&<small>{msg("m_bb01dd46106bfa40")}</small>}
    {open&&active&&<section className="agent-setup">
      <h3>{msg("m_8956b18eb8446d1d")}</h3>
      <p>{msg("m_c9a6933eda977afc")}{active.name||active.provider}{msg("m_7a5b74d6289b16c1")}</p>
      <div className="actions">
        <button disabled={busy} onClick={()=>request('template')}>{msg("m_7e5bc54fd3436fa5")}</button>
        <button disabled={busy} onClick={()=>request('snapshot')}>{msg("m_de2f5e4d2f5fbfb5")}</button>
      </div>
      <p>{msg("m_90ae0a74c94f2589")}</p>
      <p>{msg("m_7b5ff0e53fc754d8")}</p>
    </section>}
    {notice&&<p role="status">{notice}</p>}
  </section>;
}
