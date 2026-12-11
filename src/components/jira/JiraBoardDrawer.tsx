import { AnimatePresence, motion } from 'framer-motion';
import React, { useState } from 'react';
import { ArrowUpRight, CheckCircle2, CircleDashed, ExternalLink, GripVertical, Radio, Route, Sparkles, X } from 'lucide-react';
import { type DragEvent } from 'react';
import { useAgentStore, type SynapseTask } from '../../store/useAgentStore';
import { agentIdFromTask, BOARD_COLUMNS, cardKey, labelsForAgent, priorityLabel, taskColumn } from '../synapse/runtimeAdapters.mjs';

type Props = {
  tasks?: SynapseTask[];
  update?: (action: string, values?: Record<string, unknown>) => Promise<any>;
  call?: (action: string, values?: Record<string, unknown>) => Promise<any>;
  onChanged?: () => void | Promise<void>;
  onOpenBoard?: () => void;
};

export function JiraBoardDrawer({ tasks = [], update, call, onChanged, onOpenBoard }: Props) {
  const open = useAgentStore((state) => state.jiraOpen);
  const setOpen = useAgentStore((state) => state.setJiraOpen);
  const agents = useAgentStore((state) => state.agents);
  const assignTask = useAgentStore((state) => state.assignTask);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const invoke = update || call;
  const hasJira = tasks.some((task) => task.source === 'jira');

  const draggedTaskId = (event: DragEvent) => event.dataTransfer.getData('application/synapse-task');
  const run = async (label: string, action: string, values: Record<string, unknown>) => {
    if (!invoke) return null;
    setBusy(label);
    setNotice('');
    try {
      const result = await invoke(action, values);
      if (result === null || result === undefined) throw Error('The operation could not be applied');
      await onChanged?.();
      return result;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The operation could not be applied');
      return null;
    } finally {
      setBusy('');
    }
  };

  const move = async (id: string, status: string) => {
    const result = await run(id, 'task:move', { id, status });
    if (result) setNotice('The card was updated on the source board.');
  };

  const assign = async (id: string, agentId: string) => {
    const task = tasks.find((item) => item.id === id);
    if (!task) return;
    const result = await run(id, 'task:update', { id, changes: { labels: labelsForAgent(task.labels, agentId) } });
    if (!result) return;
    assignTask(id, agentId);
    if (['ready', 'triage'].includes(task.status)) await run(id, 'task:move', { id, status: 'in_progress' });
    setNotice(`${cardKey(task)} linked to the agent route${task.source === 'jira' ? ' and the Jira label were updated' : ''}.`);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.section className="syn-jira-drawer syn-glass" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }} transition={{ type: 'spring', stiffness: 300, damping: 30 }}>
          <header>
            <div className="syn-jira-mark"><span>B</span><i /></div>
            <div><span className="syn-eyebrow">BIFROST // SOURCE-SAFE SYNC</span><h2>Task command board</h2></div>
            <span className="syn-live-pill"><Radio size={12} /> {hasJira ? 'JIRA CONNECTED' : 'LOCAL BOARD'}</span>
            {onOpenBoard && <button type="button" aria-label="Open the full task board" onClick={onOpenBoard}><ExternalLink size={15} /></button>}
            <button type="button" aria-label="Close the task board" onClick={() => setOpen(false)}><X size={17} /></button>
          </header>

          <div className="syn-routing-strip">
            <span><Route size={13} /> DROP TO ROUTE</span>
            {agents.map((agent) => (
              <button key={agent.id} type="button" disabled={!!busy} style={{ '--agent': agent.accent } as React.CSSProperties} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { const id = draggedTaskId(event); if (id) void assign(id, agent.id); }} title={`${agent.name} assign to agent`}>
                <i>{agent.shortName}</i><span>{agent.name.split(' ')[0]}</span>
              </button>
            ))}
            <small>Agent assignment does not change the current owner; it adds a safe Synapse label to the source card.</small>
          </div>

          {notice && <p className="syn-board-notice" role="status">{notice}</p>}
          <div className="syn-kanban">
            {BOARD_COLUMNS.map((column) => {
              const scoped = tasks.filter((task) => taskColumn(task) === column.id);
              return <section key={column.id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { const id = draggedTaskId(event); if (id) void move(id, column.id); }}>
                <header><span>{column.id === 'done' ? <CheckCircle2 size={13} /> : <CircleDashed size={13} />}{column.label}</span><b>{scoped.length}</b></header>
                <div className="syn-kanban-list">
                  {scoped.map((task) => {
                    const agent = agents.find((item) => item.id === agentIdFromTask(task));
                    const priority = priorityLabel(task.priority);
                    return <article key={task.id} draggable={!busy} aria-busy={busy === task.id} onDragStart={(event) => { event.dataTransfer.setData('application/synapse-task', task.id); event.dataTransfer.effectAllowed = 'move'; }}>
                      <div><GripVertical size={12} /><span>{cardKey(task)}</span><b className={`p-${priority.slice(1)}`}>{priority}</b></div>
                      <h3>{task.title}</h3>
                      <footer>{agent ? <span className="syn-card-agent" style={{ '--agent': agent.accent } as React.CSSProperties}><i>{agent.shortName}</i>{agent.name.split(' ')[0]}</span> : <span className="syn-unassigned"><Sparkles size={11} />AUTO ROUTE</span>}<ArrowUpRight size={12} /></footer>
                    </article>;
                  })}
                  {!scoped.length && <div className="syn-drop-empty">DROP TASK</div>}
                </div>
              </section>;
            })}
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
