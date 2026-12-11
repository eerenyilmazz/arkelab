import { AnimatePresence, motion } from 'framer-motion';
import React, { useMemo, useState } from 'react';
import { Box, BrainCircuit, Check, ChevronRight, CircleSlash2, Cpu, ExternalLink, FileText, Gauge, Layers3, LockKeyhole, Play, Radio, RotateCcw, ShieldCheck, TerminalSquare, X } from 'lucide-react';
import { CLI_CATALOG, MODEL_CATALOG, useAgentStore } from '../../store/useAgentStore';
import { buildLaunchPrompt, buildRoute, catalogRoles, PROVIDER_GUIDES, ROLE_PROFILES, roleFileName, roleMarkdown } from '../synapse/roleProfiles.mjs';
import { cardKey, sessionForAgent } from '../synapse/runtimeAdapters.mjs';

type AgentConfigDrawerProps = {
  projectId?: string;
  company?: any;
  call?: (action: string, values?: Record<string, unknown>) => Promise<any>;
  canCreate?: boolean;
  sessions?: Array<{ id: string; provider: string; status: string; name?: string; taskId?: string; autoContinue?: any }>;
  tasks?: any[];
  telemetry?: Record<string, string[]>;
  accounts?: any;
  onChanged?: () => void | Promise<void>;
  onNewTerminal?: (provider: string, taskId?: string | null, resumeId?: string, model?: string, effort?: string) => Promise<any>;
  onActiveSession?: (session: any) => void;
};

export function AgentConfigDrawer({ projectId, company, call, canCreate = true, sessions = [], tasks = [], telemetry = {}, accounts, onChanged, onNewTerminal, onActiveSession }: AgentConfigDrawerProps) {
  const selectedAgentId = useAgentStore((state) => state.selectedAgentId);
  const agent = useAgentStore((state) => state.agents.find((item) => item.id === selectedAgentId));
  const selectAgent = useAgentStore((state) => state.selectAgent);
  const setModel = useAgentStore((state) => state.setModel);
  const toggleCli = useAgentStore((state) => state.toggleCli);
  const supervisorConnected = useAgentStore((state) => state.supervisorConnected);
  const providerStatuses = useAgentStore((state) => state.providerStatuses);
  const assignRole = useAgentStore((state) => state.assignRole);
  const setPriority = useAgentStore((state) => state.setPriority);
  const setQualityMode = useAgentStore((state) => state.setQualityMode);
  const setEnsemble = useAgentStore((state) => state.setEnsemble);
  const setAutoResume = useAgentStore((state) => state.setAutoResume);
  const setMaxResumeAttempts = useAgentStore((state) => state.setMaxResumeAttempts);
  const setResumeTokenCap = useAgentStore((state) => state.setResumeTokenCap);
  const setSessionState = useAgentStore((state) => state.setSessionState);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const roles = useMemo(() => catalogRoles(company, projectId), [company, projectId]);
  const role = roles.find((item) => item.id === agent?.roleId) || roles[0] || ROLE_PROFILES[0];
  const recommendedRoute = useMemo(() => agent ? buildRoute(role, providerStatuses, agent.qualityMode, agent.priority, agent.ensemble) : null, [role, agent?.qualityMode, agent?.priority, agent?.ensemble, providerStatuses]);
  const route = useMemo(() => {
    if (!agent || !recommendedRoute || agent.model === 'auto / cost-aware') return recommendedRoute;
    const primary = { ...recommendedRoute.primary, model: agent.model };
    return { ...recommendedRoute, primary, steps: recommendedRoute.steps.map((step) => step.provider === primary.provider ? primary : step) };
  }, [agent?.model, recommendedRoute]);
  const assignedTask = agent ? tasks.find((task) => task.labels?.includes(`synapse-agent-${agent.id}`)) : null;
  const liveSession = agent ? sessionForAgent(agent, sessions, tasks) : null;
  const liveMemory = liveSession ? telemetry[liveSession.id] || [] : [];

  const prepareRole = async () => {
    if (!agent || !projectId || !call) throw Error('No active project connection found');
    const path = roleFileName(role);
    const existing = await call('file:exists', { projectId, path });
    if (existing === true) {
      setNotice(`${path} kept · user content not changed`);
      return path;
    }
    const written = await call('file:write', { projectId, path, content: roleMarkdown(role), hash: null });
    if (!written) throw Error(`${path} could not be prepared`);
    setNotice(`${path} prepared`);
    return path;
  };

  const openInstall = async (url: string) => {
    if (call) await call('terminal:open-url', { url });
    else window.open(url, '_blank', 'noopener,noreferrer');
  };

  const launch = async () => {
    if (!agent || !route || !onNewTerminal || busy) return;
    const runnable = route.steps.filter((step) => step.installed);
    if (!runnable.length) {
      setSessionState(agent.id, 'blocked');
      setNotice('No provider installed on the suggested CLI route. Open the official installation link.');
      return;
    }
    setBusy(true);
    setSessionState(agent.id, 'preparing');
    setNotice('Preparing the role package and cost route…');
    try {
      await prepareRole();
      // A task gets its own branch before any terminal opens, so the agent's commits land on it.
      let taskBranch = '';
      if (assignedTask && call) {
        setNotice('Preparing the task branch…');
        const branchResult = await call('task:start-branch', { id: assignedTask.id });
        if (!branchResult?.branch) throw Error('Could not open the task branch; check for unsaved changes in the workspace');
        taskBranch = branchResult.branch;
      }
      const started = [];
      const failed = [];
      for (const [index, step] of runnable.entries()) {
        try {
          const created = call && projectId
            ? await call('terminal:start', { projectId, provider: step.provider, roleId: role.id, taskId: index === 0 ? assignedTask?.id || null : null, model: step.model, effort: step.effort })
            : await onNewTerminal(step.provider, index === 0 ? assignedTask?.id || null : null, undefined, step.model, step.effort);
          if (!created) throw Error('could not start the terminal');
          await call?.('session:rename', { id: created.id, name: `${agent.name} · ${step.duty}` });
          if (agent.autoResume && ['codex', 'claude', 'gemini'].includes(step.provider))
            await call?.('terminal:auto-continue', { id: created.id, enabled: true, maxAttempts: agent.maxResumeAttempts, tokenCap: agent.resumeTokenCap || route.tokenBudget });
          if (call) {
            const prompt = `${buildLaunchPrompt(role, step.provider, route, step)}\n\nLOCAL TOOL POLICY: Use only the ${agent.allowedClis.join(', ')} tools. Don't skip the ArkeLab task gate, provider approvals or operating system permissions.${assignedTask ? `\n\nTASK: ${cardKey(assignedTask)}${taskBranch ? ' · dal ' + taskBranch : ''}. Before starting code, write your short plan (steps, files you will touch, tests) on this card with task.comment. Add the ${cardKey(assignedTask)} key to every commit message; ArkeLab records the commits on the card itself.` : ''}`;
            await new Promise((resolve) => window.setTimeout(resolve, 800));
            await call('terminal:write', { id: created.id, data: `\u001b[200~${prompt}\u001b[201~` });
            await new Promise((resolve) => window.setTimeout(resolve, 250));
            await call('terminal:write', { id: created.id, data: '\r' });
          }
          started.push({ created, step });
        } catch (error) {
          failed.push(`${step.label}: ${error instanceof Error ? error.message : 'could not start'}`);
        }
      }
      if (!started.length) throw Error(failed.join(' · ') || 'Could not start the agent terminal');
      onActiveSession?.(started[0].created);
      await onChanged?.();
      setSessionState(agent.id, 'running');
      setNotice(`${started.length} CLI started · ${route.mode}${taskBranch ? ` · dal ${taskBranch}` : ''}${failed.length ? ` · ${failed.join(' · ')}` : ''}`);
    } catch (error) {
      setSessionState(agent.id, 'blocked');
      setNotice(error instanceof Error ? error.message : 'Could not start the session');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {agent && route && (
        <motion.aside className="syn-agent-drawer syn-glass" initial={{ opacity: 0, x: 32, scale: 0.98 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 32 }} transition={{ type: 'spring', stiffness: 320, damping: 31 }} style={{ '--agent': agent.accent } as React.CSSProperties}>
          <header className="syn-drawer-head">
            <div className="syn-avatar"><span>{agent.shortName}</span><i /></div>
            <div><span className="syn-eyebrow">ACTIVE ENTITY // {agent.issue}</span><h2>{agent.name}</h2><p>{role.title}</p></div>
            <button type="button" aria-label="Close the agent panel" onClick={() => selectAgent(null)}><X size={17} /></button>
          </header>

          <div className="syn-agent-vitals">
            <div><Radio size={13} /><span>{liveSession ? 'running' : agent.sessionState}</span></div>
            <div><Cpu size={13} /><span>{route.primary.label}</span></div>
            <div><ShieldCheck size={13} /><span>{route.priority}</span></div>
          </div>

          <section className="syn-drawer-section">
            <div className="syn-section-title"><FileText size={14} /><span>PROJECT ROLE + INSTRUCTIONS</span><b>{roles.length} ROLE</b></div>
            <label className="syn-field"><span>Project role</span><select value={role.id} onChange={(event) => { const next = roles.find(item=>item.id===event.target.value); if(next)assignRole(agent.id, next.id, next.title, next.defaultPriority as 'P0' | 'P1' | 'P2'); }}>{roles.map((profile) => <option key={profile.id} value={profile.id}>{profile.title}</option>)}</select></label>
            <p className="syn-role-summary">{role.short}</p>
            <div className="syn-instruction-stack">
              <span>{roleFileName(role)}</span>
            </div>
            <button type="button" className="syn-secondary-action" disabled={busy || !projectId || !call} onClick={() => { setBusy(true); prepareRole().catch((error) => setNotice(error.message)).finally(() => setBusy(false)); }}><FileText size={13} />Prepare the role package</button>
          </section>

          <section className="syn-drawer-section">
            <div className="syn-section-title"><Gauge size={14} /><span>QUALITY / COST ROUTER</span><b>AUTO</b></div>
            <div className="syn-routing-controls">
              <label><span>Kritiklik</span><select value={agent.priority} onChange={(event) => setPriority(agent.id, event.target.value as typeof agent.priority)}><option>P0</option><option>P1</option><option>P2</option></select></label>
              <label><span>Policy</span><select value={agent.qualityMode} onChange={(event) => setQualityMode(agent.id, event.target.value as typeof agent.qualityMode)}><option value="quality">Highest quality</option><option value="balanced">Dengeli</option><option value="economy">Economy</option></select></label>
            </div>
            <label className="syn-field"><span>Model selection</span><select value={agent.model} onChange={(event) => setModel(agent.id, event.target.value)}>{MODEL_CATALOG.map((model) => <option key={model}>{model}</option>)}</select></label>
            <p className="syn-guardrail"><ShieldCheck size={12} />You start review and security review through the PM when you want.</p>
            <div className="syn-route-plan">
              {route.steps.map((step, index) => <article key={step.provider} className={step.installed ? 'is-ready' : 'is-missing'}>
                <span>{index + 1}</span><div><strong>{step.label} · {step.duty}</strong><small>{step.model}{step.effort ? ` · ${step.effort}` : ''}</small></div>
                {step.installed ? <Check size={13} /> : <button type="button" aria-label={`${step.label} open the installation page`} onClick={() => openInstall(step.installUrl)}><ExternalLink size={12} /></button>}
              </article>)}
            </div>
            <div className="syn-budget"><span>SESSION GOAL</span><b>{Math.round(route.tokenBudget / 1000)}K token</b><small>Default limit for auto-continue</small></div>
          </section>

          <section className="syn-drawer-section">
            <div className="syn-section-title"><Layers3 size={14} /><span>LOCAL CLI STATUS</span><b>{providerStatuses.filter((item) => item.installed).length}/3</b></div>
            <div className="syn-provider-grid">
              {providerStatuses.map((provider) => {
                const guide = PROVIDER_GUIDES[provider.id];
                const account = accounts?.clis?.find((item: any) => item.id === provider.id);
                const limit = [...(account?.limits || [])].sort((a: any, b: any) => b.usedPercent - a.usedPercent)[0];
                return <article key={provider.id} className={provider.installed ? 'is-ready' : ''}><div>{provider.installed ? <Check size={12} /> : <CircleSlash2 size={12} />}<strong>{guide.label}</strong></div><small>{provider.installed ? `${provider.version || 'Installed'}${limit ? ` · %${Math.round(limit.usedPercent)} usage` : ''}` : 'Not found'}</small>{!provider.installed && <button type="button" onClick={() => openInstall(guide.installUrl)}>Install location <ExternalLink size={10} /></button>}</article>;
              })}
            </div>
          </section>

          <section className="syn-drawer-section">
            <div className="syn-section-title"><RotateCcw size={14} /><span>SESSION RESILIENCE</span><b>SAFE RESUME</b></div>
            <label className="syn-switch-row"><span><strong>Verifiable continue-after-quota</strong><small>Waits for the real quota reset in a Codex/Claude session; native resume is kept for OpenCode</small></span><input type="checkbox" role="switch" checked={agent.autoResume} onChange={(event) => setAutoResume(agent.id, event.target.checked)} /></label>
            <label className="syn-resume-attempts"><span>Max attempts</span><select value={agent.maxResumeAttempts} onChange={(event) => setMaxResumeAttempts(agent.id, Number(event.target.value))}><option value="1">1</option><option value="2">2</option><option value="3">3</option></select></label>
            <label className="syn-resume-attempts" title="If the session used this many tokens, it does not auto-continue after the limit"><span>Token ceiling</span><select value={agent.resumeTokenCap || ''} onChange={(event) => setResumeTokenCap(agent.id, event.target.value ? Number(event.target.value) : null)}><option value="">None</option><option value="2000000">2 Mn</option><option value="5000000">5 Mn</option><option value="20000000">20 Mn</option><option value="50000000">50 Mn</option></select></label>
            <p className="syn-guardrail"><LockKeyhole size={12} />A session waiting for approval, with changed files or over budget does not start by itself.</p>
          </section>

          <section className="syn-drawer-section">
            <div className="syn-section-title"><TerminalSquare size={14} /><span>HOST CLI MATRIX</span><b className={supervisorConnected ? 'is-online' : ''}>{supervisorConnected ? 'SUPERVISOR ONLINE' : 'OFFLINE'}</b></div>
            <div className="syn-cli-grid">
              {CLI_CATALOG.map((cli) => {
                const enabled = agent.allowedClis.includes(cli);
                return <button key={cli} type="button" className={enabled ? 'is-enabled' : ''} aria-pressed={enabled} onClick={() => toggleCli(agent.id, cli)}><span>{enabled ? <Check size={11} /> : <Box size={11} />}</span>{cli}</button>;
              })}
            </div>
            <p className="syn-guardrail"><LockKeyhole size={12} />The choice is added to the session instruction; real authority is limited by the ArkeLab task gate and provider approvals.</p>
          </section>

          <section className="syn-drawer-section syn-memory">
            <div className="syn-section-title"><BrainCircuit size={14} /><span>ACTIVE MEMORY</span><b>{liveSession ? 'STREAMING' : 'READY'}</b></div>
            <div className="syn-thought"><span>{liveSession ? `${liveSession.provider.toUpperCase()} · ${liveSession.name || liveSession.id}` : 'ROLE CONTEXT'}</span><p>{assignedTask ? `${cardKey(assignedTask)} · ${assignedTask.title}` : agent.thought}</p></div>
            <ol>{(liveMemory.length ? liveMemory : agent.memory).map((entry, index) => <li key={`${index}-${entry}`}><i>{String(index + 1).padStart(2, '0')}</i><span>{entry}</span><ChevronRight size={12} /></li>)}</ol>
            {liveSession?.autoContinue && <p className="syn-guardrail"><RotateCcw size={12} />Auto resume: {liveSession.autoContinue.state} · {liveSession.autoContinue.usedAttempts || 0}/{liveSession.autoContinue.maxAttempts || agent.maxResumeAttempts}</p>}
          </section>

          <footer className="syn-agent-launch">
            {notice && <p role="status">{notice}</p>}
            <button type="button" disabled={busy || !canCreate || !route.steps.some((step) => step.installed)} onClick={launch}><Play size={14} />{busy ? 'Preparing…' : route.steps.filter((step) => step.installed).length > 1 ? `${route.steps.filter((step) => step.installed).length} start with CLI` : `${route.primary.label} start with`}</button>
          </footer>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
