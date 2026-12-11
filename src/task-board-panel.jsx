import { msg } from './i18n.mjs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleCheck,
  Columns3,
  ChevronsLeftRight,
  ChevronsRightLeft,
  Inbox,
  List,
  MessageSquare,
  Play,
  Plus,
  Search,
  Trash2,
  GitBranch,
  GitMerge,
  CalendarDays,
  ChartGantt,
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  Zap,
  X,
} from 'lucide-react';
import './task-board-panel.css';
import { cardKey } from './card-key.mjs';
import { JiraQuickAdd, JiraIssueDetails, JiraCardAssignee } from './jira-board-actions.jsx';
import { jiraBoardColumns, jiraBoardTasks } from './jira-board-columns.mjs';

const columns = [
  ['todo', msg('m_4ff402d768211082')],
  ['triage', msg('m_4ffbef3c08edfa38')],
  ['ready', msg('m_5fa7aac5375c5815')],
  ['in_progress', msg('m_b4cc4b07c300103a')],
  ['in_review', msg('m_2677214a9268a547')],
  ['in_test', msg('m_481a209711855197')],
  ['blocked', msg('m_18f2a0947f9d6523')],
  ['done', msg('m_11a6767d5674c7e4')],
  ['cancelled', msg('m_d353a99eb4556847')],
];
const columnLabel = Object.fromEntries(columns);
// Mirrors electron/task-board.cjs so a drag only lights up columns the backend accepts.
const transitions = {
  todo: ['triage', 'ready', 'cancelled'],
  triage: ['todo', 'ready', 'blocked', 'cancelled'],
  ready: ['todo', 'triage', 'in_progress', 'blocked', 'cancelled'],
  in_progress: ['ready', 'in_review', 'in_test', 'blocked', 'cancelled'],
  in_review: ['in_progress', 'in_test', 'blocked', 'done', 'cancelled'],
  in_test: ['in_progress', 'in_review', 'blocked', 'done', 'cancelled'],
  blocked: ['todo', 'triage', 'ready', 'in_progress', 'cancelled'],
  done: ['todo', 'ready'],
  cancelled: ['todo', 'triage'],
};
const closedStatuses = ['done', 'cancelled'];
const issueTypes = [
  ['task', 'Task'],
  ['bug', 'Bug'],
  ['story', 'Story'],
  ['epic', 'Epic'],
];
const priorities = [
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['critical', 'Critical'],
];
const priorityLabel = Object.fromEntries(priorities);
const sprintStatusLabels = { planned: 'Planned', active: 'Active', completed: 'Completed' };
const historyLabels = {
  created: 'Created',
  status: 'Status',
  comment: 'Comment',
  title: 'Title',
  description: 'Description',
  issueType: 'Tip',
  priority: 'Priority',
  assignee: 'Assignee',
  dueAt: 'Due',
  sprintId: 'Sprint',
  storyPoints: 'Score',
  effortMinutes: 'Effort',
  labels: 'Labels',
  links: 'Links',
  'roles.developer': 'Developer',
  'roles.tester': 'Tester',
  'roles.pm': 'PM',
};
const pendingOutbox = new Set([
  'queued',
  'sending',
  'uncertain',
  'conflict',
  'blocked',
]);

function boardSourceFor(project) {
  if (
    project?.taskSource &&
    ['local', 'jira', 'mixed'].includes(project.taskSource)
  )
    return project.taskSource;
  return project?.kind === 'arkelab-source' ? 'local' : 'mixed';
}

function matchesBoardSource(task, boardSource) {
  if (boardSource === 'mixed') return true;
  if (boardSource === 'jira') return task.source === 'jira';
  return task.source !== 'jira';
}

function remoteIssueKey(task) {
  if (typeof task.remoteId !== 'string' || !task.remoteId.includes(':'))
    return null;
  return task.remoteId.slice(task.remoteId.indexOf(':') + 1);
}

function pendingOutboxForTask(task, connections) {
  if (task.source !== 'jira') return 0;
  const key = remoteIssueKey(task);
  return connections.reduce((total, connection) => {
    if (task.integrationId && connection.id !== task.integrationId) return total;
    return (
      total +
      (connection.outbox || []).filter(
        (item) =>
          pendingOutbox.has(item.status) &&
          (!key || item.key === key || item.taskId === task.id),
      ).length
    );
  }, 0);
}

function initials(name) {
  const parts = String(name || '').trim().split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || '?';
}

// The same person always gets the same avatar tint.
function avatarHue(name) {
  let hash = 0;
  for (const char of String(name || '')) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

function Avatar({ name }) {
  if (!name) return <span className="tb-avatar empty" title={msg("m_5f6040e43240785e")} />;
  return (
    <span className="tb-avatar" title={name} style={{ '--hue': avatarHue(name) }}>
      {initials(name)}
    </span>
  );
}

function PriorityPill({ priority }) {
  const value = priority || 'medium';
  return (
    <span className="tb-pill" data-priority={value}>
      {priorityLabel[value] || value}
    </span>
  );
}

function TaskDetail({
  task,
  call,
  refresh,
  projectId,
  onClose,
  focusTerminal,
  sessions,
  jiraConnections,
  sprints,
  gitLink,
  query,
  onGitChanged,
  onOpenGit,
}) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draft, setDraft] = useState({
    title: task.title,
    issueType: task.issueType || 'task',
    priority: task.priority || 'medium',
    assignee: task.assignee || '',
    dueAt: task.dueAt ? task.dueAt.slice(0, 10) : '',
    sprintId: task.sprintId || '',
    storyPoints: task.storyPoints ?? '',
    effortMinutes: task.effortMinutes ?? '',
    developer: task.roles?.developer || '',
    tester: task.roles?.tester || '',
    pm: task.roles?.pm || '',
    labels: Array.isArray(task.labels) ? task.labels.join(', ') : '',
    description: task.description || '',
  });
  const [detailRevision, setDetailRevision] = useState(0);
  const source = task.source === 'jira' ? 'jira' : 'local';
  const related = (sessions || []).filter((s) => s.taskId === task.id);
  const pendingCard = pendingOutboxForTask(task, jiraConnections || []);
  const sprintChoices = (sprints || []).filter(
    (sprint) => sprint.status !== 'completed' || sprint.id === task.sprintId,
  );
  const legacySprint =
    task.sprintId && !sprintChoices.some((sprint) => sprint.id === task.sprintId);
  const sprintChanged = draft.sprintId !== (task.sprintId || '');
  const set = (key) => (e) => setDraft((old) => ({ ...old, [key]: e.target.value }));
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const labels = draft.labels
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .slice(0, 20);
      const ok = await call('task:update', {
        id: task.id,
        changes: {
          ...(source !== 'jira' && draft.title.trim() !== task.title
            ? { title: draft.title }
            : {}),
          issueType: draft.issueType,
          priority: draft.priority,
          assignee: draft.assignee.trim() || null,
          dueAt: draft.dueAt || null,
          ...(sprintChanged ? { sprintId: draft.sprintId || null } : {}),
          storyPoints:
            draft.storyPoints === '' ? null : Number(draft.storyPoints),
          effortMinutes:
            draft.effortMinutes === ''
              ? null
              : Number.parseInt(draft.effortMinutes, 10),
          labels,
          description: draft.description,
          roles: {
            developer: draft.developer.trim() || null,
            tester: draft.tester.trim() || null,
            pm: draft.pm.trim() || null,
          },
        },
      });
      if (ok) await refresh();
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ok = await call('task:delete', { id: task.id });
      if (ok) {
        onClose();
        await refresh();
      }
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  };
  const postComment = async () => {
    if (busy || !comment.trim()) return;
    setBusy(true);
    try {
      const ok = await call('task:comment', {
        id: task.id,
        text: comment,
      });
      if (ok) {
        setComment('');
        setDetailRevision(value => value + 1);
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="tb-detail" aria-label={task.title}>
      <header className="tb-detail-head">
        <span className="tb-key">
          {task.key || task.id.slice(0, 8)}
          {source === 'jira' && <em className="tb-source">{msg("m_8b9b0b3f792de8a6")}</em>}
          {pendingCard ? msg("m_d4ced0f8d5bb76d9") + pendingCard : ''}
        </span>
        <button type="button" className="tb-icon" aria-label={msg('m_7b31a9fc4816824b')} onClick={onClose}>
          <X size={15} />
        </button>
      </header>
      <div className="tb-detail-body">
        {source === 'jira' && task.integrationId && <JiraIssueDetails key={task.id} id={task.integrationId} issueKey={cardKey(task)} version={String(task.remoteUpdatedAt) + detailRevision} call={query || call} onSaved={refresh} />}
        {source === 'jira' ? (
          <h2 className="tb-detail-title">{task.title}</h2>
        ) : (
          <textarea
            className="tb-detail-title"
            aria-label={msg("m_a3b8c0cb41b2b0fe")}
            rows={2}
            value={draft.title}
            maxLength={300}
            onChange={set('title')}
          />
        )}
        {source !== 'jira' && <>
        <div className="tb-detail-status">
          <select
            aria-label={msg("m_8bd057388e28cfe9")}
            data-status={task.status}
            disabled={source === 'jira'}
            value={task.status}
            onChange={async (e) => {
              await call('task:move', { id: task.id, status: e.target.value });
              await refresh();
            }}
          >
            {columns.map(([value, title]) => (
              <option
                key={value}
                value={value}
                disabled={value !== task.status && !(transitions[task.status] || []).includes(value)}
              >
                {title}
              </option>
            ))}
          </select>
          {task.createdBy && <small>{msg("m_599bd6fcdcbbc874")}{task.createdBy}</small>}
        </div>
        <label className="tb-field wide">{msg("m_e7ae0d9a164c41e5")}<textarea rows={5} value={draft.description} onChange={set('description')} />
        </label>
        <div className="tb-detail-grid">
          <label className="tb-field">{msg("m_a4245a3c4f566cab")}<select value={draft.issueType} onChange={set('issueType')}>
              {issueTypes.map(([value, title]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          <label className="tb-field">{msg("m_10cc43323876c835")}<select value={draft.priority} onChange={set('priority')}>
              {priorities.map(([value, title]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          <label className="tb-field">{msg("m_0ea3a1b733f15122")}<input value={draft.assignee} maxLength={120} list="task-board-members" onChange={set('assignee')} />
          </label>
          <label className="tb-field">{msg("m_fd04788626e5f87b")}<select disabled={source === 'jira'} value={draft.sprintId} onChange={set('sprintId')}>
              <option value="">{msg("m_bf986e9a4f860eb0")}</option>
              {legacySprint && (
                <option value={task.sprintId}>{task.sprintName || task.sprintId}</option>
              )}
              {sprintChoices.map((sprint) => (
                <option key={sprint.id} value={sprint.id}>
                  {sprint.name + ' · ' + sprintStatusLabels[sprint.status]}
                </option>
              ))}
            </select>
          </label>
          <label className="tb-field">{msg("m_7215196caf420786")}<input type="number" min="0" max="100" value={draft.storyPoints} onChange={set('storyPoints')} />
          </label>
          <label className="tb-field">{msg("m_d657990803938b8f")}<input type="number" min="0" value={draft.effortMinutes} onChange={set('effortMinutes')} />
          </label>
          <label className="tb-field">{msg("m_a06e58fecf2583ce")}<input type="date" value={draft.dueAt} onChange={set('dueAt')} />
          </label>
          <label className="tb-field">{msg("m_a35ce1958f52ddff")}<input value={draft.labels} placeholder={msg("m_3a6a42b283ba06f7")} onChange={set('labels')} />
          </label>
          <label className="tb-field">{msg("m_9ed367f359c1954c")}<input value={draft.developer} maxLength={120} list="task-board-members" onChange={set('developer')} />
          </label>
          <label className="tb-field">{msg("m_22f5d6caa1708963")}<input value={draft.tester} maxLength={120} list="task-board-members" onChange={set('tester')} />
          </label>
          <label className="tb-field">{msg("m_6b987654a4116384")}<input value={draft.pm} maxLength={120} list="task-board-members" onChange={set('pm')} />
          </label>
        </div>
        </>}
        <div className="tb-detail-actions">
          {source !== 'jira' && <button type="button" className="tb-primary" disabled={busy || !draft.title.trim()} onClick={save}>{msg("m_c1fe2ecdff02ec1d")}</button>}
          <button
            type="button"
            disabled={busy || !projectId}
            onClick={async () => {
              const result = await (query || call)('handoff', {
                projectId,
                taskId: task.id,
              });
              if (result?.path) {
                const live = related.find((s) => s.status === 'running');
                if (live) focusTerminal?.(live.id);
              }
            }}
          >
            {msg('m_c23a7ef2500e2322')}
          </button>
          {source !== 'jira' &&
            (confirmDelete ? (
              <>
                <button type="button" className="tb-danger" disabled={busy} onClick={remove}>{msg("m_adaca295ad5f08f7")}</button>
                <button type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>{msg("m_39a8d28c1c6b8f0c")}</button>
              </>
            ) : (
              <button type="button" className="tb-icon" aria-label={msg("m_7db419108785aae2")} disabled={busy} onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} />
              </button>
            ))}
        </div>
        <DoneChecklist task={task} call={call} refresh={refresh} disabled={busy || source === 'jira'} />
        {cardKey(task) && (
          <DevelopmentPanel task={task} link={gitLink} query={query || call} onChanged={onGitChanged} onOpenGit={onOpenGit} />
        )}
        {(task.links || []).length > 0 && (
          <section className="tb-detail-section">
            <h3>{msg("m_fbdde700237f60e3")}</h3>
            {(task.links || []).map((link, i) => (
              <p key={i}>
                {link.taskId || link.title}
                {link.type ? ' · ' + link.type : ''}
              </p>
            ))}
          </section>
        )}
        {!!related.length && (
          <section className="tb-detail-section tb-sessions">
            <h3>{msg("m_5261cc327d6a83e4")}</h3>
            {related.map((session) => (
              <button key={session.id} type="button" onClick={() => focusTerminal?.(session.id)}>
                {session.provider || session.name} · {session.status}
              </button>
            ))}
          </section>
        )}
        <section className="tb-detail-section">
          <h3>{msg("m_76937f43e425de26")}{(task.comments || []).length})</h3>
          <div className="tb-comment-box">
            <textarea
              rows={2}
              value={comment}
              maxLength={4000}
              placeholder={msg("m_0c197cfaa4c0f3a1")}
              onChange={(e) => setComment(e.target.value)}
            />
            <button type="button" disabled={busy || !comment.trim()} onClick={postComment}>{msg("m_f269b8b9af62a460")}</button>
          </div>
          <ul className="tb-feed">
            {[...(task.comments || [])].reverse().map((item) => (
              <li key={item.id}>
                <Avatar name={item.author} />
                <div>
                  <small>
                    <b>{item.author || msg("m_f63564ddf32b76a5")}</b> · {new Date(item.createdAt).toLocaleString('en-US')}
                  </small>
                  <p>{item.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
        {(task.history || []).length > 0 && (
          <details className="tb-detail-section tb-history">
            <summary>{msg("m_432801262af1179b")}{task.history.length})</summary>
            <ul className="tb-feed">
              {[...task.history].reverse().map((entry, i) => (
                <li key={entry.at + i}>
                  <Avatar name={entry.actor} />
                  <div>
                    <small>
                      <b>{entry.actor || msg("m_f63564ddf32b76a5")}</b> · {new Date(entry.at).toLocaleString('en-US')}
                    </small>
                    <p>
                      {(historyLabels[entry.field] || entry.field) +
                        (entry.field === 'comment'
                          ? ': ' + (entry.to || '')
                          : entry.field === 'created'
                            ? ''
                            : ': ' +
                              (entry.field === 'status' ? columnLabel[entry.from] || entry.from : entry.from ?? '—') +
                              ' → ' +
                              (entry.field === 'status' ? columnLabel[entry.to] || entry.to : entry.to ?? '—'))}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </aside>
  );
}

function TaskCard({ task, onOpen, jiraConnections, onDragStart, onDragEnd, gitLink, jiraActions, jiraPending, assignment }) {
  const source = task.source === 'jira' ? 'jira' : 'local';
  const pendingCard = pendingOutboxForTask(task, jiraConnections || []);
  const labels = Array.isArray(task.labels) ? task.labels.slice(0, 2) : [];
  const comments = (task.comments || []).length;
  const isJira = source === 'jira';
  const key = cardKey(task) || task.id.slice(0, 8);
  const titlePrefix = key + ' · ';
  const title = isJira && task.title.startsWith(titlePrefix) ? task.title.slice(titlePrefix.length) : task.title;
  return (
    <article
      className="tb-card"
      data-source={source}
      data-type={task.issueType || 'task'}
      data-closed={closedStatuses.includes(task.status) || undefined}
      role="button"
      tabIndex={0}
      draggable={!jiraPending}
      aria-busy={jiraPending || undefined}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', task.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart?.(task);
      }}
      onDragEnd={onDragEnd}
      onClick={() => onOpen(task.id)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onOpen(task.id);
        }
      }}
    >
      <div className="tb-card-top">
        {isJira ? <strong className="tb-card-title">{title}</strong> :
          <span className="tb-key">{key}</span>}
        {jiraActions && <details className="tb-card-actions" onClick={event => event.stopPropagation()} onDragStart={event => event.preventDefault()}
          onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}>
          <summary aria-label={msg("m_00891f6d5ab11b89")}>•••</summary>
          <div>
            {jiraActions.map(([label, action]) => <button key={label} type="button" onClick={event => {
              event.currentTarget.closest('details').open = false;
              action();
            }}>{label}</button>)}
          </div>
        </details>}
        {task.status === 'done' && <CircleCheck size={14} className="tb-done-mark" />}
      </div>
      {!isJira && <strong className="tb-card-title">{title}</strong>}
      {(!isJira || labels.length > 0 || comments > 0 || pendingCard > 0 ||
        (gitLink && (gitLink.commits.length > 0 || gitLink.branches.length > 0))) &&
      <div className="tb-chips">
        {!isJira && <PriorityPill priority={task.priority} />}
        {labels.map((label) => (
          <span key={label} className="tb-chip">
            {label}
          </span>
        ))}
        {!!comments && (
          <span className="tb-chip">
            <MessageSquare size={11} />
            {comments}
          </span>
        )}
        {!!pendingCard && <span className="tb-chip warn">{'⇅ ' + pendingCard}</span>}
        {gitLink && (gitLink.commits.length > 0 || gitLink.branches.length > 0) && (
          <span className="tb-chip git" data-merged={gitLink.merged || undefined} title={gitLink.merged ? msg("m_148004fd8497e94a") : msg("m_9d882347fa80a058")}>
            {gitLink.merged ? <GitMerge size={11} /> : <GitBranch size={11} />}
            {gitLink.commits.length || gitLink.branches.length}
          </span>
        )}
      </div>}
      <div className="tb-card-foot">
        {isJira ? <span className="tb-key">{key}</span> :
          task.storyPoints != null ? <span className="tb-sp">{task.storyPoints}{msg("m_b5e6b6bd2d493580")}</span> : <span />}
        {isJira && <PriorityPill priority={task.priority} />}
        {assignment ? <JiraCardAssignee {...assignment} issueKey={cardKey(task)} value={task.remoteAssigneeId}>
          <Avatar name={task.assignee} />
        </JiraCardAssignee> : <Avatar name={task.assignee} />}
      </div>
    </article>
  );
}

function QuickAdd({ onAdd }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  if (!open)
    return (
      <button type="button" className="tb-quick-add" aria-label={msg("m_2d1bb62bac2cb619")} onClick={() => setOpen(true)}>
        <Plus size={14} />
      </button>
    );
  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (await onAdd(title)) setTitle('');
  };
  return (
    <form className="tb-quick-form" onSubmit={submit}>
      <textarea
        autoFocus
        rows={2}
        maxLength={300}
        placeholder={msg("m_32e3eb31ad71abb1")}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) submit(e);
          if (e.key === 'Escape') setOpen(false);
        }}
        onBlur={() => !title.trim() && setOpen(false)}
      />
    </form>
  );
}

function BacklogRow({ task, onOpen, sprints, onSprint, onDragStart }) {
  const source = task.source === 'jira' ? 'jira' : 'local';
  return (
    <li
      className="tb-row"
      data-type={task.issueType || 'task'}
      draggable={source !== 'jira'}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', task.id);
        onDragStart?.(task);
      }}
    >
      <button type="button" className="tb-row-main" onClick={() => onOpen(task.id)}>
        <span className="tb-type-dot" />
        <span className="tb-key">{task.key || task.id.slice(0, 8)}</span>
        <span className="tb-row-title">{task.title}</span>
      </button>
      <span className="tb-status" data-status={task.status}>
        {columnLabel[task.status] || task.status}
      </span>
      <PriorityPill priority={task.priority} />
      <span className="tb-sp">{task.storyPoints ?? '–'}</span>
      <select
        aria-label={task.title + msg("m_e48b35303e870009")}
        disabled={source === 'jira'}
        value={task.sprintId || ''}
        onChange={(e) => onSprint(task, e.target.value || null)}
      >
        <option value="">{msg("m_bf986e9a4f860eb0")}</option>
        {sprints
          .filter((sprint) => sprint.status !== 'completed' || sprint.id === task.sprintId)
          .map((sprint) => (
            <option key={sprint.id} value={sprint.id}>
              {sprint.name}
            </option>
          ))}
      </select>
      <Avatar name={task.assignee} />
    </li>
  );
}

function BacklogView({ tasks, sprints, call, refresh, projectId, onOpen, canEdit }) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', goal: '', startAt: '', endAt: '' });
  const [creating, setCreating] = useState(false);
  const [moveTo, setMoveTo] = useState('');
  const [dropTarget, setDropTarget] = useState(null);
  const run = async (action, args) => {
    if (busy) return false;
    setBusy(true);
    try {
      const ok = await call(action, args);
      if (ok) await refresh();
      return ok;
    } finally {
      setBusy(false);
    }
  };
  const assign = (task, sprintId) => run('task:update', { id: task.id, changes: { sprintId } });
  const open = sprints.filter((sprint) => sprint.status !== 'completed');
  const done = sprints.filter((sprint) => sprint.status === 'completed');
  const planned = sprints.filter((sprint) => sprint.status === 'planned');
  const backlog = tasks.filter((task) => !task.sprintId && !closedStatuses.includes(task.status));
  const dropProps = (sprintId) => ({
    'data-drop': dropTarget === (sprintId || 'backlog') || undefined,
    onDragOver: (e) => {
      if (!canEdit) return;
      e.preventDefault();
      setDropTarget(sprintId || 'backlog');
    },
    onDragLeave: () => setDropTarget(null),
    onDrop: (e) => {
      e.preventDefault();
      setDropTarget(null);
      const task = tasks.find((item) => item.id === e.dataTransfer.getData('text/plain'));
      if (task && (task.sprintId || null) !== (sprintId || null)) assign(task, sprintId || null);
    },
  });
  const points = (list) => list.reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
  const create = async (event) => {
    event.preventDefault();
    if (!form.name.trim()) return;
    const ok = await run('sprint:create', {
      projectId,
      name: form.name,
      goal: form.goal.trim() || null,
      startAt: form.startAt || null,
      endAt: form.endAt || null,
    });
    if (ok) {
      setForm({ name: '', goal: '', startAt: '', endAt: '' });
      setCreating(false);
    }
  };
  const rows = (list) =>
    list.map((task) => (
      <BacklogRow key={task.id} task={task} onOpen={onOpen} sprints={sprints} onSprint={assign} />
    ));
  return (
    <div className="tb-backlog">
      {open.map((sprint) => {
        const list = tasks.filter((task) => task.sprintId === sprint.id);
        return (
          <section key={sprint.id} className="tb-sprint" data-status={sprint.status} {...dropProps(sprint.id)}>
            <header>
              <div>
                <strong>{sprint.name}</strong>
                <span className="tb-badge" data-status={sprint.status}>
                  {sprintStatusLabels[sprint.status]}
                </span>
                <small>
                  {(sprint.startAt ? sprint.startAt.slice(0, 10) : '') +
                    (sprint.endAt ? ' → ' + sprint.endAt.slice(0, 10) : '') +
                    ' · ' + list.length + msg("m_411e4dc280e0d92c") + points(list) + msg("m_b5e6b6bd2d493580")}
                </small>
              </div>
              {canEdit && sprint.status === 'planned' && (
                <>
                  <button type="button" className="tb-primary" disabled={busy} onClick={() => run('sprint:start', { id: sprint.id })}>
                    <Play size={13} />{msg("m_1ad94a727ac5b99f")}</button>
                  <button type="button" className="tb-icon" aria-label={sprint.name + msg("m_d16600bc8ae36aef")} disabled={busy} onClick={() => run('sprint:delete', { id: sprint.id })}>
                    <Trash2 size={14} />
                  </button>
                </>
              )}
              {canEdit && sprint.status === 'active' && (
                <>
                  <label className="tb-inline">{msg("m_33dca2eb6821e1fa")}<select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                      <option value="">{msg("m_8e3ac4fd5972eaba")}</option>
                      {planned.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="tb-primary"
                    disabled={busy}
                    onClick={async () => {
                      if (await run('sprint:complete', { id: sprint.id, moveTo: moveTo || null })) setMoveTo('');
                    }}
                  >
                    <CircleCheck size={13} />{msg("m_07b3cc557077aca8")}</button>
                </>
              )}
            </header>
            {sprint.goal && <p className="tb-sprint-goal">{sprint.goal}</p>}
            <ul>{list.length ? rows(list) : <li className="tb-empty-row">{msg("m_068d96e6c10c139f")}</li>}</ul>
          </section>
        );
      })}
      <section className="tb-sprint" data-status="backlog" {...dropProps(null)}>
        <header>
          <div>
            <strong>{msg("m_bf986e9a4f860eb0")}</strong>
            <small>{backlog.length + msg("m_411e4dc280e0d92c") + points(backlog) + msg("m_b5e6b6bd2d493580")}</small>
          </div>
          {canEdit && (
            <button type="button" onClick={() => setCreating((value) => !value)}>
              <Plus size={13} />{msg("m_0ac188973b236d5a")}</button>
          )}
        </header>
        {creating && (
          <form className="tb-sprint-form" onSubmit={create}>
            <input
              required
              autoFocus
              maxLength={120}
              placeholder={msg("m_425f3ba6de3e512c")}
              value={form.name}
              onChange={(e) => setForm((old) => ({ ...old, name: e.target.value }))}
            />
            <input
              maxLength={2000}
              placeholder={msg("m_078d5e5f3d4cd546")}
              value={form.goal}
              onChange={(e) => setForm((old) => ({ ...old, goal: e.target.value }))}
            />
            <input type="date" aria-label={msg("m_296ccc7ac21e386c")} value={form.startAt} onChange={(e) => setForm((old) => ({ ...old, startAt: e.target.value }))} />
            <input type="date" aria-label={msg("m_b649bea15b42d315")} value={form.endAt} onChange={(e) => setForm((old) => ({ ...old, endAt: e.target.value }))} />
            <button type="submit" className="tb-primary" disabled={busy || !form.name.trim()}>{msg("m_89c75b03b93fa3a2")}</button>
          </form>
        )}
        <ul>{backlog.length ? rows(backlog) : <li className="tb-empty-row">{msg("m_89e4385a9b540543")}</li>}</ul>
      </section>
      {!!done.length && (
        <details className="tb-completed">
          <summary>{msg("m_363599a88f9e7861")}{done.length})</summary>
          <ul>
            {done.map((sprint) => (
              <li key={sprint.id}>
                <strong>{sprint.name}</strong>
                <small>
                  {tasks.filter((task) => task.sprintId === sprint.id).length + msg("m_411e4dc280e0d92c") + (sprint.completedAt || '').slice(0, 10)}
                </small>
                {canEdit && (
                  <button type="button" className="tb-icon" aria-label={sprint.name + msg("m_d16600bc8ae36aef")} disabled={busy} onClick={() => run('sprint:delete', { id: sprint.id })}>
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ListView({ tasks, onOpen }) {
  return (
    <div className="tb-list">
      <table>
        <thead>
          <tr>
            <th>{msg("m_748f30692445873f")}</th>
            <th>{msg("m_a3b8c0cb41b2b0fe")}</th>
            <th>{msg("m_a4245a3c4f566cab")}</th>
            <th>{msg("m_8bd057388e28cfe9")}</th>
            <th>{msg("m_10cc43323876c835")}</th>
            <th>{msg("m_0ea3a1b733f15122")}</th>
            <th>{msg("m_fd04788626e5f87b")}</th>
            <th>{msg("m_f5aeb0b6798a7470")}</th>
            <th>{msg("m_49ef9aa594d6bcb4")}</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => (
            <tr key={task.id} data-type={task.issueType || 'task'} onClick={() => onOpen(task.id)}>
              <td className="tb-key">{task.key || task.id.slice(0, 8)}</td>
              <td className="tb-list-title">{task.title}</td>
              <td>{task.issueType || msg("m_0ebb429fa86d481c")}</td>
              <td>
                <span className="tb-status" data-status={task.status}>
                  {columnLabel[task.status] || task.status}
                </span>
              </td>
              <td>
                <PriorityPill priority={task.priority} />
              </td>
              <td>
                <span className="tb-person">
                  <Avatar name={task.assignee} />
                  {task.assignee || '—'}
                </span>
              </td>
              <td>{task.sprintName || msg("m_bf986e9a4f860eb0")}</td>
              <td>{task.storyPoints ?? '–'}</td>
              <td>{task.updatedAt ? new Date(task.updatedAt).toLocaleDateString('en-US') : ''}</td>
            </tr>
          ))}
          {!tasks.length && (
            <tr>
              <td colSpan={9} className="tb-empty-row">{msg("m_e5ec4dfd9ec9c283")}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const doneChecks = [
  ['agentFinished', 'Agent work finished'],
  ['testsPassed', 'Tests passed'],
  ['humanReviewed', 'Human reviewed'],
  ['merged', 'Merged into the main branch'],
];

function DoneChecklist({ task, call, refresh, disabled }) {
  const toggle = async (key, value) => {
    if (await call('task:update', { id: task.id, changes: { [key]: value } })) await refresh();
  };
  return (
    <section className="tb-detail-section tb-checks">
      <h3>{msg("m_d0266385b728c440")}</h3>
      {doneChecks.map(([key, label]) => (
        <label key={key}>
          <input type="checkbox" disabled={disabled} checked={task[key] === true} onChange={(e) => toggle(key, e.target.checked)} />
          {label}
          {key === 'merged' && <small>{msg("m_3a0c99e08d4bf6b8")}</small>}
        </label>
      ))}
    </section>
  );
}

function relativeTime(value) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (!Number.isFinite(minutes)) return '';
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 1440) return format.format(-Math.round(minutes / 60), 'hour');
  if (minutes < 10080) return format.format(-Math.round(minutes / 1440), 'day');
  return new Date(value).toLocaleDateString('en-US');
}

// Mirrors task-git.cjs branchSlug so the suggested name is what the backend would pick.
function suggestedBranch(task) {
  const slug = String(task.localTitle || task.title || '')
    .replace(/^[A-Z][A-Z0-9_]*-\d+ · /, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return String(cardKey(task) || '').toLowerCase() + (slug ? '-' + slug : '');
}

function DevelopmentPanel({ task, link, query, onChanged, onOpenGit }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      if (await query('task:start-branch', { id: task.id, name: name.trim() })) {
        setName('');
        await onChanged?.();
      }
    } finally {
      setBusy(false);
    }
  };
  const commits = link?.commits || [];
  const branches = link?.branches || [];
  return (
    <section className="tb-detail-section tb-dev">
      <h3>{msg("m_9e18d66fc9be7c44")}{link?.merged && (
          <span className="tb-chip git" data-merged>
            <GitMerge size={11} />{msg("m_62663f12db15a837")}</span>
        )}
        {onOpenGit && (
          <button type="button" className="tb-link" onClick={onOpenGit}>{msg("m_bb609a120c29e264")}</button>
        )}
      </h3>
      {branches.map((branch) => (
        <p key={branch.name} className="tb-dev-branch">
          <GitBranch size={12} />
          <span>{branch.name}</span>
          {branch.current && <b>{msg("m_9c2507354e0693ed")}</b>}
        </p>
      ))}
      {!branches.length && (
        <div className="tb-dev-start">
          <input aria-label={msg("m_5cb14aadf610e827")} value={name} placeholder={suggestedBranch(task)} onChange={(e) => setName(e.target.value)} />
          <button type="button" disabled={busy || !cardKey(task)} onClick={start}>
            <GitBranch size={13} />{msg("m_782395d1e2a26445")}</button>
        </div>
      )}
      <ul className="tb-dev-commits">
        {commits.map((commit) => (
          <li key={commit.hash} data-merged={commit.merged || undefined}>
            <code>{commit.shortHash}</code>
            <span title={commit.subject}>{commit.subject}</span>
            <small>{commit.author + ' · ' + relativeTime(commit.date)}</small>
          </li>
        ))}
      </ul>
      {!commits.length && (
        <p className="tb-dev-hint">
          {msg("m_b73c4a89f4c76620") + (cardKey(task) || msg("m_c6a79523a8607dcf")) + msg("m_364b3d64dad5e45d")}
        </p>
      )}
    </section>
  );
}

const dayMs = 86400000;
const startOfDay = (value) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};
const dayKey = (value) => {
  const date = new Date(value);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
};

function TimelineView({ tasks, sprints, onOpen }) {
  const sprintById = Object.fromEntries(sprints.map((sprint) => [sprint.id, sprint]));
  const bars = tasks
    .map((task) => {
      const sprint = sprintById[task.sprintId];
      const end = task.dueAt || sprint?.endAt;
      if (!end) return null;
      const begin = sprint?.startAt || task.createdAt || end;
      return { task, begin: startOfDay(begin < end ? begin : end), end: startOfDay(end) };
    })
    .filter(Boolean)
    .sort((a, b) => a.begin - b.begin);
  const undated = tasks.length - bars.length;
  const today = startOfDay(Date.now());
  const dated = sprints.filter((sprint) => sprint.startAt && sprint.endAt);
  const first = new Date(Math.min(today - 7 * dayMs, ...bars.map((bar) => +bar.begin), ...dated.map((sprint) => +startOfDay(sprint.startAt))));
  const lastRaw = Math.max(+today + 14 * dayMs, ...bars.map((bar) => +bar.end), ...dated.map((sprint) => +startOfDay(sprint.endAt)));
  const days = Math.min(180, Math.round((lastRaw - first) / dayMs) + 1);
  const width = 26;
  const x = (date) => Math.round((startOfDay(date) - first) / dayMs) * width;
  return (
    <div className="tb-timeline">
      <div className="tb-timeline-scroll">
        <div className="tb-timeline-grid" style={{ width: `calc(${days * width}px + var(--label))` }}>
          <div className="tb-timeline-head">
            <span className="tb-timeline-label">{msg("m_87cbe59e5f4166a8")}</span>
            <div className="tb-timeline-days" style={{ width: days * width }}>
              {Array.from({ length: days }, (_, i) => {
                const date = new Date(+first + i * dayMs);
                return (
                  <span key={i} style={{ left: i * width, width }} data-weekend={[0, 6].includes(date.getDay()) || undefined} data-month={date.getDate() === 1 || undefined}>
                    {date.getDate() === 1 ? date.toLocaleDateString('en-US', { month: 'short' }) + ' ' : ''}
                    {date.getDate()}
                  </span>
                );
              })}
            </div>
          </div>
          {dated.map((sprint) => (
            <div key={sprint.id} className="tb-timeline-row sprint">
              <span className="tb-timeline-label">{sprint.name}</span>
              <div className="tb-timeline-track" style={{ width: days * width }}>
                <i className="tb-sprint-band" data-status={sprint.status} style={{ left: x(sprint.startAt), width: x(sprint.endAt) - x(sprint.startAt) + width }} />
              </div>
            </div>
          ))}
          {bars.map(({ task, begin, end }) => (
            <div key={task.id} className="tb-timeline-row">
              <button type="button" className="tb-timeline-label" onClick={() => onOpen(task.id)}>
                <span className="tb-key">{task.key}</span>
                {task.title}
              </button>
              <div className="tb-timeline-track" style={{ width: days * width }}>
                <button
                  type="button"
                  className="tb-timeline-bar"
                  data-status={task.status}
                  data-late={(end < today && !closedStatuses.includes(task.status)) || undefined}
                  title={task.title + ' · ' + begin.toLocaleDateString('en-US') + ' → ' + end.toLocaleDateString('en-US')}
                  style={{ left: x(begin), width: x(end) - x(begin) + width }}
                  onClick={() => onOpen(task.id)}
                >
                  {columnLabel[task.status]}
                </button>
              </div>
            </div>
          ))}
          <i className="tb-today" style={{ left: `calc(var(--label) + ${x(today) + width / 2}px)` }} title={msg("m_1279dae674df71c1")} />
        </div>
      </div>
      {!bars.length && <p className="tb-empty-row">{msg("m_5116923898bbdaa5")}</p>}
      {undated > 0 && <p className="tb-note">{undated + msg("m_797a78af0aa34cac")}</p>}
    </div>
  );
}

function CalendarView({ tasks, onOpen }) {
  const [offset, setOffset] = useState(0);
  const now = new Date();
  const month = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const lead = (month.getDay() + 6) % 7;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((lead + daysInMonth) / 7) * 7;
  const today = dayKey(now);
  const byDay = {};
  for (const task of tasks) if (task.dueAt) (byDay[dayKey(task.dueAt)] ||= []).push(task);
  const undated = tasks.filter((task) => !task.dueAt).length;
  return (
    <div className="tb-calendar">
      <header>
        <button type="button" className="tb-icon" aria-label={msg("m_140b6a85ed4fa136")} onClick={() => setOffset((value) => value - 1)}>
          <ChevronLeft size={15} />
        </button>
        <strong>{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</strong>
        <button type="button" className="tb-icon" aria-label={msg("m_bc1d7478bad26e73")} onClick={() => setOffset((value) => value + 1)}>
          <ChevronRight size={15} />
        </button>
        {offset !== 0 && (
          <button type="button" onClick={() => setOffset(0)}>{msg("m_1279dae674df71c1")}</button>
        )}
        {undated > 0 && <small>{undated + msg("m_981204eed15fcb52")}</small>}
      </header>
      <div className="tb-calendar-grid">
        {['Pzt', 'Sal', 'Wed', 'Per', 'Cum', 'Cmt', 'Paz'].map((day) => (
          <span key={day} className="tb-calendar-weekday">
            {day}
          </span>
        ))}
        {Array.from({ length: cells }, (_, i) => {
          const date = new Date(month.getFullYear(), month.getMonth(), i - lead + 1);
          const key = dayKey(date);
          const items = byDay[key] || [];
          return (
            <div key={key} className="tb-calendar-cell" data-out={date.getMonth() !== month.getMonth() || undefined} data-today={key === today || undefined}>
              <span className="tb-calendar-date">{date.getDate()}</span>
              {items.slice(0, 4).map((task) => (
                <button
                  key={task.id}
                  type="button"
                  className="tb-calendar-item"
                  data-status={task.status}
                  data-late={(key < today && !closedStatuses.includes(task.status)) || undefined}
                  title={task.title}
                  onClick={() => onOpen(task.id)}
                >
                  <i />
                  {task.key + ' ' + task.title}
                </button>
              ))}
              {items.length > 4 && <small>{'+' + (items.length - 4) + msg("m_a5b5028854d28cfb")}</small>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BarList({ title, rows, unit }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <section className="tb-report-card">
      <h3>{title}</h3>
      {rows.map((row) => (
        <div key={row.label} className="tb-bar-row" title={row.label + ': ' + row.value + ' ' + unit}>
          <span>{row.label}</span>
          <div className="tb-bar-track">
            <i style={{ width: (row.value / max) * 100 + '%' }} />
          </div>
          <b>{row.value}</b>
        </div>
      ))}
      {!rows.length && <p className="tb-empty-row">{msg("m_ae5552c282ff5b2d")}</p>}
    </section>
  );
}

// Remaining story points per day from each card's history: a card stops counting the day it reached Done.
export function burndown(sprint, tasks) {
  if (!sprint?.startAt) return null;
  const list = tasks.filter((task) => task.sprintId === sprint.id);
  const total = list.reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
  const start = startOfDay(sprint.startAt);
  const end = startOfDay(sprint.endAt || Date.now());
  const days = Math.max(1, Math.round((end - start) / dayMs));
  const today = startOfDay(Date.now());
  const doneAt = (task) => {
    if (task.status !== 'done') return null;
    const entry = [...(task.history || [])].reverse().find((item) => item.field === 'status' && item.to === 'done');
    return entry ? startOfDay(entry.at) : startOfDay(task.updatedAt || Date.now());
  };
  const points = [];
  for (let i = 0; i <= days; i++) {
    const day = new Date(+start + i * dayMs);
    const ideal = total - (total * i) / days;
    const remaining = day > today ? null : total - list.reduce((sum, task) => { const at = doneAt(task); return at && at <= day ? sum + (Number(task.storyPoints) || 0) : sum; }, 0);
    points.push({ day, ideal, remaining });
  }
  return { total, points };
}

export function BurndownChart({ sprint, tasks }) {
  const [hover, setHover] = useState(null);
  const data = burndown(sprint, tasks);
  if (!data) return <p className="tb-empty-row">{msg("m_10b6da5f14fb39a2")}</p>;
  if (!data.total) return <p className="tb-empty-row">{msg("m_d9bc9cd74234210e")}</p>;
  const w = 560, h = 200, pad = { l: 34, r: 12, t: 12, b: 24 };
  const sx = (i) => pad.l + (i / (data.points.length - 1 || 1)) * (w - pad.l - pad.r);
  const sy = (v) => pad.t + (1 - v / data.total) * (h - pad.t - pad.b);
  const actual = data.points.filter((p) => p.remaining !== null);
  const line = (key, list) => list.map((p) => (data.points.indexOf(p) === 0 || p === list[0] ? 'M' : 'L') + sx(data.points.indexOf(p)) + ' ' + sy(p[key])).join(' ');
  const ticks = [0, Math.round(data.total / 2), data.total];
  return (
    <div className="tb-burndown">
      <div className="tb-legend">
        <span><i className="actual" />{msg("m_c5077a31338dc875")}</span>
        <span><i className="ideal" />{msg("m_6b0eab23e48be9cc")}</span>
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={msg("m_25a204e6b9f398b1") + data.total + msg("m_b5e6b6bd2d493580")}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const rel = ((e.clientX - box.left) / box.width) * w;
          const i = Math.round(((rel - pad.l) / (w - pad.l - pad.r)) * (data.points.length - 1));
          setHover(Math.max(0, Math.min(data.points.length - 1, i)));
        }}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={w - pad.r} y1={sy(tick)} y2={sy(tick)} className="grid" />
            <text x={pad.l - 6} y={sy(tick) + 3} textAnchor="end">{tick}</text>
          </g>
        ))}
        <text x={pad.l} y={h - 6}>{data.points[0].day.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}</text>
        <text x={w - pad.r} y={h - 6} textAnchor="end">{data.points.at(-1).day.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}</text>
        <path d={line('ideal', data.points)} className="ideal" />
        {actual.length > 0 && <path d={line('remaining', actual)} className="actual" />}
        {hover !== null && (
          <g>
            <line x1={sx(hover)} x2={sx(hover)} y1={pad.t} y2={h - pad.b} className="cross" />
            {data.points[hover].remaining !== null && <circle cx={sx(hover)} cy={sy(data.points[hover].remaining)} r="4" />}
          </g>
        )}
      </svg>
      {hover !== null && (
        <p className="tb-tooltip" role="status">
          {data.points[hover].day.toLocaleDateString('en-US', { day: 'numeric', month: 'long' }) +
            msg("m_e54c47d04ca4a047") + (data.points[hover].remaining ?? '—') + msg("m_d8a799f176f06bf4") + Math.round(data.points[hover].ideal) + msg("m_b5e6b6bd2d493580")}
        </p>
      )}
    </div>
  );
}

function ReportsView({ tasks, sprints, activeSprint }) {
  const now = Date.now();
  const open = tasks.filter((task) => !closedStatuses.includes(task.status));
  const doneRecently = tasks.filter((task) => task.status === 'done' && now - new Date(task.updatedAt || 0) < 14 * dayMs);
  const late = open.filter((task) => task.dueAt && startOfDay(task.dueAt) < startOfDay(now));
  const sprintTasks = activeSprint ? tasks.filter((task) => task.sprintId === activeSprint.id) : [];
  const sp = (list) => list.reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
  const sprintDone = sp(sprintTasks.filter((task) => task.status === 'done'));
  const sprintTotal = sp(sprintTasks);
  const byAssignee = {};
  for (const task of open) {
    const name = task.assignee || 'Unassigned';
    byAssignee[name] = (byAssignee[name] || 0) + 1;
  }
  return (
    <div className="tb-reports">
      <div className="tb-stats">
        {[
          ['Open work', open.length],
          ['In progress', tasks.filter((task) => task.status === 'in_progress').length],
          ['Finished in the last 14 days', doneRecently.length],
          ['Late', late.length],
          [activeSprint ? activeSprint.name + ' progress' : 'Active sprint', activeSprint ? (sprintTotal ? Math.round((sprintDone / sprintTotal) * 100) + '%' : sprintTasks.filter((t) => t.status === 'done').length + '/' + sprintTasks.length) : '—'],
        ].map(([label, value]) => (
          <div key={label} className="tb-stat" data-alert={(label === 'Late' && value > 0) || undefined}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <section className="tb-report-card wide">
        <h3>{activeSprint ? msg("m_f0958810d1de189a") + activeSprint.name : msg("m_595ee642d8ec4d18")}</h3>
        {activeSprint ? <BurndownChart sprint={activeSprint} tasks={tasks} /> : <p className="tb-empty-row">{msg("m_3bee5f1429858372")}</p>}
      </section>
      <BarList title={msg("m_964b149bbadb016a")} unit="tasks" rows={columns.map(([status, label]) => ({ label, value: tasks.filter((task) => task.status === status).length })).filter((row) => row.value)} />
      <BarList title={msg("m_54009f1ab9ede7d0")} unit="tasks" rows={Object.entries(byAssignee).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))} />
      <BarList title={msg("m_6ed087074d2262b6")} unit="tasks" rows={issueTypes.map(([type, label]) => ({ label, value: open.filter((task) => (task.issueType || 'task') === type).length })).filter((row) => row.value)} />
      <BarList title={msg("m_ba60209c18b7790d")} unit="SP" rows={sprints.map((sprint) => ({ label: sprint.name, value: sp(tasks.filter((task) => task.sprintId === sprint.id)) }))} />
    </div>
  );
}

const emptyForm = {
  title: '',
  description: '',
  issueType: 'task',
  assignee: '',
  dueAt: '',
  status: 'todo',
  sprintId: '',
  priority: 'medium',
  storyPoints: '',
};

export function TaskBoardPanel({
  state,
  selected,
  call,
  refresh,
  task,
  setTask,
  focusTerminal,
  className = '',
  query: ipc,
  openTaskId,
  onOpenGit,
  onOpenIntegrations,
}) {
  const [collapsedColumns, setCollapsedColumns] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('arkelab.board.collapsedColumns') || '[]');
      return new Set(Array.isArray(saved) ? saved.filter(key => typeof key === 'string') : []);
    } catch { return new Set(); }
  });
  useEffect(() => {
    try { localStorage.setItem('arkelab.board.collapsedColumns', JSON.stringify([...collapsedColumns])); } catch {}
  }, [collapsedColumns]);
  const collapseKey = key => JSON.stringify([state.profile?.id || '', selected, key]);
  const isCollapsed = key => collapsedColumns.has(collapseKey(key));
  const toggleColumn = key => setCollapsedColumns(current => {
    const next = new Set(current);
    const id = collapseKey(key);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const [view, setView] = useState('board');
  const [gitLinks, setGitLinks] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [composer, setComposer] = useState(false);
  const [detailId, setDetailId] = useState('');
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [sprintFilter, setSprintFilter] = useState('');
  const [dragging, setDragging] = useState(null);
  const [dropStatus, setDropStatus] = useState('');
  const [jiraMove, setJiraMove] = useState(null);
  const [jiraPendingMove, setJiraPendingMove] = useState(null);
  const [jiraRemoving, setJiraRemoving] = useState(() => new Set());
  const [jiraNote, setJiraNote] = useState('');
  const [moving, setMoving] = useState(false);
  const jiraCall = ipc || call;
  useEffect(() => {
    function closeCardMenus(event) {
      for (const menu of document.querySelectorAll('.tb-card-actions[open]')) {
        if (event.type === 'keydown' ? event.key === 'Escape' : !menu.contains(event.target))
          menu.open = false;
      }
    }
    document.addEventListener('pointerdown', closeCardMenus);
    document.addEventListener('keydown', closeCardMenus);
    return () => {
      document.removeEventListener('pointerdown', closeCardMenus);
      document.removeEventListener('keydown', closeCardMenus);
    };
  }, []);
  const liveCallbacks = useRef({ call: jiraCall, refresh });
  liveCallbacks.current = { call: jiraCall, refresh };
  const [form, setForm] = useState(emptyForm);
  const project = useMemo(
    () => (state.projects || []).find((item) => item.id === selected),
    [state.projects, selected],
  );
  const boardSource = boardSourceFor(project);
  const sprints = useMemo(
    () => (state.sprints || []).filter((sprint) => sprint.projectId === selected),
    [state.sprints, selected],
  );
  const activeSprint = sprints.find((sprint) => sprint.status === 'active');
  const projectTasks = useMemo(
    () =>
      jiraBoardTasks((state.integrations || []).filter(connection => connection.type === 'jira' && connection.projectId === selected),
        (state.tasks || []).filter(item => item.projectId === selected && matchesBoardSource(item, boardSource))),
    [state.tasks, state.integrations, selected, boardSource],
  );
  const assignees = useMemo(
    () =>
      [...new Set([...(state.identity?.members || []), ...projectTasks.map((item) => item.assignee).filter(Boolean)])].sort(
        (a, b) => a.localeCompare(b, 'en'),
      ),
    [state.identity?.members, projectTasks],
  );
  // Default board scope follows Jira: the running sprint when there is one, otherwise everything.
  // "all" is an explicit choice, so picking every sprint is not undone by the default.
  const sprintScope = sprintFilter === 'all' ? '' : sprintFilter || (view === 'board' && activeSprint ? 'active' : '');
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('tr');
    return projectTasks.filter(
      (item) =>
        (!typeFilter || (item.issueType || 'task') === typeFilter) &&
        (!assigneeFilter ||
          (assigneeFilter === '-' ? !item.assignee : item.assignee === assigneeFilter)) &&
        (!needle ||
          (item.title + ' ' + (item.key || '') + ' ' + (item.labels || []).join(' '))
            .toLocaleLowerCase('tr')
            .includes(needle)),
    );
  }, [projectTasks, typeFilter, assigneeFilter, query]);
  const boardTasks = filtered.filter(
    (item) =>
      !sprintScope ||
      (sprintScope === 'backlog'
        ? !item.sprintId
        : sprintScope === 'active'
          ? !!activeSprint && item.sprintId === activeSprint.id
          : item.sprintId === sprintScope),
  );
  const detail = (state.tasks || []).find((item) => item.id === detailId);
  const ask = ipc || call;
  // Git links refresh on open, on focus and every minute; automation edits come back as a board refresh.
  const loadGitLinks = useCallback(async () => {
    if (!selected) return;
    const result = await ask('task:git-links', { projectId: selected });
    if (!result) return;
    setGitLinks(result);
    if (result.changed) await refresh();
  }, [selected]);
  useEffect(() => {
    setGitLinks(null);
    loadGitLinks();
    const timer = setInterval(loadGitLinks, 60000);
    window.addEventListener('focus', loadGitLinks);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', loadGitLinks);
    };
  }, [loadGitLinks]);
  useEffect(() => {
    if (openTaskId) setDetailId(String(openTaskId).split(':')[0]);
  }, [openTaskId]);
  const linkFor = (item) => (cardKey(item) ? gitLinks?.byKey?.[cardKey(item).toUpperCase()] : undefined);
  const jiraConnections = useMemo(
    () =>
      (state.integrations || []).filter(
        (connection) =>
          connection.type === 'jira' && connection.projectId === selected,
      ),
    [state.integrations, selected],
  );
  useEffect(() => { setJiraNote(''); setJiraMove(null); }, [selected]);
  const activeJiraIds = jiraConnections.filter(connection => connection.ui).map(connection => connection.id).join(',');
  useEffect(() => {
    if (!activeJiraIds || boardSource === 'local') return;
    let cancelled = false;
    let running = false;
    async function poll() {
      if (cancelled || running || document.visibilityState === "hidden") return;
      running = true;
      try {
        const callbacks = liveCallbacks.current;
        const results = await Promise.all(activeJiraIds.split(',').map(id => callbacks.call('jira:board-refresh', { id }, true)));
        if (!cancelled && results.some(result => result?.changed)) await callbacks.refresh();
      } catch {
        // A transient IPC failure must not stop the next Jira refresh.
      } finally {
        running = false;
      }
    }
    poll();
    const timer = setInterval(poll, 2000);
    window.addEventListener('focus', poll);
    document.addEventListener('visibilitychange', poll);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', poll);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [activeJiraIds, boardSource]);
  const pendingCount = jiraConnections.reduce(
    (total, connection) =>
      total +
      (connection.outbox || []).filter((item) => pendingOutbox.has(item.status))
        .length,
    0,
  );
  const syncJira = async () => {
    if (syncing || !jiraConnections.length) return;
    setSyncing(true);
    try {
      for (const connection of jiraConnections) {
        if (!connection.ui) continue;
        await call('integration:sync', { id: connection.id });
      }
      await refresh();
    } finally {
      setSyncing(false);
    }
  };
  const canAddLocal = boardSource !== 'jira' && !!selected;
  // New work lands in the sprint the board is showing, so it does not vanish from view.
  const scopeSprintId =
    sprintScope === 'active' ? activeSprint?.id : sprintScope && sprintScope !== 'backlog' ? sprintScope : undefined;
  const createIssue = async (event) => {
    event.preventDefault();
    if (!canAddLocal || !form.title.trim()) return;
    const ok = await call('task:add', {
      projectId: selected,
      title: form.title,
      description: form.description,
      issueType: form.issueType,
      assignee: form.assignee || undefined,
      dueAt: form.dueAt || undefined,
      status: form.status,
      sprintId: form.sprintId || undefined,
      priority: form.priority,
      storyPoints: form.storyPoints === '' ? undefined : Number(form.storyPoints),
    });
    if (ok) {
      setForm(emptyForm);
      setComposer(false);
      setTask('');
      await refresh();
    }
  };
  const quickAdd = async (status, title) => {
    const ok = await call('task:add', { projectId: selected, title, status, sprintId: scopeSprintId });
    if (ok) await refresh();
    return ok;
  };
  const dropOn = async (status, id) => {
    const item = projectTasks.find((entry) => entry.id === id);
    if (!item || item.status === status || item.source === 'jira') return;
    if (await call('task:move', { id, status })) await refresh();
  };
  const canDrop = (column) => {
    if (!dragging || moving) return false;
    if (column.connectionId) return dragging.source === 'jira' && !!column.ids.length &&
      (dragging.integrationId === column.connectionId || dragging.remoteId?.startsWith(column.connectionId + ':')) &&
      !column.tasks.some(item => item.id === dragging.id);
    return dragging.source !== 'jira' && !!column.status &&
      (transitions[dragging.status] || []).includes(column.status);
  };
  const prepareJiraMove = async (column, item) => {
    const id = column?.connectionId || item.integrationId || item.remoteId?.split(':')[0];
    setJiraNote('');
    setJiraMove(null);
    setMoving(true);
    if (column) setJiraPendingMove({ taskId: item.id, columnKey: column.key });
    try {
      const plan = await jiraCall('jira:transitions', { id, key: cardKey(item) });
      if (!plan) { await syncJira(); return; }
      const choices = plan.transitions.filter(t => (!column || column.ids.includes(t.toId)) && !t.requiresFields && t.toId !== plan.fromId);
      if (!choices.length) {
        setJiraNote('There is no Jira transition for this column or the transition needs extra fields filled in Jira.');
        return;
      }
      const move = { id, plan, choices, choice: choices[0].id, label: column?.label || 'Change status' };
      if (column && choices.length === 1) await applyJiraMove(move);
      else setJiraMove(move);
    } finally {
      setJiraPendingMove(null);
      setMoving(false);
    }
  };
  const applyJiraMove = async (move) => {
    const { id, plan, choice } = move;
    if (!jiraConnections.some(connection => connection.id === id && connection.ui)) return;
    setMoving(true);
    try {
      const state = await jiraCall('jira:enqueue', { id, planId: plan.id, transitionId: choice });
      const operationId = state?.integrations?.find(c => c.id === id)?.outbox?.find(o => o.planId === plan.id)?.id;
      if (!operationId) return;
      setJiraMove(null);
      const result = await jiraCall('jira:execute', { id, operationId });
      const operation = result?.integrations?.find(c => c.id === id)?.outbox?.find(o => o.id === operationId);
      if (operation?.status === 'completed') {
        await refresh();
        await jiraCall('jira:assign-mover', { id, key: plan.key, operationId });
        await refresh();
      }
      else {
        setJiraNote(operation?.message || 'Could not complete the Jira transition. Check the Jira queue.');
        await refresh();
      }
    } finally {
      setMoving(false);
    }
  };
  const liveJira = boardSource === 'local' ? [] : jiraConnections.filter(connection => connection.ui);
  const jiraColumns = jiraBoardColumns(liveJira, boardTasks);
  const localTasks = boardTasks.filter(task => task.source !== 'jira');
  const localColumns = !liveJira.length || localTasks.length > 0 ? columns.map(([status, fallback]) => ({
    key: status,
    status,
    label: project?.presentation?.columns?.[status] || fallback,
    tasks: localTasks.filter(task => task.status === status),
  })) : [];
  const pendingTask = jiraPendingMove && boardTasks.find(task => task.id === jiraPendingMove.taskId);
  const displayedColumns = [...jiraColumns, ...localColumns].map(column => {
    const cards = column.tasks.filter(task => !jiraRemoving.has(task.id) && task.id !== pendingTask?.id);
    if (pendingTask && column.key === jiraPendingMove.columnKey) cards.unshift(pendingTask);
    return { ...column, tasks: cards };
  });

  function jiraActionsFor(task, column) {
    if (!column.connectionId) return null;
    const id = column.connectionId;
    const key = cardKey(task);
    const site = liveJira.find(connection => connection.id === id)?.site;
    return [
      ['Change status / move', () => prepareJiraMove(null, task)],
      ['Work details', () => setDetailId(task.id)],
      ['Copy key', () => navigator.clipboard.writeText(key)],
      ...(site ? [['Copy link', () => navigator.clipboard.writeText(site + '/browse/' + key)]] : []),
      ['Open in Jira', () => jiraCall('jira:open', { id, key })],
      ['Delete', async () => {
        if (!window.confirm(key + ' permanently delete from Jira?')) return;
        setJiraRemoving(current => new Set(current).add(task.id));
        try {
          if (await jiraCall('jira:delete', { id, key })) await refresh();
        } finally {
          setJiraRemoving(current => {
            const next = new Set(current);
            next.delete(task.id);
            return next;
          });
        }
      }],
    ];
  }
  const tabs = [
    ['backlog', 'Backlog', Inbox],
    ['board', 'Board', Columns3],
    ['list', 'List', List],
    ['timeline', 'Timeline', ChartGantt],
    ['calendar', 'Calendar', CalendarDays],
    ['reports', 'Reports', ChartColumn],
  ];
  return (
    <div className={'task-board-panel' + (detail ? ' has-detail' : '') + (className ? ' ' + className : '')}>
      <nav className="tb-tabs" aria-label={msg("m_6211df8fe8ef5d73")}>
        {tabs.map(([id, label, Icon]) => (
          <button key={id} type="button" aria-pressed={view === id} aria-label={label} title={label} onClick={() => setView(id)}>
            <Icon size={14} />
            <span className="tb-tab-label">{label}</span>
          </button>
        ))}
        <span className="tb-tabs-spacer" />
        {gitLinks?.repository && canAddLocal && (
          <label className="tb-automation" title={msg("m_61f25d0ef2b8bfc2")}>
            <input
              type="checkbox"
              checked={gitLinks.automation}
              onChange={async (e) => {
                if (await call('task:git-automation', { projectId: selected, enabled: e.target.checked })) loadGitLinks();
              }}
            />
            <Zap size={12} />{msg("m_1983cba755169953")}</label>
        )}
        {(pendingCount > 0 || jiraConnections.some(c => c.ui && c.error)) && (
          <span className="tb-sync" role="status">
            {jiraConnections.find(c => c.ui && c.error)?.error?.message}
            {pendingCount ? msg('m_d3347e5823099b10') + pendingCount : ''}
            {jiraConnections.some(c => c.ui && c.error) && (
              <button type="button" className="tb-jira-connect" onClick={syncJira} disabled={syncing}>
                {syncing ? msg("m_9f810a5d5e65ed6a") : msg("m_5864a1a6c9387e67")}
              </button>
            )}
          </span>
        )}
        {!jiraConnections.length && onOpenIntegrations && (
          <button type="button" className="tb-jira-connect" onClick={onOpenIntegrations}>{msg("m_a900322ef11b3ba7")}</button>
        )}
        <label className="tb-source-tag">{msg("m_2f0db590c3dcd1da")}<select
            aria-label={msg("m_cc866a9373821208")}
            value={boardSource}
            disabled={!selected}
            onChange={async (e) => {
              if (await call('task:source', { projectId: selected, source: e.target.value })) await refresh();
            }}
          >
            <option value="mixed">{msg('m_296e71a396fdd4cf')}</option>
            <option value="local">{msg('m_f63564ddf32b76a5')}</option>
            <option value="jira">{msg('m_8b9b0b3f792de8a6')}</option>
          </select>
        </label>
      </nav>
      <div className="tb-toolbar">
        <label className="tb-search">
          <Search size={14} />
          <input
            type="search"
            placeholder={msg("m_348b17add6d34935")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select aria-label={msg("m_a4245a3c4f566cab")} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">{msg("m_4bcf868aff4d2465")}</option>
          {issueTypes.map(([value, title]) => (
            <option key={value} value={value}>
              {title}
            </option>
          ))}
        </select>
        <select aria-label={msg("m_0ea3a1b733f15122")} value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
          <option value="">{msg("m_38bca57c38610a22")}</option>
          <option value="-">{msg("m_5f6040e43240785e")}</option>
          {assignees.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        {view !== 'backlog' && (
          <select aria-label={msg("m_fd04788626e5f87b")} value={sprintScope || 'all'} onChange={(e) => setSprintFilter(e.target.value)}>
            <option value="all">{msg("m_ed194f1f51edd0bd")}</option>
            {activeSprint && <option value="active">{msg("m_59975c7b9dcd3262") + activeSprint.name}</option>}
            <option value="backlog">{msg("m_bf986e9a4f860eb0")}</option>
            {sprints
              .filter((sprint) => sprint.id !== activeSprint?.id)
              .map((sprint) => (
                <option key={sprint.id} value={sprint.id}>
                  {sprint.name + ' · ' + sprintStatusLabels[sprint.status]}
                </option>
              ))}
          </select>
        )}
        <button
          type="button"
          className="tb-primary"
          disabled={!canAddLocal}
          onClick={() => {
            setForm((old) => ({ ...old, sprintId: scopeSprintId || '' }));
            setComposer((value) => !value);
          }}
        >
          <Plus size={14} />{msg("m_a4d247b8df96566b")}</button>
      </div>
      {composer && (
        <form className="tb-composer" onSubmit={createIssue}>
          <input
            required
            autoFocus
            maxLength={300}
            placeholder={msg("m_20e033c196d07f8b")}
            value={form.title}
            onChange={(e) => setForm((old) => ({ ...old, title: e.target.value }))}
          />
          <textarea
            rows={2}
            placeholder={msg("m_e7ae0d9a164c41e5")}
            value={form.description}
            onChange={(e) => setForm((old) => ({ ...old, description: e.target.value }))}
          />
          <div className="tb-composer-row">
            <select aria-label={msg("m_a4245a3c4f566cab")} value={form.issueType} onChange={(e) => setForm((old) => ({ ...old, issueType: e.target.value }))}>
              {issueTypes.map(([value, title]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
            <select aria-label={msg("m_10cc43323876c835")} value={form.priority} onChange={(e) => setForm((old) => ({ ...old, priority: e.target.value }))}>
              {priorities.map(([value, title]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
            <select aria-label={msg("m_8bd057388e28cfe9")} value={form.status} onChange={(e) => setForm((old) => ({ ...old, status: e.target.value }))}>
              {columns.map(([value, title]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
            <select aria-label={msg("m_fd04788626e5f87b")} value={form.sprintId} onChange={(e) => setForm((old) => ({ ...old, sprintId: e.target.value }))}>
              <option value="">{msg("m_bf986e9a4f860eb0")}</option>
              {sprints
                .filter((sprint) => sprint.status !== 'completed')
                .map((sprint) => (
                  <option key={sprint.id} value={sprint.id}>
                    {sprint.name}
                  </option>
                ))}
            </select>
            <input
              aria-label={msg("m_0ea3a1b733f15122")}
              placeholder={msg("m_0ea3a1b733f15122")}
              maxLength={120}
              list="task-board-members"
              value={form.assignee}
              onChange={(e) => setForm((old) => ({ ...old, assignee: e.target.value }))}
            />
            <input
              aria-label={msg("m_7215196caf420786")}
              placeholder={msg("m_f5aeb0b6798a7470")}
              type="number"
              min="0"
              max="100"
              value={form.storyPoints}
              onChange={(e) => setForm((old) => ({ ...old, storyPoints: e.target.value }))}
            />
            <input
              aria-label={msg("m_a06e58fecf2583ce")}
              type="date"
              value={form.dueAt}
              onChange={(e) => setForm((old) => ({ ...old, dueAt: e.target.value }))}
            />
          </div>
          <div className="tb-composer-actions">
            <button type="button" onClick={() => setComposer(false)}>{msg("m_39a8d28c1c6b8f0c")}</button>
            <button type="submit" className="tb-primary" disabled={!form.title.trim()}>{msg("m_89c75b03b93fa3a2")}</button>
          </div>
        </form>
      )}
      {view !== 'backlog' && sprintScope && filtered.length > boardTasks.length && (
        <p className="tb-scope-note" role="status">
          {(sprintScope === 'active' && activeSprint ? activeSprint.name : msg("m_375b016ef2f9f837")) + msg("m_762c78af8015be29") + (filtered.length - boardTasks.length) + msg("m_8a0b82f3873ecafd")}
          <button type="button" onClick={() => setSprintFilter('all')}>{msg("m_3f2d68ebbb4ed714")}</button>
        </p>
      )}
      <div className="tb-body">
        {view === 'board' && (
          <div className="tb-board-stack">
          {jiraNote && <p role="status" className="tb-scope-note">{jiraNote}</p>}
          {jiraMove && <div className="tb-jira-move" role="group" aria-label={msg("m_2e4d597ed640fdc9")}>
            <strong>{jiraMove.plan.key} → {jiraMove.label}</strong>
            <select aria-label={msg("m_4a70a191f402a4b6")} value={jiraMove.choice} onChange={event => setJiraMove({ ...jiraMove, choice: event.target.value })}>
              {jiraMove.choices.map(t => <option key={t.id} value={t.id}>{t.name} → {t.to}</option>)}
            </select>
            <button type="button" className="tb-btn" disabled={moving} onClick={() => applyJiraMove(jiraMove)}>{msg("m_e2c6f313a2e003ce")}</button>
            <button type="button" className="tb-btn" disabled={moving} onClick={() => setJiraMove(null)}>{msg("m_39a8d28c1c6b8f0c")}</button>
          </div>}
          <div className="tb-columns" style={{ gridTemplateColumns: displayedColumns
            .map(column => isCollapsed(column.key) ? '40px' : 'minmax(190px, 1fr)').join(' ') }}>
            {!displayedColumns.length && <p className="tb-scope-note" role="status">{msg("m_1461b56c057d4d30")}</p>}
            {displayedColumns.map(column => {
              const { key, status, label, tasks: list } = column;
              const collapsed = isCollapsed(key);
              const toggleLabel = collapsed ? 'Expand column' : 'Collapse column';
              return (
                <section
                  key={key}
                  className="tb-column"
                  data-collapsed={collapsed || undefined}
                  data-status={status}
                  data-jira-tone={column.connectionId && /^(done|completed)$/i.test(label.trim()) ? 'done' :
                    column.connectionId && /^(rejected)$/i.test(label.trim()) ? 'rejected' : undefined}
                  data-drop={dropStatus === key || undefined}
                  data-blocked={(dragging && !canDrop(column)) || undefined}
                  onDragOver={(e) => {
                    if (!canDrop(column)) return;
                    e.preventDefault();
                    setDropStatus(key);
                  }}
                  onDragLeave={() => setDropStatus('')}
                  onDrop={(e) => {
                    if (!canDrop(column)) return;
                    e.preventDefault();
                    setDropStatus('');
                    setDragging(null);
                    const id = e.dataTransfer.getData('text/plain');
                    if (column.connectionId && dragging.id === id) prepareJiraMove(column, dragging);
                    else if (status) dropOn(status, id);
                  }}
                >
                  <h4>
                    <span className="tb-dot" />
                    <span className="tb-column-name">{label}</span>
                    <span className="tb-count">{list.length}</span>
                    <button type="button" className="tb-column-toggle" aria-expanded={!collapsed}
                      aria-label={label + ' · ' + toggleLabel} title={toggleLabel} onClick={() => toggleColumn(key)}>
                      {collapsed ? <ChevronsLeftRight size={15} /> : <ChevronsRightLeft size={15} />}
                    </button>
                  </h4>
                  <div className="tb-column-cards">
                    {list.map((item) => (
                      <TaskCard
                        key={item.id}
                        task={item}
                        onOpen={setDetailId}
                        jiraConnections={jiraConnections}
                        gitLink={linkFor(item)}
                        jiraActions={item.id === pendingTask?.id ? null : jiraActionsFor(item, column)}
                        jiraPending={item.id === pendingTask?.id}
                        assignment={column.connectionId && item.id !== pendingTask?.id
                          ? { id: column.connectionId, call: jiraCall, onSaved: refresh } : null}
                        onDragStart={setDragging}
                        onDragEnd={() => {
                          setDragging(null);
                          setDropStatus('');
                        }}
                      />
                    ))}
                    {column.columnKey && column.ids.length > 0 && <JiraQuickAdd column={column} call={jiraCall} onSaved={refresh} />}
                    {status && canAddLocal && <QuickAdd onAdd={(title) => quickAdd(status, title)} />}
                  </div>
                </section>
              );
            })}
          </div>
          </div>
        )}
        {view === 'backlog' && (
          <BacklogView
            tasks={filtered}
            sprints={sprints}
            call={call}
            refresh={refresh}
            projectId={selected}
            onOpen={setDetailId}
            canEdit={canAddLocal}
          />
        )}
        {view === 'list' && <ListView tasks={boardTasks} onOpen={setDetailId} />}
        {view === 'timeline' && <TimelineView tasks={boardTasks} sprints={sprints} onOpen={setDetailId} />}
        {view === 'calendar' && <CalendarView tasks={boardTasks} onOpen={setDetailId} />}
        {view === 'reports' && <ReportsView tasks={projectTasks} sprints={sprints} activeSprint={activeSprint} />}
        {detail && (
          <TaskDetail
            key={detail.id + ':' + detail.updatedAt}
            task={detail}
            call={call}
            refresh={refresh}
            projectId={selected}
            onClose={() => setDetailId('')}
            focusTerminal={focusTerminal}
            sessions={state.sessions}
            jiraConnections={jiraConnections}
            sprints={sprints}
            gitLink={linkFor(detail)}
            query={ipc}
            onGitChanged={async () => {
              await loadGitLinks();
              await refresh();
            }}
            onOpenGit={onOpenGit}
          />
        )}
      </div>
      <datalist id="task-board-members">
        {(state.identity?.members || []).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {/* keep unused quick-add title state compatible */}
      <input type="hidden" value={task} readOnly />
    </div>
  );
}
