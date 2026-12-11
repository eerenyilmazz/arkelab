import { msg } from './i18n.mjs';
import React from 'react';
export function ClassicNav({nav,view,select,sessions}) {
  return <nav aria-label={msg("m_489a38bb4ae9f8f6")} className="classic-nav">
    {nav.map(([id,label,Icon])=><button key={id} className={view===id?'selected':''} aria-current={view===id?'page':undefined} aria-label={label} title={label} onClick={()=>select(id)}>
      <Icon size={18}/>{label}
      {id==='terminal'&&sessions>0&&<span className="count">{sessions}</span>}
    </button>)}
  </nav>;
}
