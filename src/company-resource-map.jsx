import { msg } from './i18n.mjs';
import React, { useMemo, useState } from 'react';
import { ActiveTools } from './active-tools.jsx';

const resourceNames = { skills: 'Skill', hooks: 'Hook', workflows: 'Workflow' };

function pathOf(templates, id) {
  const names = [], seen = new Set();
  while (id && !seen.has(id)) {
    seen.add(id);
    const item = templates.find(entry => entry.id === id);
    if (!item) break;
    names.unshift(item.name);
    id = item.parentId;
  }
  return names.join(' / ');
}

function ResourceBadges({ record, labels }) {
  const entries = Object.entries(resourceNames).flatMap(([key, type]) => (record.resources?.[key] || []).map(id => ({ id, type, key })));
  return <div className="crm-resources">{entries.length ? entries.map(item => <span key={item.key + item.id}><b>{item.type}</b>{labels.get(item.id) || item.id}</span>) : <small>{msg("m_1ddaf94f6a30e1c4")}</small>}</div>;
}

function Record({ item, kind, templates, roles, labels }) {
  return <details className="crm-record"><summary><small>{kind === 'template' ? msg("m_482980ed1b4af7a1") + pathOf(templates, item.id) : kind === 'role' ? msg("m_51c9f7765e1a31b0") : msg("m_e7618d5bc302c93b")}</small><strong>{item.name}</strong><span>{item.purpose || msg("m_1f95ff2539158d8e")}</span><ResourceBadges record={item} labels={labels}/></summary><div className="crm-record-body"><div><strong>{msg("m_7eae2b7b248df1c3")}</strong><p>{item.rules || msg("m_6cfdb3fc4f116e23")}</p></div>{kind === 'template' && <div><strong>{msg("m_21ffe93480fbeaa7")}</strong><p>{item.suggestedRoleIds?.length ? item.suggestedRoleIds.map(id => roles.find(role => role.id === id)?.name || id).join(' · ') : msg("m_cabd145e8abd6a13")}</p></div>}{kind === 'role' && <div><strong>{msg("m_5e2c614c23f02239")}</strong><p>{item.preferredProvider === 'claude' ? msg("m_0615570f9ea13694") : msg("m_616efbe96852d8c9")} · {item.models?.[item.preferredProvider || 'codex']?.model || msg("m_8c70b26947c0c402")}</p></div>}</div></details>;
}

export function CompanyResourceMap({ company, brief, tools, globalTools = [], globalNotes, workflows, projectName, onOpenCompany }) {
  const [scope, setScope] = useState('project');
  const [query, setQuery] = useState('');
  const labels = useMemo(() => new Map([...tools.map(item => [item.id, item.title || item.name]), ...workflows.map(item => [item.id, item.name])]), [tools, workflows]);
  if (!company) return <p className="quiet-empty">{msg("m_f2b519705ec74f04")}</p>;
  const source = scope === 'project' ? { templates: brief?.templates || [], roles: brief?.roles || [], addons: brief?.addons || [] } : company;
  const matches = item => (item.name + ' ' + item.purpose + ' ' + item.rules + ' ' + Object.values(item.resources || {}).flat().map(id => labels.get(id) || id).join(' ')).toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr'));
  const groups = [['template', 'Templates', source.templates || []], ['role', 'Roles', source.roles || []], ['addon', 'Add-on packages', source.addons || []]];
  return <section className="company-resource-map">
    <div className="crm-flow"><span><b>1</b>{msg("m_e376feb2d7b5143b")}</span><span><b>2</b>{msg("m_a1b41b1ea696955e")}</span><span><b>3</b>{msg("m_ba3b9c39d72abecd")}</span></div>
    <div className="crm-heading"><div><h2>{msg("m_865f6650c4de63ed")}</h2><p>{msg("m_4718d699f6376d62")}</p></div><button type="button" onClick={onOpenCompany}>{msg("m_080959b4f136dfb4")}</button></div>
    <div className="crm-controls"><div role="group" aria-label={msg("m_320dd3236af21062")}><button type="button" aria-pressed={scope === 'project'} onClick={() => setScope('project')}>{msg("m_5dd4921f6c8cc285")}</button><button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>{msg("m_8b7c60d9a23d5261")}</button></div><label>{msg("m_0fa83cd25ed33909")}<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={msg("m_2b9538aa1e4b4671")} /></label></div>
    <section className="crm-company"><strong>{msg("m_9769724cbf0d6209")}</strong>
      <details><summary>{msg("m_670efe6958c745a7")}</summary><p>{company.rules || msg("m_fa394e54c3ca9b19")}</p></details>
      {globalNotes?.rules && <details><summary>{msg("m_09987d754ffe10ee")}</summary><p>{globalNotes.rules}</p></details>}
      <details open><summary>{msg("m_27a49a699167a593")}{tools.filter(item => item.state === 'on').length}</summary><ActiveTools tools={tools} /></details>
    </section>
    {scope === 'project' && /^.+-arke-\d+$/i.test(projectName || '') && <p className="crm-legacy-note"><strong>{projectName}</strong>{msg("m_3a4bf7efc76675fa")}</p>}
    {scope === 'project' && <p className="crm-scope-note">{brief ? msg("m_6806c9a285b3a9e8", { value0: (projectName || 'Selected project'), value1: (source.templates.length), value2: (source.roles.length), value3: (source.addons.length) }) : msg("m_76c6fef25abdf4a8")}</p>}
    {groups.map(([kind, title, items]) => <section className="crm-group" key={kind}><h3>{title}</h3><div>{items.filter(matches).length ? items.filter(matches).map(item => <Record key={item.id} item={item} kind={kind} templates={company.templates || []} roles={company.roles || []} labels={labels}/>) : <p className="quiet-empty">{query ? msg("m_7d7b21e97cde94d5") : msg("m_533b6e4fe36825f1", { value0: (title.toLocaleLowerCase('tr')) })}</p>}</div></section>)}
  </section>;
}
