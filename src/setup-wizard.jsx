import { msg } from './i18n.mjs';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronRight, Plus, Sparkles, X } from 'lucide-react';
import { orderedTemplates } from './company-template-tree.mjs';
import './setup-wizard.css';

const steps = ['Project', 'Templates', 'Team', 'Summary'];
export function SetupWizard({ initial, state, call, refresh, onClose, onProject, error, clearError }) {
  const existing = state.projects.find(item => item.id === initial.existingId);
  const company = state.company || { templates: [], roles: [], addons: [], projectTeams: {} };
  const templates = orderedTemplates(company.templates), oldTeam = company.projectTeams?.[existing?.id];
  const [step, setStep] = useState(0), [name, setName] = useState(existing?.name || '');
  const [purpose, setPurpose] = useState(state.scopeNotes?.['project:' + existing?.id]?.purpose || '');
  const [mode, setMode] = useState('attach'), [templateIds, setTemplateIds] = useState(oldTeam?.templateIds || []);
  const [components, setComponents] = useState(oldTeam?.components || []), [roleIds, setRoleIds] = useState(oldTeam?.roleIds || ['project-manager', 'code-reviewer', 'security-reviewer']);
  const [addonIds, setAddonIds] = useState(oldTeam?.addonIds || []), [recommendation, setRecommendation] = useState(''), [busy, setBusy] = useState(false);
  const dialog = useRef(null), opener = useRef(document.activeElement);
  useEffect(() => { clearError?.(); dialog.current?.focus(); return () => opener.current?.focus?.(); }, []);
  const toggle = (values, set, id) => set(values.includes(id) ? values.filter(item => item !== id) : [...values, id]);
  const toggleTemplate = id => {
    toggle(templateIds, setTemplateIds, id);
    if (!templateIds.includes(id)) {
      const roles = [], seen = new Set();
      for (let item = company.templates.find(t => t.id === id); item && !seen.has(item.id); item = company.templates.find(t => t.id === item.parentId)) { seen.add(item.id); roles.push(...(item.suggestedRoleIds || [])); }
      setRoleIds(current => [...new Set([...current, ...roles])]);
    }
  };
  const [managerNote, setManagerNote] = useState('');
  // Creates the project with only the PM in its team, then opens the PM terminal: the PM asks questions and sets up
  // templates, roles, rules and skills with the user instead of the user picking them by hand.
  const startWithPm = async () => {
    setBusy(true); clearError?.(); setManagerNote('');
    try {
      const role = company.roles.find(item => item.id === 'project-manager');
      const installed = await call('provider:detect');
      const preferred = role?.preferredProvider || 'codex';
      const provider = [preferred, preferred === 'codex' ? 'claude' : 'codex'].find(id => installed?.some(item => item.id === id && item.installed));
      if (!provider) { setManagerNote('Codex or Claude CLI is not installed.'); return; }
      const result = await call('setup:create', { type: 'project', name, purpose, parentId: 'development', mode, companySelection: { templateIds: [], components: [], roleIds: ['project-manager'], addonIds: [] } });
      if (!result || result.cancelled) return;
      const session = await call('terminal:start', { projectId: result.created.id, provider, roleId: 'project-manager' });
      if (session) await call('session:rename', { id: session.id, name: 'PM · ' + name });
      await refresh(); onProject(result.created.id); onClose();
    } finally { setBusy(false); }
  };
  const recommend = async () => { setBusy(true); try { const value = await call('company:suggest', { description: purpose }); if (value) { setTemplateIds(value.templateIds); setComponents(value.components); setRoleIds(value.roleIds); setAddonIds(value.addonIds); setRecommendation(value.reason); setStep(1); } } finally { setBusy(false); } };
  const save = async () => {
    setBusy(true); clearError?.();
    try {
      const companySelection = { templateIds, components, roleIds, addonIds };
      if (existing) {
        const plan = await call('company:plan', { kind: 'project-team', values: { projectId: existing.id, ...companySelection, notes: oldTeam?.notes || '' } });
        if (!plan) return;
        const applied = await call('company:apply', { id: plan.id, hash: plan.hash });
        if (!applied) return;
        await call('scope:notes', { type: 'project', id: existing.id, values: { purpose, rules: state.scopeNotes?.['project:' + existing.id]?.rules || '' } });
        await refresh(); onClose(); return;
      }
      const result = await call('setup:create', { type: 'project', name, purpose, parentId: 'development', mode, companySelection });
      if (!result || result.cancelled) return;
      await refresh(); onProject(result.created.id); onClose();
    } finally { setBusy(false); }
  };
  const selectedTemplates = templates.filter(t => templateIds.includes(t.id)), selectedRoles = company.roles.filter(r => r.id === 'project-manager' || roleIds.includes(r.id));
  const canAdvance = step === 0 ? !!name.trim() : step === 1 ? !components.some(part => !part.name.trim() || !part.templateId) : true;
  return <div className="setup-overlay"><section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="setup-title" className="setup-wizard setup-flow" onKeyDown={e => { if (e.key === 'Escape' && !busy) onClose(); }}>
    <header><div><h2 id="setup-title">{existing ? msg("m_f058b86ecbb3e197") : msg("m_b5c45cf6bdbd1ded")}</h2><p>{msg("m_10054cc2d3786770")}</p></div><button type="button" aria-label={msg("m_7b31a9fc4816824b")} onClick={onClose} disabled={busy}><X size={19}/></button></header>
    <ol className="setup-progress" aria-label={msg("m_3e56fce6d0a08c00")}>{steps.map((title, index) => <li key={title} aria-current={step === index ? 'step' : undefined}><button type="button" disabled={busy || index >= step} onClick={() => setStep(index)}><span>{index < step ? <Check size={13}/> : index + 1}</span>{title}</button></li>)}</ol>
    {error && <p className="setup-error" role="alert">{error}</p>}
    {!existing && step === 0 && <div className="setup-manager-box"><p><strong>{msg("m_7471f434747ee75a")}</strong>{msg("m_b645c37f96ff9c0f")}</p><button type="button" className="primary" disabled={busy || !name.trim()} onClick={startWithPm}>{msg("m_32ee3b3c67bb3c91")}</button>{managerNote && <p role="alert">{managerNote}</p>}</div>}
    <div className="setup-content">
      {step === 0 && <div className="setup-step"><div className="setup-step-heading"><h3>{msg("m_368712124360e6f2")}</h3><p>{msg("m_360582f2131d77f2")}</p></div><label className="setup-field">{msg("m_5608987045ee230d")}<input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={80} disabled={!!existing || busy} placeholder={msg("m_019e602c30f8a7c9")}/></label><label className="setup-field">{msg("m_12d96c53be960603")}<textarea value={purpose} onChange={e => setPurpose(e.target.value)} maxLength={1500} rows={4} placeholder={msg("m_8889c6e69e969d30")}/><small>{msg("m_b623bf2835e525db")}</small></label>{!existing && <fieldset className="setup-mode"><legend>{msg("m_153e900124cf644f")}</legend><label><input type="radio" checked={mode === 'attach'} onChange={() => setMode('attach')}/><span><strong>{msg("m_0baef62cbc5d3b70")}</strong><small>{msg("m_9d7d2c66bdbd51cd")}</small></span></label><label><input type="radio" checked={mode === 'create'} onChange={() => setMode('create')}/><span><strong>{msg("m_6addea0e596a2612")}</strong><small>{msg("m_3ecc000f1d0ef72c")}</small></span></label></fieldset>}<button className="setup-recommend" type="button" disabled={busy || !purpose.trim()} onClick={recommend}><Sparkles size={17}/><span><strong>{msg("m_6eb9d010617148b6")}</strong><small>{msg("m_f6450f237e5c8916")}</small></span><ArrowRight size={16}/></button></div>}
      {step === 1 && <div className="setup-step"><div className="setup-step-heading"><h3>{msg("m_4ffe2ca488b7d8a0")}</h3><p>{msg("m_746e65fb5fcc6032")}</p></div>{recommendation && <p className="setup-recommendation" role="status"><Sparkles size={16}/>{recommendation}</p>}<div className="setup-template-list">{templates.map(item => { const parent = company.templates.find(t => t.id === item.parentId); return <label key={item.id} className="setup-choice" style={{ '--depth': item.depth }} data-selected={templateIds.includes(item.id)}><input type="checkbox" checked={templateIds.includes(item.id)} onChange={() => toggleTemplate(item.id)}/><span className="setup-choice-copy"><strong>{item.name}</strong><small>{parent ? msg("m_12409f1983c4d323", { value0: (parent.name) }) : msg("m_8f293c3b3e36c183")}{item.purpose ? msg("m_9402340e7f9df61e", { value0: (item.purpose) }) : ''}</small></span><ChevronRight size={14}/></label>; })}</div><section className="setup-parts"><h4>{msg("m_bdbf83543240d0b5")}</h4><p>{msg("m_f1dc51e6174dfe1f")}</p>{components.map((part, index) => <div className="setup-part" key={index}><input aria-label={msg("m_172282c876107620")} placeholder={msg("m_df572d06db6ff76b")} value={part.name} onChange={e => setComponents(old => old.map((item, i) => i === index ? { ...item, name: e.target.value } : item))}/><select aria-label={msg("m_16881a014a29cd8b")} value={part.templateId} onChange={e => setComponents(old => old.map((item, i) => i === index ? { ...item, templateId: e.target.value } : item))}><option value="">{msg("m_4c5ead5d44c72f29")}</option>{templates.map(item => <option key={item.id} value={item.id}>{'  '.repeat(item.depth)}{item.name}</option>)}</select><button type="button" aria-label={msg("m_dffb29f37b0422ea")} onClick={() => setComponents(old => old.filter((_, i) => i !== index))}><X size={15}/></button></div>)}<button type="button" className="setup-add" onClick={() => setComponents(old => [...old, { name: '', templateId: '' }])}><Plus size={16}/>{msg("m_9f4caf93d34cd0c5")}</button></section></div>}
      {step === 2 && <div className="setup-step"><div className="setup-step-heading"><h3>{msg("m_565224cc500c960e")}</h3><p>{msg("m_809fdbf4882d627b")}</p></div><div className="setup-role-list">{company.roles.map(role => <label key={role.id} className="setup-choice setup-role" data-selected={role.id === 'project-manager' || roleIds.includes(role.id)}><input type="checkbox" checked={role.id === 'project-manager' || roleIds.includes(role.id)} disabled={role.id === 'project-manager'} onChange={() => toggle(roleIds, setRoleIds, role.id)}/><span className="setup-choice-copy"><strong>{role.name}{role.id === 'project-manager' ? msg("m_9b93c804c00e1e5f") : ''}</strong><small>{role.purpose || msg("m_51a0cc4c30b6ab8a")}</small><span className="setup-models">{msg("m_d0d1d2fc7508b62e")}{role.models?.codex?.model || '—'}{msg("m_e9f4cc4c99c0f1a2")}{role.models?.claude?.model || '—'}</span></span></label>)}</div>{!!company.addons.length && <section className="setup-parts"><h4>{msg("m_111f564576100f79")}</h4><p>{msg("m_b7c246bd32b9a8fc")}</p><div className="setup-role-list">{company.addons.map(addon => <label key={addon.id} className="setup-choice" data-selected={addonIds.includes(addon.id)}><input type="checkbox" checked={addonIds.includes(addon.id)} onChange={() => toggle(addonIds, setAddonIds, addon.id)}/><span className="setup-choice-copy"><strong>{addon.name}</strong><small>{addon.purpose}</small></span></label>)}</div></section>}</div>}
      {step === 3 && <div className="setup-step"><div className="setup-step-heading"><h3>{msg("m_63b848b61cf81f54")}</h3><p>{msg("m_f9a973fae01394d0")}</p></div><div className="setup-review"><section><span>{msg("m_7b321d627cb15a81")}</span><strong>{name}</strong><p>{purpose || msg("m_a7b9108a0542c135")}</p><small>{!existing && (mode === 'attach' ? msg("m_425c910ba5025111") : msg("m_8acee6b31bf89adf"))}</small></section><section><span>{msg("m_9aebe77a1345fe53")}</span><strong>{selectedTemplates.length + components.length}{msg("m_c626b08f0aa7c624")}</strong><p>{[...selectedTemplates.map(t => t.name), ...components.map(c => `${c.name} · ${company.templates.find(t => t.id === c.templateId)?.name || ''}`)].join(' · ') || msg("m_4321b06a1c77ec9c")}</p></section><section><span>{msg("m_64868aadb674fd52")}</span><strong>{selectedRoles.length}{msg("m_dc45619bcf320798")}</strong><p>{selectedRoles.map(r => r.name).join(' · ') || msg("m_a3bcbdac7bd79476")}</p></section>{!!addonIds.length && <section><span>{msg("m_111f564576100f79")}</span><p>{company.addons.filter(a => addonIds.includes(a.id)).map(a => a.name).join(' · ')}</p></section>}</div></div>}
    </div><footer><button type="button" disabled={busy} onClick={step ? () => setStep(step - 1) : onClose}>{step ? <><ArrowLeft size={15}/>{msg("m_b68a3150ea85d32c")}</> : msg("m_72278748133ac996")}</button><button type="button" className="primary" disabled={busy || !canAdvance} onClick={step === steps.length - 1 ? save : () => setStep(step + 1)}>{busy ? msg("m_dd292f855cd86f29") : step === steps.length - 1 ? existing ? msg("m_f63044f8dff1f173") : msg("m_30f292b60d4860c9") : msg("m_26183306dcac3460")}{step === steps.length - 1 ? <Check size={15}/> : <ArrowRight size={15}/>}</button></footer>
  </section></div>;
}
