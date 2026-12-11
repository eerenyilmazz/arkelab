import { msg } from './i18n.mjs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Layers, Package, UserRound } from 'lucide-react';
import { ActiveTools, activeToolGroups } from './active-tools.jsx';
import { SetupWizard } from './setup-wizard.jsx';
import { templateForest } from './company-template-tree.mjs';
import './company-page.css';

const emptyResources = () => ({ skills: [], hooks: [], workflows: [] });
const newRecord = () => ({ name: '', purpose: '', rules: '', docs: [], resources: emptyResources(), models: { codex: { model: 'gpt-6.1-sol', effort: 'medium' }, claude: { model: 'claude-sonnet-5', effort: 'medium' } }, preferredProvider: 'codex', parentId: null, deliverables: '', suggestedRoleIds: [] });
const tabs = [['overview', 'Overview'], ['project-team', 'This project'], ['role', 'Roles'], ['template', 'Templates'], ['addon', 'Add-on packages'], ['company', 'ArkeLab rules']];
const resourceNames = { skills: 'Skill’ler', hooks: 'Hook’lar', workflows: 'Workflows' };
const kindName = { role: 'role', template: 'template', addon: 'add-on package' };

function TemplateBranch({ node, selected, onSelect, roles }) {
  const { item } = node, roleNames = (item.suggestedRoleIds || []).map(id => roles.find(role => role.id === id)?.name).filter(Boolean);
  const counts = [`${(item.docs || []).length} md`, `${item.resources?.skills?.length || 0} skill`, `${item.resources?.workflows?.length || 0} workflows`].join(' · ');
  return <li><button className="company-record company-tree-record" type="button" aria-pressed={selected === item.id} onClick={() => onSelect(item)}><strong>{item.name}{item.author && <em className="company-author"> · {item.author}</em>}</strong><small>{node.children.length ? msg("m_1e4abef5b57ccace", { value0: (node.children.length) }) : msg("m_3007d8b466043e4e")}</small><small>{roleNames.length ? msg("m_0d40d62702098254", { value0: (roleNames.join(', ')) }) : msg("m_45977b3785fc21d1")} · {counts}</small></button>{node.children.length > 0 && <ul>{node.children.map(child => <TemplateBranch key={child.item.id} node={child} selected={selected} onSelect={onSelect} roles={roles}/>)}</ul>}</li>;
}

// Role lane (does / does not / hands off), sample tasks to judge the role by, and measured token use.
function RoleBoundaries({ form, field, usage, selected, scoreEval }) {
  const tasks = form.evals || [], total = usage?.roles?.[selected];
  const setTask = (index, patch) => field('evals', tasks.map((item, at) => at === index ? { ...item, ...patch } : item));
  const scores = id => (usage?.evalLog || []).filter(item => item.roleId === selected && item.evalId === id).slice(0, 3);
  return <section className="company-form-section company-role-lane">
    <h4>{msg("m_73c3c1e144963bde")}</h4>
    <label>{msg("m_bae38e189a91ce44")}<textarea rows={2} maxLength={600} value={form.does || ''} onChange={event => field('does', event.target.value)} /></label>
    <label>{msg("m_a760d8e650239d72")}<textarea rows={2} maxLength={600} value={form.doesNot || ''} onChange={event => field('doesNot', event.target.value)} /></label>
    <label>{msg("m_bf6aaba4e819c94a")}<textarea rows={2} maxLength={600} value={form.handoff || ''} onChange={event => field('handoff', event.target.value)} /></label>
    {selected && <p className="company-help">{total ? msg("m_dcc704f60cbc78a2", { value0: (total.input), value1: (total.output), value2: (total.sessions) }) : msg("m_3165a51a90aae605")}</p>}
    <div className="company-section-heading"><div><h4>{msg("m_b593aacc13bbcbc2")}</h4><p>{msg("m_6efebd05b47ca43d")}</p></div><button type="button" disabled={tasks.length >= 10} onClick={() => field('evals', [...tasks, { task: '', criteria: '' }])}>{msg("m_379ba1d67ff47892")}</button></div>
    {tasks.map((item, index) => <div className="company-eval" key={item.id || index}>
      <label>{msg("m_87cbe59e5f4166a8")}<textarea rows={2} maxLength={500} value={item.task} onChange={event => setTask(index, { task: event.target.value })} /></label>
      <label>{msg("m_4a6a5e3c91e4bcb0")}<textarea rows={2} maxLength={500} value={item.criteria} onChange={event => setTask(index, { criteria: event.target.value })} /></label>
      {item.id && <div className="company-eval-score">{[1, 2, 3, 4, 5].map(score => <button type="button" key={score} onClick={() => scoreEval(item.id, score)}>{score}</button>)}<small>{scores(item.id).map(entry => `${entry.score}/5 (version ${entry.roleVersion})`).join(' · ') || msg("m_dac3c202bf010a9d")}</small></div>}
      <button type="button" onClick={() => field('evals', tasks.filter((_, at) => at !== index))}>{msg("m_1754b57fc0bfe60d")}</button>
    </div>)}
  </section>;
}

const STALE_DAYS = 90;
const tierNames = { always: 'Always (in the prompt)', task: 'Read by task', reference: 'Reference (name only)' };
const daysSince = at => at ? Math.floor((Date.now() - at) / 86400000) : null;

function DocsEditor({ docs = [], onChange, roles = [], reads = {} }) {
  const set = (index, patch) => onChange(docs.map((doc, at) => at === index ? { ...doc, ...patch } : doc));
  return <section className="company-form-section company-docs">
    <div className="company-section-heading"><div><h4>{msg("m_8ba3cc3c5e7cf07d")}</h4><p>{msg("m_466e1fad59507f53")}</p></div><button type="button" disabled={docs.length >= 30} onClick={() => onChange([...docs, { name: `dokuman-${docs.length + 1}.md`, content: '' }])}>{msg("m_397a313abc65e7e8")}</button></div>
    {docs.length === 0 && <p className="company-empty">{msg("m_74f16be4289864d3")}</p>}
    {docs.map((doc, index) => <details key={doc.id || index} open={!doc.id}><summary><strong>{doc.name}</strong><span>{doc.content.length}{msg("m_19f1b4903c188650")} · ~{Math.ceil(doc.content.length / 4)}{msg("m_35f4cc9d05687a21")}{doc.id && msg("m_1166457eb2257ee2", { value0: (reads[doc.id] || 0) })}{daysSince(doc.reviewedAt) >= STALE_DAYS && msg("m_54d6590dc54d0e97", { value0: (daysSince(doc.reviewedAt)) })}</span></summary><div className="company-doc-meta"><label>{msg("m_75c4ae45637fe286")}<select value={doc.tier || 'task'} onChange={event => set(index, { tier: event.target.value })}>{Object.entries(tierNames).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label><label>{msg("m_74e9818fd794aa41")}<input maxLength={200} value={doc.when || ''} placeholder={msg("m_0019cb895c828f92")} onChange={event => set(index, { when: event.target.value })} /></label><label>{msg("m_408aad661d701a2b")}<input maxLength={80} value={doc.owner || ''} onChange={event => set(index, { owner: event.target.value })} /></label>{roles.length > 0 && <fieldset><legend>{msg("m_e49a11b00f27997b")}</legend><div className="company-check-list">{roles.map(role => <label key={role.id}><input type="checkbox" checked={(doc.roles || []).includes(role.id)} onChange={() => set(index, { roles: (doc.roles || []).includes(role.id) ? doc.roles.filter(id => id !== role.id) : [...(doc.roles || []), role.id] })} /><span><strong>{role.name}</strong></span></label>)}</div></fieldset>}{doc.id && <button type="button" onClick={() => set(index, { reviewed: true })} disabled={doc.reviewed}>{doc.reviewed ? msg("m_6af0f6fb86dc06a9") : msg("m_7d5f3fb39fbdc5ef")}</button>}</div><label>{msg("m_d46e24c157036928")}<input maxLength={80} value={doc.name} onChange={event => set(index, { name: event.target.value })} /></label><label>{msg("m_674b96f88f1c3f9f")}<textarea rows={8} maxLength={20000} value={doc.content} onChange={event => set(index, { content: event.target.value })} /></label><button type="button" onClick={() => onChange(docs.filter((_, at) => at !== index))}>{msg("m_305d9d760e769308")}</button></details>)}
  </section>;
}

function ChainNode({ item, all }) {
  const children = all.filter(entry => entry.parentId === item.id);
  return <li><div><strong>{item.name}</strong><small>{msg("m_6d926ce33c37c833")}{(item.docs || []).length}{msg("m_889653078dbf510c")}{item.resources?.skills?.length || 0}{msg("m_da29f2eaf0c72248")}{item.hiddenDocs?.length > 0 && msg("m_ccd5afbfd3780fa9", { value0: (item.hiddenDocs.join(', ')) })}</small></div>{children.length > 0 && <ul>{children.map(child => <ChainNode key={child.id} item={child} all={all} />)}</ul>}</li>;
}

function Counts({ item }) {
  return <span className="ov-counts"><b>{(item.docs || []).length}</b>{msg("m_889653078dbf510c")}<b>{item.resources?.skills?.length || 0}</b>{msg("m_c155495a7307ccc4")}<b>{item.resources?.workflows?.length || 0}</b>{msg("m_eb676118039739c8")}</span>;
}

function OverviewNode({ node, roles, usedBy, onOpen }) {
  const { item } = node, suggested = (item.suggestedRoleIds || []).map(id => roles.find(role => role.id === id)).filter(Boolean), projects = usedBy(item.id);
  return <li>
    <div className="ov-card ov-template">
      <button type="button" className="ov-title" onClick={() => onOpen('template', item)}><Layers size={15} aria-hidden="true" /><strong>{item.name}</strong><Counts item={item} /></button>
      {item.purpose && <p>{item.purpose}</p>}
      <div className="ov-row"><span>{msg("m_4331a3cbb9c44318")}</span>{suggested.length ? suggested.map(role => <button type="button" className="ov-pill" key={role.id} onClick={() => onOpen('role', role)}><UserRound size={12} aria-hidden="true" />{role.name}</button>) : <em>{msg("m_b83cecac4fb83e09")}</em>}</div>
      <div className="ov-row"><span>{msg("m_2ab5c2440e0099a2")}</span>{projects.length ? projects.map(name => <b className="ov-pill is-static" key={name}>{name}</b>) : <em>{msg("m_9deae1f059414f45")}</em>}</div>
    </div>
    {node.children.length > 0 && <ul>{node.children.map(child => <OverviewNode key={child.item.id} node={child} roles={roles} usedBy={usedBy} onOpen={onOpen} />)}</ul>}
  </li>;
}

// The whole company on one page: ArkeLab at the root, the rules and tools that apply everywhere, the template tree with
// the roles each template suggests and the projects using it, then roles and add-ons that stand on their own.
function Overview({ company, templates, tools, projects, projectName, onOpen }) {
  const groups = activeToolGroups(tools);
  const toolCount = groups.reduce((sum, [, list]) => sum + list.length, 0);
  const usedBy = templateId => Object.values(company.projectTeams || {}).filter(team => team.templateIds?.includes(templateId) || team.components?.some(part => part.templateId === templateId)).map(team => projects.find(item => item.id === team.projectId)?.name).filter(Boolean);
  const suggestedBy = roleId => company.templates.filter(template => template.suggestedRoleIds?.includes(roleId));
  return <section className="company-overview ov-tree">
    <p className="company-help">{msg("m_eea5ffe32bb88fa3")}</p>
    <div className="ov-card ov-root">
      <button type="button" className="ov-title" onClick={() => onOpen('company')}><Building2 size={16} aria-hidden="true" /><strong>{company.name}</strong><span className="ov-counts"><b>{(company.docs || []).length}</b>{msg("m_889653078dbf510c")}<b>{toolCount}</b>{msg("m_6d41861269a4f225")}</span></button>
      <p>{company.rules || company.purpose || msg("m_faf21d240a11c011")}</p>
      <details className="ov-tools"><summary>{msg("m_5c97ee7a754c6246")}{projectName ? msg("m_32d262aef1b5bd04", { value0: (projectName) }) : ''}: {toolCount}</summary>
        <ActiveTools tools={tools} />
      </details>
    </div>
    <h4 className="ov-heading">{msg("m_f3faac6b84170275")}</h4>
    {templates.length ? <ul className="ov-list">{templates.map(node => <OverviewNode key={node.item.id} node={node} roles={company.roles} usedBy={usedBy} onOpen={onOpen} />)}</ul> : <p className="company-empty">{msg("m_4659fb607d77cf4c")}</p>}
    <h4 className="ov-heading">{msg("m_4c5811fcb4a6d2d1")}</h4>
    <ul className="ov-roles">{company.roles.map(role => { const from = suggestedBy(role.id); return <li key={role.id} className="ov-card"><button type="button" className="ov-title" onClick={() => onOpen('role', role)}><UserRound size={15} aria-hidden="true" /><strong>{role.name}</strong><Counts item={role} /></button><p>{role.purpose}</p><div className="ov-row"><span>{msg("m_b4c271c3321c8067")}</span>{from.length ? from.map(template => <button type="button" className="ov-pill" key={template.id} onClick={() => onOpen('template', template)}>{template.name}</button>) : <em>{msg("m_749d90590956acab")}</em>}</div></li>; })}</ul>
    <h4 className="ov-heading">{msg("m_111f564576100f79")}</h4>
    {company.addons.length ? <ul className="ov-roles">{company.addons.map(item => <li key={item.id} className="ov-card"><button type="button" className="ov-title" onClick={() => onOpen('addon', item)}><Package size={15} aria-hidden="true" /><strong>{item.name}</strong><Counts item={item} /></button><p>{item.purpose || msg("m_39d06cd33a309c17")}</p></li>)}</ul> : <p className="company-empty">{msg("m_fb5a78640000a792")}</p>}
  </section>;
}

const tabHelp = {
  overview: 'See how everything connects in one place.',
  'project-team': 'The templates, roles and add-on packages that currently apply in this project.',
  role: 'Role: who works. The agent\'s expertise, model and rules.',
  template: 'Template: what kind of product. Inherits top-down; a child template can hide its parent\'s md file.',
  addon: 'Add-on package: an added capability. Rules and resources added to the project separately, independent of templates.',
  company: 'ArkeLab-wide: rules, md files and tools that apply in every project.',
};

function ancestorDocNames(templates, parentId) {
  const names = [], seen = new Set();
  for (let id = parentId; id && !seen.has(id); ) {
    seen.add(id);
    const item = templates.find(entry => entry.id === id);
    if (!item) break;
    for (const doc of item.docs || []) if (!names.includes(doc.name)) names.push(doc.name);
    id = item.parentId;
  }
  return names;
}

function templatePath(templates, id) {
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

// A record added by someone else is locked; an update suggestion is added to personal tools as an extension (document) linked to the record.
function ForeignNotice({ record, kind, call, refresh }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [form, setForm] = useState({ name: '', summary: '', trigger: '', pros: '', cons: '', content: '' });
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const slug = form.name.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 29);
  const valid = form.name.trim().length >= 2 && slug.length >= 2 && form.summary.trim().length >= 10 && form.trigger.trim().length >= 10 && form.pros.trim().length >= 20 && form.cons.trim().length >= 20 && form.content.trim().length > 0;
  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      const manifest = { schema: 1, id: slug, name: form.name.trim(), type: 'doc', summary: form.summary.trim(), trigger: form.trigger.trim(), mode: 'on-demand', pros: form.pros.trim(), cons: form.cons.trim(), file: slug + '.md', target: { kind, id: record.id } };
      const result = await call('tool-scopes:add', { manifest, content: form.content, type: 'global', id: 'arkelab' });
      if (result) { setDone('Extension added and on for you. You can turn it off from AI Tools or send it to everyone with "Share".'); setOpen(false); await refresh(); }
    } finally { setBusy(false); }
  };
  return <section className="company-foreign" aria-live="polite">
    <p><strong>{record.author}</strong>{msg("m_2c3eefed8222fd9f")}</p>
    {!open && <button type="button" onClick={() => setOpen(true)}>{msg("m_1c22e103bab10338")}</button>}
    {open && <form onSubmit={submit}>
      <label>{msg("m_1d97c9fec35ad3ba")}<input required minLength={2} maxLength={60} value={form.name} onChange={event => set('name', event.target.value)} /></label>
      <label>{msg("m_1d5f5f344fe92309")}<input required minLength={10} maxLength={200} value={form.summary} onChange={event => set('summary', event.target.value)} /></label>
      <label>{msg("m_f8eb466cad19b980")}<input required minLength={10} maxLength={200} value={form.trigger} onChange={event => set('trigger', event.target.value)} /></label>
      <label>{msg("m_0be8b5ed95bffe35")}<input required minLength={20} maxLength={400} value={form.pros} onChange={event => set('pros', event.target.value)} /></label>
      <label>{msg("m_7ca32b8a6db866a0")}<input required minLength={20} maxLength={400} value={form.cons} onChange={event => set('cons', event.target.value)} /></label>
      <label>{msg("m_3f52fae0893d8195")}<textarea required rows={6} maxLength={60000} value={form.content} onChange={event => set('content', event.target.value)} /></label>
      <div className="company-actions"><button className="primary" disabled={busy || !valid}>{busy ? msg("m_7b7c6a89d03451f7") : msg("m_0fae2fd5800546a9")}</button><button type="button" onClick={() => setOpen(false)}>{msg("m_39a8d28c1c6b8f0c")}</button></div>
    </form>}
    {done && <p className="company-message" role="status">{done}</p>}
  </section>;
}

export function CompanyPage({ state, project, call, refresh, onOpenTools, onProjectChange }) {
  const company = state.company || { name: 'ArkeLab', purpose: '', rules: '', roles: [], templates: [], addons: [], projectTeams: {} };
  const [kind, setKind] = useState('overview');
  const pendingOpen = useRef(null);
  const [selected, setSelected] = useState('');
  const [form, setForm] = useState(newRecord);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [availableTools, setAvailableTools] = useState([]);
  const [globalTools, setGlobalTools] = useState([]);
  const [resourceQuery, setResourceQuery] = useState('');
  const [availableWorkflows, setAvailableWorkflows] = useState([]);
  const [brief, setBrief] = useState(null);
  const [editingTeam, setEditingTeam] = useState(false);
  const [usage, setUsage] = useState(null);
  const loadUsage = () => call('company:usage', {}, true).then(value => { if (value) setUsage(value); });
  const scoreEval = async (evalId, score) => { if (await call('company:eval', { roleId: selected, evalId, score })) await loadUsage(); };
  useEffect(() => { void loadUsage(); }, [kind, selected, state.company]);
  const templates = useMemo(() => templateForest(company.templates), [company.templates]);
  const list = kind === 'role' ? company.roles : kind === 'template' ? company.templates : company.addons;
  const team = company.projectTeams?.[project];
  const selectedRecord = kind !== 'company' && kind !== 'overview' && kind !== 'project-team' ? list.find(item => item.id === selected) : null;
  const foreign = !!selectedRecord?.shared;
  const currentProject = state.projects.find(item => item.id === project);

  useEffect(() => {
    let live = true;
    if (!project) return undefined;
    Promise.all([
      call('tool-scopes:view', { type: 'project', id: project }, true),
      call('tool-scopes:view', { type: 'global', id: 'arkelab' }, true),
      call('routine:list', { projectId: project }, true),
      call('company:brief', { projectId: project }, true),
    ]).then(([tools, globalView, workflows, projectBrief]) => {
      if (!live) return;
      setAvailableTools(tools?.tools || []);
      setGlobalTools(globalView?.tools || []);
      setAvailableWorkflows([...(workflows?.templates || []), ...(workflows?.routines || []).map(item => ({ id: item.id, name: item.revisions?.at(-1)?.name || item.id }))]);
      setBrief(projectBrief);
    });
    return () => { live = false; };
  }, [project, state.profile?.id, company]);

  // Company-wide skills and hooks do not depend on a selected project, so the overview can show them without one.
  useEffect(() => {
    let live = true;
    call('tool-scopes:view', { type: 'global', id: 'arkelab' }, true).then(view => { if (live) setGlobalTools(view?.tools || []); });
    return () => { live = false; };
  }, [state.profile?.id, company]);

  useEffect(() => {
    setSelected(''); setPreview(null); setMessage('');
    setForm(kind === 'company' ? { name: company.name, purpose: company.purpose, rules: company.rules, docs: structuredClone(company.docs || []) } : newRecord());
    if (pendingOpen.current) { const item = pendingOpen.current; pendingOpen.current = null; setSelected(item.id); setForm(structuredClone(item)); }
  }, [kind, project, state.profile?.id]);

  // Opens a record's editor from the overview; the kind switch resets the form first, so the record waits in a ref.
  const open = (nextKind, item) => { pendingOpen.current = item || null; if (nextKind === kind) { if (item) edit(item); } else setKind(nextKind); };
  const edit = item => { setSelected(item.id); setForm(structuredClone(item)); setPreview(null); setMessage(''); };
  const create = (parentId = null) => { setSelected(''); setForm({ ...newRecord(), parentId }); setPreview(null); setMessage(''); };
  const field = (key, value) => { setPreview(null); setForm(old => ({ ...old, [key]: value })); };
  const toggle = (key, id) => field(key, (form[key] || []).includes(id) ? form[key].filter(value => value !== id) : [...(form[key] || []), id]);
  const toggleResource = (key, id) => field('resources', { ...(form.resources || emptyResources()), [key]: (form.resources?.[key] || []).includes(id) ? form.resources[key].filter(value => value !== id) : [...(form.resources?.[key] || []), id] });
  const options = { skills: availableTools.filter(item => item.kind === 'skill' || item.pluginType === 'skill'), hooks: availableTools.filter(item => item.pluginType === 'hook'), workflows: availableWorkflows };
  const resourceLabel = (key, id) => options[key].find(item => item.id === id)?.title || options[key].find(item => item.id === id)?.name || id;
  const savePlan = async action => {
    setBusy(true); setMessage('');
    try {
      const result = await call('company:plan', { kind, action, values: form });
      if (result) setPreview(result);
      else setMessage('Could not prepare the preview. Check the fields and try again.');
    } finally { setBusy(false); }
  };
  const apply = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const result = await call('company:apply', { id: preview.id, hash: preview.hash });
      if (result?.applied) {
        if (preview.action === 'remove') { setSelected(''); setForm(newRecord()); }
        else if (kind !== 'company' && preview.after) { setSelected(preview.after.id); setForm(structuredClone(preview.after)); }
        setPreview(null);
        setMessage('Saved. When this record is chosen in a project its rules and resources apply.');
        await refresh();
      }
      else setMessage('Could not save. Regenerate the preview and try again.');
    } finally { setBusy(false); }
  };
  const removeProject = async () => {
    if (!window.confirm(`${currentProject.name} remove from ArkeLab? The folder and tasks are kept.`)) return;
    setBusy(true);
    try {
      const result = await call('project:remove', { id: project });
      if (result) { onProjectChange?.(result.projects?.find(item => item.kind === 'arkelab-source')?.id || result.projects?.[0]?.id || ''); await refresh(); }
    } finally { setBusy(false); }
  };
  const selectedTemplate = kind === 'template' && selected ? company.templates.find(item => item.id === selected) : null;
  const usedBy = kind === 'role' ? Object.values(company.projectTeams || {}).filter(item => item.roleIds?.includes(selected)).length : kind === 'template' ? Object.values(company.projectTeams || {}).filter(item => item.templateIds?.includes(selected) || item.components?.some(part => part.templateId === selected)).length : Object.values(company.projectTeams || {}).filter(item => item.addonIds?.includes(selected)).length;
  const hasChildren = kind === 'template' && company.templates.some(item => item.parentId === selected);
  const selectedTemplateIds = [...new Set([...(team?.templateIds || []), ...(team?.components || []).map(item => item.templateId)])];

  return <section className="domain-page company-page">
    <header className="company-intro"><h2>{msg("m_48fd3bca951d4a89")}</h2><p>{msg("m_765afa23c32eeccb")}</p></header>
    <nav className="company-nav" aria-label={msg("m_677e4ed7378d5ba6")}>{tabs.map(([id, title]) => <button key={id} type="button" aria-current={kind === id ? 'page' : undefined} onClick={() => setKind(id)}>{title}</button>)}</nav>

    <p className="company-help">{tabHelp[kind]}</p>

    {kind === 'overview' && <Overview company={company} templates={templates} tools={availableTools.length ? availableTools : globalTools} projects={state.projects} projectName={currentProject?.name} onOpen={open} />}

    {kind === 'project-team' && <section className="company-project-view">
      <div className="company-section-heading"><div><h3>{currentProject?.name || msg("m_a61d36a0b8f707e2")}</h3><p>{msg("m_c14273b776b07f4d")}</p></div><button className="primary" type="button" disabled={!project} onClick={() => setEditingTeam(true)}>{msg("m_5c40e82767dc38a0")}</button>{currentProject && currentProject.kind !== 'arkelab-source' && <button type="button" disabled={busy} onClick={removeProject}>{msg("m_f272fb80d9f9ef70")}</button>}</div>
      <div className="company-project-columns">
        <section><h4>{msg("m_9aebe77a1345fe53")}</h4>{selectedTemplateIds.length ? <ul>{selectedTemplateIds.map(id => <li key={id}><strong>{templatePath(company.templates, id) || id}</strong><span>{(team?.components || []).filter(part => part.templateId === id).map(part => part.name).join(', ') || msg("m_88b25aecf87ea049")}</span></li>)}</ul> : <p className="company-empty">{msg("m_3847b88142148c06")}</p>}</section>
        <section><h4>{msg("m_17428a7636daf50e")}</h4>{team?.roleIds?.length ? <ul>{team.roleIds.map(id => { const role = company.roles.find(item => item.id === id); return <li key={id}><strong>{role?.name || id}</strong><span>{role?.purpose || msg("m_b2c221d2434d35bc")}</span></li>; })}</ul> : <p className="company-empty">{msg("m_a67d9f5984698976")}</p>}</section>
      </div>
      {brief && <section className="company-chain"><h4>{msg("m_28059eda17f83555")}</h4><p>{msg("m_87f390ac3833aeec")}</p>
        <ul className="company-chain-tree"><li><div><strong>{company.name}</strong><small>{(company.docs || []).length}{msg("m_d48b753724f303cc")}</small></div><ul>
          {brief.templates.filter(item => !brief.templates.some(other => other.id === item.parentId)).map(item => <ChainNode key={item.id} item={item} all={brief.templates} />)}
          {brief.addons.map(item => <li key={item.id}><div><strong>{item.name}</strong><small>{msg("m_285b49d316445706")}{(item.docs || []).length}{msg("m_d48b753724f303cc")}</small></div></li>)}
          {brief.roles.map(item => <li key={item.id}><div><strong>{item.name}</strong><small>{msg("m_822547e7d3bc73bd")}{(item.docs || []).length}{msg("m_d48b753724f303cc")}</small></div></li>)}
        </ul></li></ul>
        {brief.conflicts?.length > 0 && <p className="company-warning" role="alert">{msg("m_ad7666e355e41bdb")}{brief.conflicts.map(item => `${item.name} (${item.sources.join(' + ')})`).join('; ')}{msg("m_a0fe11ac5b476f70")}</p>}
        {brief.prompt && <p className={brief.prompt.omitted.length ? 'company-warning' : ''} role={brief.prompt.omitted.length ? 'alert' : undefined}>{msg("m_0820eb5817d4b5ff")}{brief.prompt.size}/{brief.prompt.limit}{msg("m_19f1b4903c188650")}{brief.prompt.omitted.length > 0 && msg("m_9eae237d914a4532", { value0: (brief.prompt.omitted.join(' | ')) })}</p>}
      </section>}
      <section className="company-effective"><h4>{msg("m_0ca891f79b535548")}</h4><p>{msg("m_a6131d3dc8c13ed6")}</p><div>{Object.entries(resourceNames).map(([key, title]) => <section key={key}><strong>{title}</strong><span>{brief?.resources?.[key]?.length ? brief.resources[key].map(id => resourceLabel(key, id)).join(' · ') : msg("m_636eb29984949a92")}</span></section>)}</div></section>
      {editingTeam && <SetupWizard initial={{ existingId: project }} state={state} call={call} refresh={refresh} onClose={() => setEditingTeam(false)} onProject={() => {}} />}
    </section>}

    {['role', 'template', 'addon'].includes(kind) && <div className="company-editor">
      <aside className="company-records" aria-label={kind === 'template' ? msg("m_f3faac6b84170275") : kind === 'role' ? msg("m_4c5811fcb4a6d2d1") : msg("m_111f564576100f79")}>
        <div className="company-records-head"><strong>{kind === 'template' ? msg("m_f3faac6b84170275") : kind === 'role' ? msg("m_b9e4113724d80096") : msg("m_111f564576100f79")}</strong><button type="button" onClick={() => create()}>{msg("m_ad3529d12d3bed4c")}{kindName[kind]}</button></div>
        {kind === 'template' && <p>{msg("m_0ad8d4155965a04d")}</p>}
        {kind === 'template' && <div className="company-tree-root"><span>{msg("m_af507e10cdcf271c")}</span>{templates.length > 0 && <ul className="company-template-tree">{templates.map(node => <TemplateBranch key={node.item.id} node={node} selected={selected} onSelect={edit} roles={company.roles}/>)}</ul>}</div>}
        {kind !== 'template' && (list.length ? list.map(item => <button className="company-record" key={item.id} type="button" aria-pressed={selected === item.id} onClick={() => edit(item)}><strong>{item.name}{item.author && <em className="company-author"> · {item.author}</em>}</strong><small>{item.purpose || msg("m_300235f3ee63f454")}</small></button>) : <p className="company-empty">{msg("m_e3321ab3837be926")}{kindName[kind]}{msg("m_cc73d848dc532c9b")}</p>)}
      </aside>
      <div className="company-detail">
        <div className="company-section-heading"><div><span className="company-context">{kind === 'template' ? selected ? templatePath(company.templates, selected) : form.parentId ? templatePath(company.templates, form.parentId) + msg("m_4c7616e8ee915155") : msg("m_717799915893c503") : kind === 'role' ? msg("m_a16f42329a79b90e") : msg("m_977d7dc13b7d35d4")}</span><h3>{selected ? form.name : msg("m_c4e3e27245a2baad", { value0: (kindName[kind]) })}</h3><p>{kind === 'role' ? msg("m_f9cfaeb48285980f") : kind === 'template' ? msg("m_5e753ca990b4e806") : msg("m_74d45b4a10a0807a")}</p></div>{selected && <span className="company-usage">{usedBy ? msg("m_a7f59b8fb3f84764", { value0: (usedBy) }) : msg("m_cccd684d7b6754dc")}</span>}</div>
        {kind === 'template' && <div className="company-relations"><div><small>{msg("m_0c7b0504d95d2b4a")}</small>{form.parentId ? <button type="button" onClick={() => { const parent = company.templates.find(item => item.id === form.parentId); if (parent) edit(parent); }}>{templatePath(company.templates, form.parentId)}</button> : <strong>{msg("m_af507e10cdcf271c")}</strong>}</div><span aria-hidden="true">↓</span><div><small>{msg("m_696238dc729db9e4")}</small><strong>{form.name || msg("m_08aa64d53ee04466")}</strong></div>{selected && company.templates.some(item => item.parentId === selected) && <><span aria-hidden="true">↓</span><div><small>{msg("m_201d6226a6755ad8")}</small><div className="company-relation-children">{company.templates.filter(item => item.parentId === selected).map(item => <button key={item.id} type="button" onClick={() => edit(item)}>{item.name}</button>)}</div></div></>}</div>}
        {foreign && <ForeignNotice record={selectedRecord} kind={kind} call={call} refresh={refresh} />}
        <form onSubmit={event => { event.preventDefault(); void savePlan('save'); }}><fieldset className="company-lock" disabled={foreign}>
          <section className="company-form-section"><h4>{msg("m_d277e5cd6cbd224f")}</h4><label>{msg("m_1d97c9fec35ad3ba")}<input required maxLength={80} value={form.name || ''} onChange={event => field('name', event.target.value)} /></label><label>{msg("m_54ca85c5034713f0")}<textarea maxLength={1500} rows={2} value={form.purpose || ''} onChange={event => field('purpose', event.target.value)} placeholder={msg("m_6b3253f13d5f641c")} /></label><details className="company-rule-editor"><summary>{msg("m_4656d3c404cc3180")}{kindName[kind]}{msg("m_7f6f7d741ffb2235")}<span>{(form.rules || '').length}{msg("m_cb3dbedfc5053230")}</span></summary><label>{msg("m_030476cd07999d0b")}<textarea maxLength={6000} rows={5} value={form.rules || ''} onChange={event => field('rules', event.target.value)} placeholder={msg("m_6a18075d2ea0e9de")} /></label></details></section>
          {kind === 'role' && <section className="company-form-section"><h4>{msg("m_d4f2857284dcec75")}</h4><p>{msg("m_94e782bd537a7b94")}</p><label>{msg("m_456d339935df1dc0")}<select value={form.preferredProvider || 'codex'} onChange={event => field('preferredProvider', event.target.value)}><option value="codex">{msg("m_616efbe96852d8c9")}</option><option value="claude">{msg("m_0615570f9ea13694")}</option></select></label><div className="company-models">{['codex', 'claude'].map(provider => <div key={provider}><strong>{provider === 'codex' ? msg("m_616efbe96852d8c9") : msg("m_0615570f9ea13694")}</strong><label>{msg("m_5e2c614c23f02239")}<input required value={form.models?.[provider]?.model || ''} onChange={event => field('models', { ...form.models, [provider]: { ...form.models?.[provider], model: event.target.value } })} /></label><label>{msg("m_73cb33de4d8fb357")}<select value={form.models?.[provider]?.effort || 'medium'} onChange={event => field('models', { ...form.models, [provider]: { ...form.models?.[provider], effort: event.target.value } })}>{['low', 'medium', 'high', 'xhigh', 'max'].map(level => <option key={level}>{level}</option>)}</select></label></div>)}</div></section>}
          {kind === 'template' && <section className="company-form-section"><h4>{msg("m_724a9a9019e0a14b")}</h4><label>{msg("m_0c7b0504d95d2b4a")}<select value={form.parentId || ''} onChange={event => field('parentId', event.target.value || null)}><option value="">{msg("m_c22b3c5343813adc")}</option>{company.templates.filter(item => item.id !== form.id && !(selected && templatePath(company.templates, item.id).startsWith(templatePath(company.templates, selected) + ' / '))).map(item => <option key={item.id} value={item.id}>{templatePath(company.templates, item.id)}</option>)}</select></label><p>{form.parentId ? msg("m_ded95920c0bcd5d0", { value0: (templatePath(company.templates, form.parentId)) }) : msg("m_ec4a8dd9a74ac76a")}</p><label>{msg("m_12a82952242e7bff")}<textarea rows={2} maxLength={3000} value={form.deliverables || ''} onChange={event => field('deliverables', event.target.value)} /></label><fieldset><legend>{msg("m_71ca5ffef0e1fc8c")}</legend><p>{msg("m_7b551c3ce4651686")}</p><div className="company-check-list">{company.roles.map(role => <label key={role.id}><input type="checkbox" checked={(form.suggestedRoleIds || []).includes(role.id)} onChange={() => toggle('suggestedRoleIds', role.id)} /><span><strong>{role.name}</strong><small>{role.purpose || msg("m_300235f3ee63f454")}</small></span></label>)}</div></fieldset>{selectedTemplate && <button type="button" onClick={() => create(selectedTemplate.id)}>+ {selectedTemplate.name}{msg("m_0c1927265cb4b76b")}</button>}</section>}
          {kind === 'role' && <RoleBoundaries form={form} field={field} usage={usage} selected={selected} scoreEval={scoreEval} />}
          <DocsEditor docs={form.docs} onChange={value => field('docs', value)} roles={company.roles} reads={usage?.docReads || {}} />
          {kind === 'template' && ancestorDocNames(company.templates, form.parentId).length > 0 && <section className="company-form-section"><fieldset><legend>{msg("m_0bc53d00b5f9ca45")}</legend><p>{msg("m_d3682fcc8e58c364")}</p><div className="company-check-list">{ancestorDocNames(company.templates, form.parentId).map(name => <label key={name}><input type="checkbox" checked={(form.hides || []).includes(name)} onChange={() => toggle('hides', name)} /><span><strong>{name}</strong></span></label>)}</div></fieldset></section>}
          <section className="company-form-section company-resources"><div className="company-section-heading"><div><h4>{msg("m_a2ef791f2be8a661")}</h4><p>{msg("m_e10500fe06356aec")}</p></div><button type="button" onClick={onOpenTools}>{msg("m_802c465dc0921508")}</button></div><label>{msg("m_55c7ce63f6a624c6")}<input type="search" value={resourceQuery} onChange={event => setResourceQuery(event.target.value)} placeholder={msg("m_32aa04b32273fc20")} /></label>{Object.entries(resourceNames).map(([key, title]) => <details key={key}><summary>{title} <span>{(form.resources?.[key] || []).length}{msg("m_f408c4b23fb804f5")}{options[key].length}{msg("m_48ac37234697c67b")}</span></summary><div className="company-check-list">{options[key].filter(item => `${item.title || item.name || item.id} ${item.summary || ''}`.toLocaleLowerCase('tr').includes(resourceQuery.toLocaleLowerCase('tr'))).map(item => <label key={item.id}><input type="checkbox" checked={(form.resources?.[key] || []).includes(item.id)} onChange={() => toggleResource(key, item.id)} /><span><strong>{item.title || item.name || item.id}</strong><small>{item.summary || item.description || (item.state === 'on' ? msg("m_de913131041341f1") : msg("m_39ce8f3878187699"))}</small></span></label>)}{(form.resources?.[key] || []).filter(id => !options[key].some(item => item.id === id)).map(id => <label key={id}><input type="checkbox" checked onChange={() => toggleResource(key, id)} /><span><strong>{id}</strong><small>{msg("m_612cbaa45b594568")}</small></span></label>)}</div></details>)}</section>
          <div className="company-actions"><button className="primary" disabled={busy}>{busy ? msg("m_074e464dc790ee4a") : msg("m_255b3a23d20d0510")}</button>{selected && <button type="button" disabled={busy || !!usedBy || hasChildren} title={usedBy ? msg("m_1c93333738a662c3") : hasChildren ? msg("m_4621f1b13d168cc3") : ''} onClick={() => savePlan('remove')}>{msg("m_4656d3c404cc3180")}{kindName[kind]}{msg("m_a7cae1aba8740fc4")}</button>}{selected && (usedBy || hasChildren) && <small>{usedBy ? msg("m_6f11eb6b45cf11e3") : msg("m_2fd21692f9ce3599")}</small>}</div>
        </fieldset></form>
      </div>
    </div>}

    {kind === 'company' && <section className="company-detail company-rules"><div className="company-section-heading"><div><h3>{msg("m_cd500f63c9b7bb6e")}</h3><p>{msg("m_8e25bd94512e3688")}</p></div><button type="button" onClick={onOpenTools}>{msg("m_e74f3c7d33309466")}</button></div><div className="company-global-grid"><section><h4>{msg("m_8c09f1e74d280cb4")}</h4><form onSubmit={event => { event.preventDefault(); void savePlan('save'); }}><label>{msg("m_3515d148a82288a6")}<textarea maxLength={1500} rows={3} value={form.purpose || ''} onChange={event => field('purpose', event.target.value)} /></label><label>{msg("m_9cc4262aecb2cae7")}<textarea maxLength={6000} rows={6} value={form.rules || ''} onChange={event => field('rules', event.target.value)} /></label><DocsEditor docs={form.docs} onChange={value => field('docs', value)} roles={company.roles} reads={usage?.docReads || {}} /><button className="primary" disabled={busy}>{msg("m_c1fe2ecdff02ec1d")}</button></form></section><section><h4>{msg("m_3569467541b3ec54")}</h4><p className="company-prewrap">{state.scopeNotes?.['global:arkelab']?.rules || msg("m_a889d8cc4d928413")}</p><small>{msg("m_e93d2f990118072a")}</small></section></div><section className="company-history"><h4>{msg("m_0ddd0517a06dbcc5")}</h4>{(company.history || []).length ? <ul>{company.history.slice(0, 20).map((item, at) => <li key={at}><time>{new Date(item.at).toLocaleString('en-US')}</time> {item.by || msg("m_be41c575efb506f8")} · {{ role: 'role', template: 'template', addon: 'add-on package', company: 'company', 'project-team': 'project team' }[item.kind] || item.kind} {item.action === 'remove' ? msg("m_593703de1db670bf") : msg("m_85103f8bb493c21f")}: {item.name}</li>)}</ul> : <p className="company-empty">{msg("m_1d71dba89fb1771d")}</p>}</section><section className="company-global-tools"><h4>{msg("m_493f064593fd45d9")}</h4><p>{msg("m_cb0dd6fd3be10f6f")}</p><ActiveTools tools={availableTools.length ? availableTools : globalTools} /></section></section>}
    {preview && <section className="company-preview" aria-live="polite"><h3>{preview.action === 'remove' ? msg("m_5ad1828cc5d565bf") : msg("m_9c4ea75e9df705c7")}</h3><p>{preview.action === 'remove' ? msg("m_7621b3e0a25ab242", { value0: (preview.before?.name) }) : msg("m_2cb96ec257f02d73", { value0: (preview.after?.name || 'ArkeLab rules') })} {preview.action !== 'remove' && msg("m_76ca057460b136fc", { value0: (preview.after?.resources?.skills?.length || 0), value1: (preview.after?.resources?.hooks?.length || 0), value2: (preview.after?.resources?.workflows?.length || 0) })}</p><div><button className="primary" type="button" disabled={busy} onClick={apply}>{preview.action === 'remove' ? msg("m_8f7a36b764ad8698") : msg("m_c1fe2ecdff02ec1d")}</button><button type="button" onClick={() => setPreview(null)}>{msg("m_97ac38e128e2491d")}</button></div></section>}
    {message && <p className="company-message" role="status">{message}</p>}
  </section>;
}
