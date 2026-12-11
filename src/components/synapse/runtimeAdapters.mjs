export const SYNAPSE_AGENT_LABEL = 'synapse-agent-';

export const BOARD_COLUMNS = [
  { id: 'todo', label: 'TODO', statuses: ['todo', 'triage', 'ready'] },
  { id: 'in_progress', label: 'IN PROGRESS', statuses: ['in_progress'] },
  { id: 'in_test', label: 'QA / TEST', statuses: ['in_test'] },
  { id: 'in_review', label: 'IN REVIEW', statuses: ['in_review'] },
  { id: 'done', label: 'DONE', statuses: ['done'] },
  { id: 'blocked', label: 'BLOCKED', statuses: ['blocked'] },
];

export function cardKey(task) {
  if (task?.source === 'jira' && typeof task.remoteId === 'string' && task.remoteId.includes(':'))
    return task.remoteId.slice(task.remoteId.indexOf(':') + 1);
  return task?.key || task?.id || 'TASK';
}

export function agentIdFromTask(task) {
  const label = Array.isArray(task?.labels)
    ? task.labels.find((item) => typeof item === 'string' && item.startsWith(SYNAPSE_AGENT_LABEL))
    : null;
  return label ? label.slice(SYNAPSE_AGENT_LABEL.length) : null;
}

export function labelsForAgent(labels, agentId) {
  return [
    ...(Array.isArray(labels) ? labels : []).filter((item) => typeof item === 'string' && !item.startsWith(SYNAPSE_AGENT_LABEL)),
    `${SYNAPSE_AGENT_LABEL}${agentId}`,
  ];
}

export function taskColumn(task) {
  const aliases = { planned: 'ready', running: 'in_progress', test: 'in_test', review: 'in_review', completed: 'done' };
  const status = aliases[task?.status] || task?.status;
  return BOARD_COLUMNS.find((column) => column.statuses.includes(status))?.id || 'todo';
}

export function priorityLabel(priority) {
  if (['P0', 'P1', 'P2'].includes(priority)) return priority;
  return priority === 'critical' ? 'P0' : priority === 'high' ? 'P1' : 'P2';
}

export function stripAnsi(value = '') {
  return String(value)
    .replace(/[\u001B\u009B][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d/#&.:=?%@~_]+)*)?\u0007)|(?:(?:\d{1,4}(?:[;:]\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g, '')
    .replace(/\r/g, '');
}

export function terminalLines(buffer, limit = 4) {
  return stripAnsi(buffer)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^[$>%❯]\s*$/.test(line))
    .slice(-limit);
}

export function sessionForAgent(agent, sessions, tasks = []) {
  const issueTask = tasks.find((task) => cardKey(task) === agent?.issue || agentIdFromTask(task) === agent?.id);
  return (sessions || []).find((session) =>
    session?.status === 'running' && (
      String(session.name || '').startsWith(agent?.name || '\0') ||
      (issueTask && session.taskId === issueTask.id)
    ),
  ) || null;
}

export function lifecycleFromRuntime({ prd = false, spec = false, tasks = [], sessions = [], git = null } = {}) {
  const scoped = Array.isArray(tasks) ? tasks : [];
  const running = (sessions || []).filter((session) => session.status === 'running').length;
  const blocked = scoped.filter((task) => task.status === 'blocked').length;
  const done = scoped.filter((task) => task.status === 'done').length;
  const active = scoped.filter((task) => ['in_progress', 'in_test', 'in_review'].includes(task.status)).length;
  let stage = 0;
  if (prd) stage = 1;
  if (prd && spec) stage = 2;
  if (prd && spec && scoped.length) stage = 3;
  if (active || running) stage = 3;
  if (scoped.some((task) => ['in_test', 'blocked'].includes(task.status))) stage = 4;
  if (scoped.length && done === scoped.length && git?.repository && !(git.files || []).length) stage = 5;
  return {
    stage,
    items: [
      ['DISCOVERY', prd ? 'PRD.md ready' : 'PRD.md pending'],
      ['ARCHITECTURE', spec ? 'SPEC.md ready' : 'SPEC.md pending'],
      ['PLAN', `${scoped.length} ${scoped.length === 1 ? 'task' : 'tasks'}`],
      ['BUILD + TDD', `${active || running} active`],
      ['SELF-CORRECT', blocked ? `${blocked} blokaj` : 'guard on'],
      ['YAYIN', scoped.length && done === scoped.length ? 'ready' : `${done}/${scoped.length || 0} done`],
    ],
  };
}
