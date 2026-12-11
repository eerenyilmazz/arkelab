import { msg } from './i18n.mjs';
import React from 'react';

const SCOPE_NAMES = { global: 'ArkeLab-wide', project: 'This project', default: 'Default (not chosen anywhere)' };
const kindOf = tool => tool.kind === 'skill' || tool.pluginType === 'skill' ? 'skill' : tool.pluginType || tool.kind || 'tools';

// Tools and rules that are switched on for a project, grouped by the level that switched them on.
// These are the same entries that end up in the agents' "Active tool rules" context.
export function activeToolGroups(tools) {
  const groups = tools.filter(item => item.state === 'on').reduce((acc, item) => { (acc[item.from?.type || 'default'] ||= []).push(item); return acc; }, {});
  return Object.entries(groups).sort(([a], [b]) => Object.keys(SCOPE_NAMES).indexOf(a) - Object.keys(SCOPE_NAMES).indexOf(b));
}

export function ActiveTools({ tools, empty = 'No active skills, hooks or rules. You can turn them on from the AI Tools screen.' }) {
  const groups = activeToolGroups(tools);
  if (!groups.length) return <p className="company-empty">{empty}</p>;
  return <>{groups.map(([scope, list]) => <section key={scope} className="active-tools-group"><h5>{SCOPE_NAMES[scope] || scope} ({list.length})</h5><ul>{list.map(item => <li key={item.id}><strong>{item.title || item.name || item.id}</strong> <small>{kindOf(item)}{item.rule ? msg("m_9402340e7f9df61e", { value0: (item.mode === 'always' ? 'always applies' : 'when needed') }) : ''}</small>{item.rule && <p>{item.rule}</p>}</li>)}</ul></section>)}</>;
}
