import { msg } from './i18n.mjs';
import React, { useState } from 'react';
import { FilesPlan } from './file-plans.jsx';
const example = JSON.stringify({ format: 'arkelab-migration', schema: 1, id: 'project.config', version: '1.0.0', files: [{ path: 'arkelab.project.json', adapter: 'json', operations: [{ op: 'add', path: '/documentation', value: ['README.md'] }] }] }, null, 2);
export function MigrationOperations({ project, call, update }) {
  const [manifest, setManifest] = useState(example), [plan, setPlan] = useState(null), [busy, setBusy] = useState(false);
  const [name, setName] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [section, setSection] = useState('dependencies');
  const prepare = async (action, args) => { setBusy(true); setPlan(null); try { setPlan(await call(action, { projectId: project, ...args })); } finally { setBusy(false); } };
  return <section className="domain-page">
    <h2>{msg("m_f6e6b9b9117e98ef")}</h2>
    <p>{msg("m_9334115e6b923e4c")}</p>
    <label className="agent-question">{msg("m_85363e174d4742fc")}<textarea aria-label={msg("m_85363e174d4742fc")} disabled={busy} className="merge-editor" value={manifest} maxLength={64000} onChange={e => { setManifest(e.target.value); setPlan(null); }} /></label>
    <button disabled={!project || busy} onClick={() => prepare('migration:plan', { manifest })}>{msg("m_136730c66059132a")}</button>
    <details><summary>{msg("m_750b23251e3f5463")}</summary>
      <p>{msg("m_4f20db2adcec8430")}</p>
      <div className="service-form">
        <label>{msg("m_6fb718d1a81ec6bb")}<select disabled={busy} value={section} onChange={e => { setSection(e.target.value); setPlan(null); }}>{['dependencies','devDependencies','peerDependencies','optionalDependencies'].map(value => <option key={value}>{value}</option>)}</select></label>
        <label>{msg("m_4e71a7ac80c6e669")}<input disabled={busy} value={name} onChange={e => { setName(e.target.value); setPlan(null); }} /></label>
        <label>{msg("m_79bb3dc6149a6a78")}<input disabled={busy} value={from} onChange={e => { setFrom(e.target.value); setPlan(null); }} /></label>
        <label>{msg("m_878ca00bb07a79ea")}<input disabled={busy} value={to} placeholder="2.0.0" onChange={e => { setTo(e.target.value); setPlan(null); }} /></label>
      </div><button disabled={!project || busy || !name || !from || !to} onClick={() => prepare('dependency:plan', { name, from, to, section })}>{msg("m_0de7aa5f4716f7d3")}</button>
    </details>
    {plan && <FilesPlan key={plan.id} plan={plan} update={update} done={() => setPlan(null)} />}
  </section>;
}
