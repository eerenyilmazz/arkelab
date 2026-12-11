import { AnimatePresence, motion } from 'framer-motion';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Boxes, ChevronRight, CloudCog, Command, Cpu, GitBranch, Hexagon, KanbanSquare, LockKeyhole, Network, Play, Search, ServerCog, ShieldCheck, TerminalSquare, Workflow } from 'lucide-react';
import { IsometricCampus } from '../canvas/IsometricCampus';
import { AgentConfigDrawer } from '../hud/AgentConfigDrawer';
import { JiraBoardDrawer } from '../jira/JiraBoardDrawer';
import { GitLensDock } from '../git/GitLensDock';
import { useAgentStore, type SynapseTask } from '../../store/useAgentStore';
import { lifecycleFromRuntime, terminalLines } from './runtimeAdapters.mjs';
import { livePmSession, sendPmMessage } from '../../project-pm.mjs';
import './synapse.css';

type Session = { id: string; provider: string; status: string; projectId?: string; roleId?: string | null; name?: string; taskId?: string; autoContinue?: any };
type SynapseWorkspaceProps = {
  projectId?: string;
  projectName?: string;
  company?: any;
  call?: (action: string, values?: Record<string, unknown>) => Promise<any>;
  update?: (action: string, values?: Record<string, unknown>) => Promise<any>;
  canCreate?: boolean;
  sessions?: Session[];
  onNewTerminal?: (provider: string, taskId?: string | null, resumeId?: string, model?: string, effort?: string) => Promise<any>;
  onActiveSession?: (session: any) => void;
  onChanged?: () => void | Promise<void>;
  onOpenGit?: () => void;
  onOpenBoard?: () => void;
  onOpenAccounts?: () => void;
  onOpenTerminal?: () => void;
};

const stageAgents = ['kaan', 'aris', 'elena', 'sam', 'nova', 'defne'];

export function SynapseWorkspace({ projectId, projectName = 'ArkeLab', company, call, update, canCreate = true, sessions = [], onNewTerminal, onActiveSession, onChanged, onOpenGit, onOpenBoard, onOpenAccounts, onOpenTerminal }: SynapseWorkspaceProps) {
  const tasks = useAgentStore((state) => state.tasks);
  const selectAgent = useAgentStore((state) => state.selectAgent);
  const jiraOpen = useAgentStore((state) => state.jiraOpen);
  const gitOpen = useAgentStore((state) => state.gitOpen);
  const setJiraOpen = useAgentStore((state) => state.setJiraOpen);
  const setGitOpen = useAgentStore((state) => state.setGitOpen);
  const commandPaletteOpen = useAgentStore((state) => state.commandPaletteOpen);
  const setCommandPaletteOpen = useAgentStore((state) => state.setCommandPaletteOpen);
  const providerStatuses = useAgentStore((state) => state.providerStatuses);
  const setProviderStatuses = useAgentStore((state) => state.setProviderStatuses);
  const setRuntimeTasks = useAgentStore((state) => state.setRuntimeTasks);
  const setSupervisorConnected = useAgentStore((state) => state.setSupervisorConnected);
  const [git, setGit] = useState<any>(null);
  const [accounts, setAccounts] = useState<any>(null);
  const [docs, setDocs] = useState({ prd: false, spec: false });
  const [telemetry, setTelemetry] = useState<Record<string, string[]>>({});
  const [reports, setReports] = useState<any[]>([]);
  const [pmText, setPmText] = useState('');
  const [pmBusy, setPmBusy] = useState(false);
  const [pmNotice, setPmNotice] = useState('');

  const refresh = useCallback(async (full = true) => {
    if (!call || !projectId) return;
    const [state, gitSummary, detected, accountData, prd, spec] = await Promise.all([
      call('state'),
      call('git:summary', { projectId }),
      full ? call('provider:detect') : Promise.resolve(null),
      full ? call('ai:accounts') : Promise.resolve(null),
      full ? call('file:exists', { projectId, path: 'docs/PRD.md' }) : Promise.resolve(null),
      full ? call('file:exists', { projectId, path: 'docs/SPEC.md' }) : Promise.resolve(null),
    ]);
    const projectTasks = Array.isArray(state?.tasks) ? state.tasks.filter((task: SynapseTask) => task.projectId === projectId) : [];
    setRuntimeTasks(projectTasks);
    setReports((state?.companyReports || []).filter((report: any) => report.projectId === projectId).slice(-20));
    setGit(gitSummary || null);
    if (full) {
      setAccounts(accountData || null);
      setDocs({ prd: prd === true, spec: spec === true });
    }
    if (Array.isArray(detected)) setProviderStatuses(detected.filter((provider) => ['codex', 'claude', 'opencode'].includes(provider.id)));
    setSupervisorConnected(!!state);
  }, [call, projectId, setProviderStatuses, setRuntimeTasks, setSupervisorConnected]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(false); }, 10000);
    const slow = window.setInterval(() => { if (!document.hidden) void refresh(true); }, 60000);
    const focus = () => void refresh(false);
    window.addEventListener('focus', focus);
    return () => { window.clearInterval(timer); window.clearInterval(slow); window.removeEventListener('focus', focus); };
  }, [refresh]);

  useEffect(() => {
    if (!call) return undefined;
    let live = true;
    const snapshot = async () => {
      const running = sessions.filter((session) => session.status === 'running');
      const entries = await Promise.all(running.map(async (session) => {
        const value = await call('terminal:snapshot', { id: session.id });
        return [session.id, terminalLines(value?.buffer || '', 4)] as const;
      }));
      if (live) setTelemetry(Object.fromEntries(entries));
    };
    void snapshot();
    const timer = window.setInterval(snapshot, 1800);
    return () => { live = false; window.clearInterval(timer); };
  }, [call, sessions.map((session) => `${session.id}:${session.status}`).join('|')]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
      if (event.key === 'Escape') setCommandPaletteOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  const lifecycle = useMemo(() => lifecycleFromRuntime({ prd: docs.prd, spec: docs.spec, tasks, sessions, git }), [docs, tasks, sessions, git]);
  const runningSessions = sessions.filter((session) => session.status === 'running');
  const active = runningSessions.filter((session) => session.roleId).length;
  const completion = tasks.length ? Math.round(tasks.filter((task) => task.status === 'done').length / tasks.length * 100) : 0;
  const installedProviders = providerStatuses.filter((provider) => provider.installed).length;
  const recentLine = runningSessions.map((session) => telemetry[session.id]?.at(-1)).find(Boolean) || 'Waiting for live terminal output…';
  const teamRoles = (company?.projectTeams?.[projectId || '']?.roleIds || []).map((id: string) => company?.roles?.find((role: any) => role.id === id)).filter(Boolean);
  const writePm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!call || !projectId || !pmText.trim() || pmBusy) return;
    setPmBusy(true); setPmNotice('');
    try { const session = await sendPmMessage({ call, sessions, projectId, company, message: pmText }); setPmText(''); setPmNotice('Sent to the PM terminal'); await onChanged?.(); onActiveSession?.(session); }
    catch (error) { setPmNotice(error instanceof Error ? error.message : 'Could not send the PM message'); }
    finally { setPmBusy(false); }
  };
  const advanceLifecycle = () => { selectAgent(stageAgents[Math.min(lifecycle.stage + 1, stageAgents.length - 1)]); setCommandPaletteOpen(false); };

  return (
    <main className="synapse-os">
      <div className="syn-noise" />
      <header className="syn-topbar">
        <div className="syn-brand"><div className="syn-brand-mark"><Hexagon size={22} /><i /></div><div><span>SYNAPSE</span><b>OS</b><small>PROJECT TEAM</small></div></div>
        <div className="syn-project"><span>ACTIVE PROJECT</span><button type="button">{projectName} <ChevronRight size={12} /></button></div>
        <button type="button" className="syn-command" aria-label="Search agents, tasks or commits" onClick={() => setCommandPaletteOpen(true)}><Search size={14} /><span>Search agents, tasks or commits…</span><kbd>⌘ K</kbd></button>
        <div className="syn-top-status"><span><i />{call ? 'SUPERVISOR CONNECTED' : 'PREVIEW'}</span><span>{installedProviders}/3 CLI</span><button type="button" onClick={onOpenAccounts}><ShieldCheck size={15} />KORUMALI</button></div>
      </header>

      <section className="syn-stage">
        <aside className="syn-roster syn-glass">
          <header><div><span className="syn-eyebrow">PROJECT TEAM</span><h2>Roles</h2></div><b>{active}/{teamRoles.length}</b></header>
          <div className="syn-roster-list">
            {teamRoles.map((role: any) => { const live = runningSessions.find((session) => session.roleId === role.id); return (
              <button key={role.id} type="button" className={live ? 'is-selected' : ''} disabled={!live} onClick={() => live && onActiveSession?.(live)}>
                <span className="syn-roster-avatar">{role.name.slice(0, 2).toLocaleUpperCase('tr')}<i /></span>
                <span><strong>{role.name}</strong><small>{role.description || role.id}</small><em><i />{live ? 'Live terminal' : 'Ready'}</em></span>
                <b>{live ? '●' : '○'}</b>
              </button>
            ); })}
          </div>
          <footer><span><Cpu size={13} />{runningSessions.length} sessions</span><span><Network size={13} />{call ? 'IPC stabil' : 'demo'}</span></footer>
        </aside>

        <section className="syn-viewport">
          <div className="syn-viewport-chrome">
            <div><span className="syn-eyebrow">PROJECT FLOW</span><h1>Team workspace</h1></div>
            <div className="syn-metrics"><span><b>{active}</b> live role terminals</span><span><b>{tasks.length}</b> project tasks</span><span><b>{completion}%</b> completion</span></div>
          </div>
          <IsometricCampus />
          <div className="syn-map-legend syn-glass"><span><i className="research" />Research</span><span><i className="build" />Build</span><span><i className="test" />Test</span><span><i className="deploy" />Deploy</span></div>
          <div className="syn-stream syn-glass">
            <div><TerminalSquare size={13} /><span>LIVE SUPERVISOR FLOW</span><b>{runningSessions.length} SESSIONS</b></div>
            <code><i>$</i> {recentLine}</code>
            <small><span /> stdout/stderr · project-scoped IPC</small>
          </div>
          <section className="syn-project-team syn-glass" aria-label="Project team live flow"><header><strong>Project team</strong><small>{runningSessions.filter(session => session.roleId).length} live terminals</small></header><div className="syn-project-team-list">{teamRoles.map((role: any) => { const live = runningSessions.find(session => session.roleId === role.id), report = reports.findLast((item: any) => item.roleId === role.id); return <button type="button" key={role.id} disabled={!live} onClick={() => live && onActiveSession?.(live)}><span className={live ? 'is-live' : ''}/><strong>{role.name}</strong><small>{live ? telemetry[live.id]?.at(-1) || `${live.provider} · waiting for output` : report ? `${report.status}: ${report.summary}` : 'Not started yet'}</small></button>; })}</div></section>
          <form className="syn-pm-composer syn-glass" onSubmit={writePm}><label htmlFor="syn-pm-message">Project PM</label><span>{livePmSession(sessions,projectId) ? 'Live terminal' : 'Opens on the first message'}</span><div><input id="syn-pm-message" value={pmText} onChange={event => setPmText(event.target.value)} maxLength={4000} placeholder="Write a job, question or review request to the PM…"/><button type="submit" disabled={pmBusy || !pmText.trim() || !projectId}>{pmBusy ? 'Sending…' : 'Send to PM'}</button></div>{pmNotice && <p role="status">{pmNotice}</p>}</form>
        </section>

        <AgentConfigDrawer projectId={projectId} company={company} call={call} canCreate={canCreate} sessions={sessions} tasks={tasks} telemetry={telemetry} accounts={accounts} onChanged={async () => { await onChanged?.(); await refresh(); }} onNewTerminal={onNewTerminal} onActiveSession={onActiveSession} />
        <GitLensDock projectId={projectId} call={call} data={git} onRefresh={refresh} onOpenGit={onOpenGit} />
      </section>

      <section className="syn-lifecycle syn-glass">
        <header><Workflow size={14} /><span>PRODUCT LIFECYCLE</span><b>LIVE FSM TELEMETRY</b></header>
        <div className="syn-lifecycle-flow">
          {lifecycle.items.map(([name, detail], index) => <button type="button" key={name} className={index < lifecycle.stage ? 'is-done' : index === lifecycle.stage ? 'is-active' : ''} onClick={() => selectAgent(stageAgents[index])}>
            <span>{index < lifecycle.stage ? '✓' : String(index + 1).padStart(2, '0')}</span><strong>{name}</strong><small>{detail}</small>{index < lifecycle.items.length - 1 && <i />}
          </button>)}
        </div>
      </section>

      <nav className="syn-dock syn-glass" aria-label="Synapse tools">
        <button type="button" className="is-active"><Boxes size={17} /><span>Campus</span></button>
        <button type="button" aria-pressed={jiraOpen} onClick={() => setJiraOpen(!jiraOpen)}><KanbanSquare size={17} /><span>Tasks</span><i>{tasks.length}</i></button>
        <button type="button" aria-pressed={gitOpen} onClick={() => setGitOpen(!gitOpen)}><GitBranch size={17} /><span>Git</span><i className={git?.repository ? 'is-live' : ''} /></button>
        <button type="button" onClick={onOpenTerminal}><ServerCog size={17} /><span>CLI</span></button>
        <button type="button" onClick={() => selectAgent('alex')}><CloudCog size={17} /><span>Dispatch</span></button>
        <button type="button" onClick={onOpenAccounts}><Activity size={17} /><span>Monitoring</span></button>
      </nav>

      <JiraBoardDrawer tasks={tasks} update={update} call={call} onChanged={async () => { await onChanged?.(); await refresh(); }} onOpenBoard={onOpenBoard} />

      <AnimatePresence>
        {commandPaletteOpen && <motion.div className="syn-command-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) setCommandPaletteOpen(false); }}>
          <motion.section className="syn-command-palette syn-glass" initial={{ opacity: 0, y: -12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10 }}>
            <header><Command size={16} /><input autoFocus aria-label="Quick command" placeholder="Route a task or run a workspace action…" /><kbd>ESC</kbd></header>
            <span>QUICK MANAGEMENT</span>
            <button type="button" onClick={() => { setJiraOpen(true); setCommandPaletteOpen(false); }}><KanbanSquare size={15} /><div><strong>Open the task board</strong><small>Route real local/Jira cards to agents</small></div><ChevronRight size={14} /></button>
            <button type="button" onClick={() => { setGitOpen(true); setCommandPaletteOpen(false); }}><GitBranch size={15} /><div><strong>Inspect the live Git graph</strong><small>Repo commit and diff telemetry</small></div><ChevronRight size={14} /></button>
            <button type="button" onClick={advanceLifecycle}><Play size={15} /><div><strong>Open the next responsible agent</strong><small>Review the configuration against the FSM evidence</small></div><ChevronRight size={14} /></button>
            <footer><LockKeyhole size={12} />Actions are limited to this project and go through the existing ArkeLab guards.</footer>
          </motion.section>
        </motion.div>}
      </AnimatePresence>
    </main>
  );
}
