import { msg } from './i18n.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ChevronDown,Search,Check,Layers} from 'lucide-react';
import {statusNames} from './workflow-flow.jsx';
import './workflow-picker.css';
const order=['attention','running','recent','idle'];
const groupNames={attention:'Needs attention',running:'Running',recent:'Recently used',idle:'Not run yet'};
const when=value=>value?new Date(value).toLocaleString('en-US',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
// One compact control instead of a list that grows sideways or downwards: search, grouped by what needs attention, plus the last few used.
export function WorkflowPicker({routines,runs,selected,onSelect}){
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[active,setActive]=useState(0),root=useRef(null),input=useRef(null);
  const rows=useMemo(()=>routines.map(r=>{const v=r.revisions.at(-1),last=runs.find(x=>x.routineId===r.id),state=last?.status||'';
    const group=['failed','interrupted'].includes(state)?'attention':['running','cancelling'].includes(state)?'running':last?'recent':'idle';
    return {id:r.id,name:v.name,purpose:v.purpose,steps:v.steps.length,state,at:last?.startedAt||'',group,template:!!r.templateId};}),[routines,runs]);
  const q=query.trim().toLowerCase();
  const visible=useMemo(()=>rows.filter(r=>!q||(r.name+' '+r.purpose).toLowerCase().includes(q)).sort((a,b)=>order.indexOf(a.group)-order.indexOf(b.group)||String(b.at).localeCompare(String(a.at))||a.name.localeCompare(b.name,'tr')),[rows,q]);
  const current=rows.find(r=>r.id===selected),recent=rows.filter(r=>r.at).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,3);
  useEffect(()=>{if(!open)return;setQuery('');setActive(0);input.current?.focus();
    const away=event=>{if(!root.current?.contains(event.target))setOpen(false);};document.addEventListener('mousedown',away);return ()=>document.removeEventListener('mousedown',away);},[open]);
  useEffect(()=>{setActive(0);},[q]);
  const pick=row=>{if(!row)return;onSelect(row.id);setOpen(false);};
  const keys=event=>{
    if(event.key==='Escape'){event.preventDefault();setOpen(false);}
    else if(event.key==='ArrowDown'){event.preventDefault();setActive(i=>Math.min(visible.length-1,i+1));}
    else if(event.key==='ArrowUp'){event.preventDefault();setActive(i=>Math.max(0,i-1));}
    else if(event.key==='Home'){event.preventDefault();setActive(0);}
    else if(event.key==='End'){event.preventDefault();setActive(visible.length-1);}
    else if(event.key==='Enter'){event.preventDefault();pick(visible[active]);}
  };
  return <div className="wf-picker" ref={root}>
    <button type="button" className="wf-trigger" aria-haspopup="listbox" aria-expanded={open} onClick={()=>setOpen(o=>!o)}>
      <span className="wf-dot-s" data-state={current?.state||undefined}/>
      <span className="wf-trigger-text"><strong>{current?current.name:msg("m_9ad8e96723a455a1")}</strong><small>{current?<>{current.steps}{msg("m_d6dd92c131c20ae1")}{current.at?' · '+when(current.at):''}</>:<>{rows.length}{msg("m_9ea068493d99da04")}</>}</small></span>
      <ChevronDown size={15} className="wf-chev"/>
    </button>
    {recent.length>0&&<div className="wf-recent" role="group" aria-label={msg("m_23a9eaaf836e25e3")}>{recent.map(r=><button type="button" key={r.id} className="wf-recent-chip" aria-pressed={r.id===selected} onClick={()=>onSelect(r.id)} title={r.purpose}><span className="wf-dot-s" data-state={r.state||undefined}/>{r.name}</button>)}</div>}
    <span className="wf-total"><Layers size={12}/>{rows.length}</span>
    {open&&<div className="wf-pop" role="dialog" aria-label={msg("m_9ad8e96723a455a1")} onKeyDown={keys}>
      <label className="wf-search"><Search size={14}/><input ref={input} value={query} onChange={event=>setQuery(event.target.value)} placeholder={msg("m_038b165ada58c031")} aria-label={msg("m_038b165ada58c031")} autoComplete="off" spellCheck={false}/></label>
      <ul role="listbox" aria-label={msg("m_2377f5c9d83d5d0d")}>
        {visible.map((row,index)=><React.Fragment key={row.id}>
          {(index===0||visible[index-1].group!==row.group)&&<li className="wf-group" role="presentation">{groupNames[row.group]}</li>}
          <li role="option" aria-selected={row.id===selected} className={'wf-option'+(index===active?' is-active':'')} onMouseEnter={()=>setActive(index)} onClick={()=>pick(row)} ref={el=>{if(el&&index===active){if(index===0&&el.parentElement)el.parentElement.scrollTop=0;else el.scrollIntoView?.({block:'nearest'});}}}>
            <span className="wf-dot-s" data-state={row.state||undefined}/>
            <span className="wf-option-text"><strong>{row.name}</strong><small>{row.purpose}</small></span>
            <span className="wf-option-meta">{row.template&&<em>{msg("m_970dbbd01996fa2e")}</em>}<small>{row.steps}{msg("m_d6dd92c131c20ae1")}</small>{row.state&&<small data-state={row.state}>{statusNames[row.state]||row.state}</small>}</span>
            {row.id===selected&&<Check size={14} className="wf-check"/>}
          </li>
        </React.Fragment>)}
        {!visible.length&&<li className="wf-none" role="presentation">{msg("m_d499c2ae0c9e71dc")}</li>}
      </ul>
    </div>}
  </div>;
}
