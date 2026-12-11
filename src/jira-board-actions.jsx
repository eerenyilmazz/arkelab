import { msg } from './i18n.mjs';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bug, CalendarDays, ChevronDown, CircleUserRound, CornerDownLeft, Layers3, SquareCheck } from 'lucide-react';

function JiraTypeIcon({ name = '' }) {
  if (/bug|error/i.test(name)) return <Bug size={15} className="tb-jira-type-bug" />;
  if (/feature|story|epic/i.test(name)) return <Layers3 size={15} className="tb-jira-type-feature" />;
  return <SquareCheck size={15} className="tb-jira-type-task" />;
}

function JiraQuickPeople({ id, issueKey, call, choose, value }) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState(null);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      const result = await call('jira:assignees', { id, key: issueKey, query });
      if (active) setPeople(result || []);
    }, query ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [id, query]);

  return <>
    <input autoFocus aria-label={msg("m_1f47e763eb8cf6f6")} placeholder={msg("m_1f47e763eb8cf6f6")} value={query} onChange={event => setQuery(event.target.value)} />
    <div className="tb-quick-options">
      <button type="button" aria-pressed={!value} onClick={() => choose(null)}>
        <CircleUserRound size={17} />{msg("m_cc19f1a03fc0d372")}</button>
      {(people || []).map(person => <button type="button" key={person.id} aria-pressed={person.id === value} onClick={() => choose(person)}>
        <span className="tb-quick-initial">{person.name.slice(0, 1).toLocaleUpperCase('tr')}</span>
        <span>{person.name}</span>
      </button>)}
      {people?.length === 0 && query.trim() && <small role="status">{msg("m_3dca243b1b43d77f")}</small>}
    </div>
  </>;
}

export function JiraCardAssignee({ id, issueKey, call, onSaved, value, children }) {
  const [position, setPosition] = useState(null);
  const [saving, setSaving] = useState(false);
  const anchor = useRef(null);
  const panel = useRef(null);
  useEffect(() => {
    if (!position) return;
    const dismiss = event => {
      if (!panel.current?.contains(event.target) && !anchor.current?.contains(event.target)) setPosition(null);
    };
    const scroll = event => { if (!panel.current?.contains(event.target)) setPosition(null); };
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', scroll);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', scroll);
    };
  }, [position]);
  return <>
    <button ref={anchor} type="button" className="tb-card-assignee-button" aria-label={msg("m_dbd83af58b46047b")}
      aria-expanded={!!position} disabled={saving} onDragStart={event => event.preventDefault()} onClick={event => {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        const width = Math.min(252, window.innerWidth - 16);
        setPosition(position ? null : {
          width, left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
          ...(window.innerHeight - rect.bottom < 220 && rect.top > 220
            ? { bottom: window.innerHeight - rect.top + 5 } : { top: rect.bottom + 5 }),
        });
      }}>{children}</button>
    {position && createPortal(<div ref={panel} className="tb-quick-popover" style={position}
      onClick={event => event.stopPropagation()} onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape') { setPosition(null); anchor.current?.focus(); }
      }}>
      <JiraQuickPeople id={id} issueKey={issueKey} call={call} value={value} choose={async person => {
        setPosition(null);
        setSaving(true);
        try {
          if (await call('jira:assign', { id, key: issueKey, accountId: person?.id || null })) await onSaved();
        } finally { setSaving(false); }
      }} />
    </div>, document.body)}
  </>;
}

export function JiraQuickAdd({ column, call, onSaved }) {
  const [open, setOpen] = useState(false);
  const [types, setTypes] = useState([]);
  const [assignee, setAssignee] = useState(null);
  const [type, setType] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [control, setControl] = useState(null);
  const panel = useRef(null);
  const titleInput = useRef(null);
  const [sending, setSending] = useState(null);
  const busy = Boolean(sending);
  const composer = useRef(null);
  useEffect(() => {
    if (!open || title.trim() || busy) return;
    function closeEmpty(event) {
      if (!composer.current?.contains(event.target) && !panel.current?.contains(event.target)) {
        setControl(null);
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', closeEmpty);
    return () => document.removeEventListener('pointerdown', closeEmpty);
  }, [open, title, busy]);
  useEffect(() => {
    if (!control) return;
    function dismiss(event) {
      if (!panel.current?.contains(event.target) && !control.anchor.contains(event.target)) setControl(null);
    }
    function closeOnScroll(event) {
      if (!panel.current?.contains(event.target)) setControl(null);
    }
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('scroll', closeOnScroll, true);
    window.addEventListener('resize', closeOnScroll);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('scroll', closeOnScroll, true);
      window.removeEventListener('resize', closeOnScroll);
    };
  }, [control]);

  function selectControl(name, event) {
    const anchor = event.currentTarget;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(252, window.innerWidth - 16);
    const above = window.innerHeight - rect.bottom < 220 && rect.top > 220;
    setControl(control?.name === name ? null : {
      name, anchor, style: {
        width, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        ...(above ? { bottom: window.innerHeight - rect.top + 5 } : { top: rect.bottom + 5 }),
      },
    });
  }

  function finishChoice() {
    setControl(null);
    titleInput.current?.focus({ preventScroll: true });
  }

  function escape(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (control) finishChoice();
    else if (!busy) setOpen(false);
  }
  const [message, setMessage] = useState('');
  const id = column.connectionId;

  useEffect(() => {
    if (open && type) call('jira:prepare-create', { id, issueTypeId: type }, true);
  }, [id, open, type]);

  async function start() {
    setOpen(true);
    const result = await call('jira:types', { id });
    if (!result) return;
    setTypes(result);
    setType((result.find(item => /^(task)$/i.test(item.name)) || result[0])?.id || '');
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !type || !title.trim()) return;
    const draft = { title: title.trim(), date, assignee, type };
    setControl(null);
    setSending(draft);
    setMessage('');
    setOpen(false);
    setTitle('');
    setDate('');
    setAssignee(null);
    try {
      const result = await call('jira:board-create', {
        id, column: column.columnKey, title: draft.title, issueTypeId: draft.type,
        dueDate: draft.date, assigneeId: draft.assignee?.id,
      });
      if (!result) {
        setTitle(draft.title);
        setDate(draft.date);
        setAssignee(draft.assignee);
        setType(draft.type);
        setOpen(true);
        return;
      }
      setMessage(result.message || '');
      await onSaved();
    } finally {
      setSending(null);
    }
  }

  return <>
    {message && <p role="status" className="tb-scope-note">{message}</p>}
    {sending && <div className="tb-card tb-quick-pending" role="status" aria-busy="true">
      <strong>{sending.title}</strong>
      <small>{msg("m_47a46f17c45b688e")}</small>
    </div>}
    {!open ? <button className="tb-jira-inline-add" type="button" disabled={busy} aria-label={column.label + msg("m_e60552584f820a91")} onClick={start}>＋</button> :
      <form ref={composer} className="tb-jira-compose" onSubmit={submit} onKeyDown={escape}>
        <textarea ref={titleInput} rows={2} aria-label={msg("m_20e033c196d07f8b")} placeholder={msg("m_f55aac09fd541819")}
          maxLength={255} autoFocus value={title} onChange={event => setTitle(event.target.value)} required
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form.requestSubmit();
            }
          }} />
        <div className="tb-jira-quick-tools">
          <button type="button" aria-label={msg("m_29522afcf0264e1f")} title={types.find(item => item.id === type)?.name}
            aria-expanded={control?.name === 'type'} onClick={event => selectControl('type', event)}>
            <JiraTypeIcon name={types.find(item => item.id === type)?.name} /><ChevronDown size={11} />
          </button>
          <button type="button" aria-label={msg("m_a06e58fecf2583ce")} title={date || undefined} data-selected={!!date}
            aria-expanded={control?.name === 'date'} onClick={event => selectControl('date', event)}><CalendarDays size={16} /></button>
          <button type="button" aria-label={msg("m_0ea3a1b733f15122")} title={assignee?.name} data-selected={!!assignee}
            aria-expanded={control?.name === 'assignee'} onClick={event => selectControl('assignee', event)}><CircleUserRound size={17} /></button>
          <button type="submit" className="tb-quick-submit" aria-label={msg("m_9c7b694610e7e9f9")} disabled={busy || !type || !title.trim()}><CornerDownLeft size={16} /></button>
        </div>
        {control && createPortal(<div ref={panel} className="tb-quick-popover" style={control.style} onKeyDown={escape}>
          {control.name === 'type' && <div className="tb-quick-options">
            {types.map(item => <button type="button" key={item.id} aria-pressed={type === item.id} onClick={() => { setType(item.id); finishChoice(); }}>
              <JiraTypeIcon name={item.name} /><span>{item.name}</span>
            </button>)}
          </div>}
          {control.name === 'date' && <input autoFocus aria-label={msg("m_a06e58fecf2583ce")} type="date" value={date} onChange={event => setDate(event.target.value)} />}
          {control.name === 'assignee' && <JiraQuickPeople id={id} call={call} value={assignee?.id} choose={person => { setAssignee(person); finishChoice(); }} />}
        </div>, document.body)}
      </form>}
  </>;
}

export function JiraIssueDetails({ id, issueKey, version, call, onSaved }) {
  const [detail, setDetail] = useState(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [mode, setMode] = useState('');
  const [types, setTypes] = useState([]);
  const [type, setType] = useState('');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [reverse, setReverse] = useState(false);

  async function run(action) {
    setBusy(true);
    setNotice('');
    try {
      if (action === 'subtask-types' || action === 'link-types') {
        const response = await call('jira:issue-action', { id, key: issueKey, action });
        if (!response) return;
        setMode(action);
        setTypes(response);
        setType(response[0]?.id || '');
        setValue('');
        setReverse(false);
        return;
      }
      const result = action === 'subtask'
        ? await call('jira:board-create', { id, parent: issueKey, title: value, issueTypeId: type })
        : await call('jira:issue-action', { id, key: issueKey, action, target: value.trim().toUpperCase(), type, reverse });
      if (!result || result.saved === false) return;
      setNotice(result.message || '');
      setMode('');
      setRevision(revision + 1);
      await onSaved();
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    call('jira:detail', { id, key: issueKey }, true).then(result => {
      if (!active) return;
      setDetail(result);
      setFailed(!result);
    });
    return () => { active = false; };
  }, [id, issueKey, version, revision]);
  if (!detail) return <p role="status">{failed ? msg("m_ce41d3036554e55d") : msg("m_62e0ff32d8fdc09b")}</p>;
  return <section className="tb-jira-detail">
    <div><strong>{detail.key} · {detail.status}</strong> <button type="button" className="tb-btn" onClick={() => call('jira:open', { id, key: issueKey })}>{msg("m_be4ce477f6041bfc")}</button></div>
    {detail.description && <p className="tb-jira-description">{detail.description}</p>}
    <dl>{detail.fields.filter(([, value]) => value).map(([name, value]) => <React.Fragment key={name}><dt>{name}</dt><dd>{String(value)}</dd></React.Fragment>)}</dl>
    {!!detail.attachments.length && <p>{msg("m_eee5887f08824cd6")}{detail.attachments.join(', ')}</p>}
    {!!detail.related.length && <p>{msg("m_efb708d8015b1c34")}{detail.related.join(', ')}</p>}
    {!!detail.comments.length && <details><summary>{msg("m_501d5a2d8a9ebf3e")}{detail.comments.length}</summary>{detail.comments.map(item => <p key={item.id}><strong>{item.author}</strong><br />{item.body}</p>)}</details>}
    <div className="tb-jira-move">
      <button className="tb-btn" type="button" disabled={busy} onClick={() => run('attachment')}>{msg("m_cfa6c62bae4698b4")}</button>
      <button className="tb-btn" type="button" disabled={busy} onClick={() => run('subtask-types')}>{msg("m_c56c68dae41d7ff2")}</button>
      <button className="tb-btn" type="button" disabled={busy} onClick={() => run('link-types')}>{msg("m_ef2bfccf81226546")}</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {mode && <form className="tb-jira-inline" onSubmit={event => {
      event.preventDefault();
      run(mode === 'subtask-types' ? 'subtask' : 'link');
    }}>
      {!types.length && <p role="status">{msg("m_c6150786418a448c")}</p>}
      <select aria-label={msg("m_1cff8a95c840c89a")} value={type} onChange={event => setType(event.target.value)}>{types.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      {mode === 'link-types' && <select aria-label={msg("m_0239ea15c7ae9895")} value={Number(reverse)} onChange={event => setReverse(event.target.value === '1')}>
        <option value="0">{types.find(item => item.id === type)?.outward || msg("m_974fcc914fc75dbd")}</option>
        <option value="1">{types.find(item => item.id === type)?.inward || msg("m_8d53dde628cc0b97")}</option>
      </select>}
      <input aria-label={mode === 'subtask-types' ? msg("m_b9c476bb7f314bf8") : msg("m_ffe4c86fbe8807b0")} value={value} onChange={event => setValue(event.target.value)} maxLength={255} required />
      <div><button className="tb-btn" disabled={busy || !type || !value.trim()}>{msg("m_c1fe2ecdff02ec1d")}</button>
        <button type="button" className="tb-btn" disabled={busy} onClick={() => setMode('')}>{msg("m_39a8d28c1c6b8f0c")}</button></div>
    </form>}
    <JiraFieldEditor id={id} issueKey={issueKey} call={call} onSaved={async () => {
      setRevision(value => value + 1);
      await onSaved();
    }} />
    {!!detail.history.length && <details><summary>{msg("m_84b4adcfe31589a5")}</summary>{detail.history.map((item, i) => <p key={i}>{item.field} · {item.from || '—'} → {item.to || '—'}</p>)}</details>}
  </section>;
}

function JiraFieldEditor({ id, issueKey, call, onSaved }) {
  const [fields, setFields] = useState(null);
  const [field, setField] = useState('');
  const [value, setValue] = useState('');
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState([]);
  const [busy, setBusy] = useState(false);
  const current = fields?.find(item => item.id === field);

  function choose(item) {
    setField(item?.id || '');
    setValue(item?.value || '');
    setQuery('');
    setPeople(item?.currentLabel ? [{ id: item.value, name: item.currentLabel }] : []);
  }

  async function open() {
    setBusy(true);
    try {
      const result = await call('jira:edit', { id, key: issueKey });
      if (result) {
        setFields(result);
        choose(result[0]);
      }
    } finally {
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await call('jira:edit', { id, key: issueKey, field, value: value.trim() });
      if (result?.saved) {
        setFields(null);
        await onSaved();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!fields) return <button className="tb-btn" type="button" disabled={busy} onClick={open}>{msg("m_3641e5e603101ac9")}</button>;
  return <form onSubmit={save} className="tb-jira-inline">
    {!fields.length && <p role="status">{msg("m_fef341abf1b52d92")}</p>}
    {current && <>
      <select aria-label={msg("m_6917ea0fd5db9230")} value={field} onChange={event => choose(fields.find(item => item.id === event.target.value))}>
        {fields.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      {current.type === 'user' && <div>
        <input aria-label={msg("m_0b82f04d3f65f717")} value={query} onChange={event => setQuery(event.target.value)} />
        <button className="tb-btn" type="button" disabled={!query.trim()} onClick={async () => {
          const result = await call('jira:assignees', { id, query, key: issueKey, reporter: field === 'reporter' });
          if (result) {
            setPeople(result);
            setValue(result[0]?.id || '');
          }
        }}>{msg("m_61d890aa47c1dae7")}</button>
      </div>}
      {['choice', 'user'].includes(current.type)
        ? <select aria-label={current.label} required={current.required} value={value} onChange={event => setValue(event.target.value)}>
          <option value="">—</option>{(current.type === 'user' ? people : current.options).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        : <input aria-label={current.label} required={current.required} type={current.type === 'date' ? 'date' : 'text'} value={value} maxLength={255} onChange={event => setValue(event.target.value)} />}
    </>}
    <div><button className="tb-btn" disabled={busy || !current || value === current.value}>{msg("m_c1fe2ecdff02ec1d")}</button>
      <button className="tb-btn" type="button" disabled={busy} onClick={() => setFields(null)}>{msg("m_39a8d28c1c6b8f0c")}</button></div>
  </form>;
}
