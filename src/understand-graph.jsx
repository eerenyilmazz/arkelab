import { msg } from './i18n.mjs';
import React,{useMemo,useState} from 'react';
import './understand-graph.css';

export function UnderstandGraph({graph,path}){
 const [query,setQuery]=useState(''),[layer,setLayer]=useState(''),[selected,setSelected]=useState(graph.nodes[0]?.id||''),[tour,setTour]=useState(0);
 const data=useMemo(()=>{
  const byId=new Map(graph.nodes.map(n=>[n.id,n]));
  const fileLayers=new Map();
  for(const l of graph.layers)for(const id of l.nodeIds||[]){const node=byId.get(id);if(node){fileLayers.set(id,l.id);if(node.filePath)fileLayers.set(node.filePath,l.id);}}
  const layerOf=n=>fileLayers.get(n.id)||fileLayers.get(n.filePath)||'';
  return {byId,layerOf};
 },[graph]);
 const matches=useMemo(()=>graph.nodes.filter(n=>(!layer||data.layerOf(n)===layer)&&(!query||[n.name,n.id,n.filePath,n.summary,...(n.tags||[])].join(' ').toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr')))),[graph,data,layer,query]);
 const node=data.byId.get(selected),connections=useMemo(()=>graph.edges.filter(e=>e.source===selected||e.target===selected),[graph,selected]);
 const open=id=>{setSelected(id);setTour(0);};
 const visitStep=step=>{setTour(step.order);const id=(step.nodeIds||[]).find(id=>data.byId.has(id));if(id)setSelected(id);};
 return <div className="nx-ua-graph">
  <header className="nx-ua-header"><strong>{graph.project?.name||msg("m_046237c61de45455")}</strong><span>{graph.nodes.length}{msg("m_25065c1a3439a4c3")}{graph.edges.length}{msg("m_c496be7abac74244")}{graph.layers.length}{msg("m_f2cca60ed7fa92be")}{graph.tour.length}{msg("m_ab83e76058a44331")}</span><small>{path}</small></header>
  <div className="nx-ua-body">
   <aside className="nx-ua-index"><label>{msg("m_994ae5ed53cc0abf")}<input aria-label={msg("m_994ae5ed53cc0abf")} value={query} onChange={e=>setQuery(e.target.value)} placeholder={msg("m_9dc4e62618668032")}/></label><label>{msg("m_304db21f017cfb61")}<select aria-label={msg("m_f3f1c6cf499113e2")} value={layer} onChange={e=>setLayer(e.target.value)}><option value="">{msg("m_9983779ccf27e876")}</option>{graph.layers.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><div className="nx-ua-results" role="list" aria-label={msg("m_8461cabcaba662e2")}><span>{matches.length}{msg("m_af1c4c715c1c1625")}</span>{matches.map(n=><button role="listitem" key={n.id} className={selected===n.id?'is-selected':''} onClick={()=>open(n.id)} title={n.id}><strong>{n.name}</strong><small>{n.type} · {n.filePath||n.id}</small></button>)}</div></aside>
   <main className="nx-ua-detail">{node?<><div className="nx-ua-node"><small>{node.type} · {data.layerOf(node)&&graph.layers.find(l=>l.id===data.layerOf(node))?.name}</small><h3>{node.name}</h3><p>{node.summary}</p><code>{node.filePath||node.id}{node.lineRange?.length===2?msg("m_7e1b2d78fa9db09e", { value0: (node.lineRange[0]), value1: (node.lineRange[1]) }):''}</code>{node.tags?.length>0&&<div className="nx-ua-tags">{node.tags.map(t=><span key={t}>{t}</span>)}</div>}</div><section className="nx-ua-links"><h4>{msg("m_074ed1d3ad440a7b")}{connections.length})</h4>{connections.length?connections.map((e,i)=>{const outgoing=e.source===selected,other=data.byId.get(outgoing?e.target:e.source);return <button key={`${e.source}:${e.target}:${e.type}:${i}`} onClick={()=>open(other.id)}><span>{outgoing?'→':'←'} {e.type}</span><strong>{other.name}</strong><small>{other.filePath||other.id}</small></button>;}):<p>{msg("m_a4f50a067038a1ae")}</p>}</section></>:<p>{msg("m_2cd48852dba7db13")}</p>}</main>
   <aside className="nx-ua-tour"><h4>{msg("m_12116b89e9ff5199")}</h4>{graph.tour.map(step=><button key={step.order} className={tour===step.order?'is-selected':''} onClick={()=>visitStep(step)}><strong>{step.order}. {step.title}</strong><small>{step.description}</small></button>)}{tour>0&&<p>{graph.tour.find(step=>step.order===tour)?.description}</p>}</aside>
  </div>
 </div>;
}
