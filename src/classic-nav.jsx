import { msg } from './i18n.mjs';
import React from 'react';
// Each entry is a group: [id, label, Icon, views]. A group is selected when the current view is one of its views.
export function ClassicNav({nav,view,select,sessions}) {
  return <nav aria-label={msg("m_489a38bb4ae9f8f6")} className="classic-nav">
    {nav.map(([id,label,Icon,views=[id]])=>{const on=views.includes(view);return <button key={id} className={on?'selected':''} aria-current={on?'page':undefined} aria-label={label} title={label} onClick={()=>select(views[0])}>
      <Icon size={18}/>{label}
      {id==='terminal'&&sessions>0&&<span className="count">{sessions}</span>}
    </button>;})}
  </nav>;
}
