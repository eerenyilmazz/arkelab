import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type AgentStatus = 'orchestrating' | 'researching' | 'building' | 'testing' | 'deploying' | 'documenting' | 'idle';

export type Agent = {
  id: string;
  name: string;
  shortName: string;
  role: string;
  specialty: string;
  issue: string;
  cli: string;
  model: string;
  status: AgentStatus;
  progress: number;
  accent: string;
  position: [number, number, number];
  station: string;
  thought: string;
  memory: string[];
  allowedClis: string[];
  roleId: string;
  priority: 'P0' | 'P1' | 'P2';
  qualityMode: 'quality' | 'balanced' | 'economy';
  ensemble: boolean;
  autoResume: boolean;
  maxResumeAttempts: number;
  // Tokens the terminal's CLI session may use before auto-continue stops; null means no ceiling.
  resumeTokenCap?: number | null;
  sessionState: 'ready' | 'preparing' | 'running' | 'limit-waiting' | 'blocked';
};

export type ProviderStatus = {
  id: 'codex' | 'claude' | 'opencode';
  installed: boolean;
  version: string | null;
};

export type SynapseTask = {
  id: string;
  title: string;
  status: string;
  priority?: string;
  assignee?: string;
  source?: string;
  remoteId?: string;
  projectId?: string;
  labels?: string[];
};

export const CLI_CATALOG = ['git', 'gh', 'docker', 'codex', 'claude', 'opencode', 'cursor-agent', 'kubectl', 'npm', 'pnpm', 'pytest', 'cargo', 'make'];
export const MODEL_CATALOG = ['auto / cost-aware', 'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-luna', 'claude-opus-5-5', 'claude-sonnet-5-5', 'ollama/qwen3-coder:30b'];

const agents: Agent[] = [
  { id: 'elena', name: 'Elena Vance', shortName: 'EV', role: 'Decision Maker', specialty: 'Vision & orchestration', issue: 'BEKLEMEDE', cli: 'codex + claude', model: 'auto / cost-aware', status: 'idle', progress: 0, accent: '#b476ff', position: [-4.8, 0, -2.7], station: 'Command Nexus', thought: 'Waiting for a new task and user approval…', memory: ['Vision, priority and architecture decision role', 'Human approval is kept for merge and release steps'], allowedClis: ['git', 'gh', 'codex', 'claude'], roleId: 'decision-maker', priority: 'P0', qualityMode: 'quality', ensemble: true, autoResume: true, maxResumeAttempts: 2, sessionState: 'ready' },
  { id: 'kaan', name: 'Kaan Demir', shortName: 'KD', role: 'Product Researcher', specialty: 'Research & benchmarks', issue: 'BEKLEMEDE', cli: 'claude', model: 'auto / cost-aware', status: 'idle', progress: 0, accent: '#46d9ff', position: [-1.7, 0, -2.7], station: 'Signal Lab', thought: 'Waiting for a new task and user approval…', memory: ['Sourced research and comparison matrix role', 'Keeps PRD evidence in project files'], allowedClis: ['gh', 'npm', 'claude', 'opencode'], roleId: 'researcher', priority: 'P1', qualityMode: 'balanced', ensemble: true, autoResume: true, maxResumeAttempts: 2, sessionState: 'ready' },
  { id: 'aris', name: 'Dr. Aris Thorne', shortName: 'AT', role: 'R&D · AI Systems', specialty: 'Inference & embeddings', issue: 'BEKLEMEDE', cli: 'codex + opencode', model: 'auto / cost-aware', status: 'idle', progress: 0, accent: '#31f6b2', position: [1.6, 0, -2.7], station: 'Neural Forge', thought: 'Waiting for a new task and user approval…', memory: ['Algorithm, model and inference prototyping role', 'Produces measurable experiment evidence'], allowedClis: ['docker', 'pytest', 'npm', 'codex', 'opencode'], roleId: 'ai-rnd', priority: 'P0', qualityMode: 'balanced', ensemble: true, autoResume: true, maxResumeAttempts: 2, sessionState: 'ready' },
  { id: 'sam', name: 'Sam Taylor', shortName: 'SY', role: 'Lead Developer', specialty: 'Product engineering', issue: 'BEKLEMEDE', cli: 'codex', model: 'auto / cost-aware', status: 'idle', progress: 0, accent: '#688cff', position: [-4.8, 0, 1.1], station: 'Build Deck', thought: 'Waiting for a new task and user approval…', memory: ['Implementation, test and refactor role', 'Follows the task gate and project branch rules'], allowedClis: ['git', 'gh', 'docker', 'codex', 'claude', 'opencode', 'npm', 'pnpm'], roleId: 'lead-developer', priority: 'P1', qualityMode: 'balanced', ensemble: true, autoResume: true, maxResumeAttempts: 2, sessionState: 'ready' },
  { id: 'defne', name: 'Defne Kaya', shortName: 'DK', role: '.MD · Documentation', specialty: 'Knowledge systems', issue: 'BEKLEMEDE', cli: 'claude', model: 'auto / cost-aware', status: 'idle', progress: 0, accent: '#ff5db1', position: [-1.7, 0, 1.1], station: 'Knowledge Pod', thought: 'Waiting for a new task and user approval…', memory: ['README, architecture and release note role', 'Treats the repo diff as the source'], allowedClis: ['git', 'gh', 'claude'], roleId: 'technical-writer', priority: 'P2', qualityMode: 'economy', ensemble: false, autoResume: true, maxResumeAttempts: 2, sessionState: 'ready' },
  { id: 'nova', name: 'Nova Reyes', shortName: 'NR', role: 'QA · Security', specialty: 'Test & threat automation', issue: 'BEKLEMEDE', cli: 'codex + claude', model: 'auto / cost-aware', status: 'idle', progress: 0, accent: '#ffb44a', position: [1.6, 0, 1.1], station: 'Testing Bench', thought: 'Waiting for a new task and user approval…', memory: ['Test, linter and security verification role', 'Feeds back failure evidence visibly'], allowedClis: ['docker', 'npm', 'pytest', 'cargo', 'codex', 'claude'], roleId: 'qa-security', priority: 'P0', qualityMode: 'quality', ensemble: true, autoResume: true, maxResumeAttempts: 3, sessionState: 'ready' },
  { id: 'alex', name: 'Alex Morgan', shortName: 'MA', role: 'DevOps · Cloud', specialty: 'Delivery & reliability', issue: 'BEKLEMEDE', cli: 'opencode', model: 'auto / cost-aware', status: 'idle', progress: 0, accent: '#52f7e8', position: [4.8, 0, 0], station: 'Server Bay', thought: 'Waiting for a new task and user approval…', memory: ['Container, CI/CD and environment verification role', 'Keeps the approval boundary for secrets and release operations'], allowedClis: ['git', 'gh', 'docker', 'kubectl', 'make', 'opencode', 'codex'], roleId: 'devops-cloud', priority: 'P1', qualityMode: 'balanced', ensemble: true, autoResume: true, maxResumeAttempts: 2, sessionState: 'ready' },
];

type AgentStore = {
  agents: Agent[];
  tasks: SynapseTask[];
  selectedAgentId: string | null;
  jiraOpen: boolean;
  gitOpen: boolean;
  commandPaletteOpen: boolean;
  lifecycleStage: number;
  supervisorConnected: boolean;
  providerStatuses: ProviderStatus[];
  selectAgent: (id: string | null) => void;
  setJiraOpen: (open: boolean) => void;
  setGitOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setLifecycleStage: (stage: number) => void;
  setRuntimeTasks: (tasks: SynapseTask[]) => void;
  setSupervisorConnected: (connected: boolean) => void;
  setModel: (id: string, model: string) => void;
  toggleCli: (id: string, cli: string) => void;
  moveTask: (id: string, status: string) => void;
  assignTask: (taskId: string, agentId: string) => void;
  assignRole: (id: string, roleId: string, roleLabel: string, priority: Agent['priority']) => void;
  setPriority: (id: string, priority: Agent['priority']) => void;
  setQualityMode: (id: string, qualityMode: Agent['qualityMode']) => void;
  setEnsemble: (id: string, ensemble: boolean) => void;
  setAutoResume: (id: string, autoResume: boolean) => void;
  setMaxResumeAttempts: (id: string, maxResumeAttempts: number) => void;
  setResumeTokenCap: (id: string, resumeTokenCap: number | null) => void;
  setSessionState: (id: string, sessionState: Agent['sessionState']) => void;
  setProviderStatuses: (providerStatuses: ProviderStatus[]) => void;
};

export const useAgentStore = create<AgentStore>()(persist((set) => ({
  agents,
  tasks: [],
  selectedAgentId: null,
  jiraOpen: false,
  gitOpen: true,
  commandPaletteOpen: false,
  lifecycleStage: 3,
  supervisorConnected: false,
  providerStatuses: [
    { id: 'codex', installed: false, version: null },
    { id: 'claude', installed: false, version: null },
    { id: 'opencode', installed: false, version: null },
  ],
  selectAgent: (selectedAgentId) => set({ selectedAgentId }),
  setJiraOpen: (jiraOpen) => set({ jiraOpen }),
  setGitOpen: (gitOpen) => set({ gitOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setLifecycleStage: (lifecycleStage) => set({ lifecycleStage }),
  setRuntimeTasks: (tasks) => set((state) => ({
    tasks,
    agents: state.agents.map((agent) => {
      const task = tasks.find((item) => item.labels?.includes(`synapse-agent-${agent.id}`));
      if (!task) return { ...agent, issue: 'BEKLEMEDE', status: 'idle', progress: 0, thought: 'Waiting for a new task and user approval…' };
      const progress = task.status === 'done' ? 100 : task.status === 'in_review' ? 90 : task.status === 'in_test' ? 76 : task.status === 'in_progress' ? 48 : 18;
      const status = task.status === 'in_test' ? 'testing' : task.status === 'done' ? 'idle' : agent.roleId === 'researcher' ? 'researching' : agent.roleId === 'technical-writer' ? 'documenting' : agent.roleId === 'devops-cloud' ? 'deploying' : agent.roleId === 'decision-maker' ? 'orchestrating' : 'building';
      const issue = task.remoteId?.split(':').at(-1) || task.id;
      return { ...agent, issue, status, progress, thought: `${issue} · ${task.status.replaceAll('_', ' ')}` };
    }),
  })),
  setSupervisorConnected: (supervisorConnected) => set({ supervisorConnected }),
  setModel: (id, model) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, model } : agent) })),
  toggleCli: (id, cli) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, allowedClis: agent.allowedClis.includes(cli) ? agent.allowedClis.filter((item) => item !== cli) : [...agent.allowedClis, cli] } : agent) })),
  moveTask: (id, status) => set((state) => ({ tasks: state.tasks.map((task) => task.id === id ? { ...task, status } : task) })),
  assignTask: (taskId, agentId) => set((state) => ({
    tasks: state.tasks.map((task) => task.id === taskId ? { ...task, assignee: agentId, status: 'in_progress' } : task),
    agents: state.agents.map((agent) => agent.id === agentId ? { ...agent, issue: taskId, status: 'building', thought: `Planning execution for ${taskId}…` } : agent),
    selectedAgentId: agentId,
  })),
  assignRole: (id, roleId, role, priority) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, roleId, role, priority } : agent) })),
  setPriority: (id, priority) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, priority } : agent) })),
  setQualityMode: (id, qualityMode) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, qualityMode } : agent) })),
  setEnsemble: (id, ensemble) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, ensemble } : agent) })),
  setAutoResume: (id, autoResume) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, autoResume } : agent) })),
  setMaxResumeAttempts: (id, maxResumeAttempts) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, maxResumeAttempts } : agent) })),
  setResumeTokenCap: (id, resumeTokenCap) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, resumeTokenCap } : agent) })),
  setSessionState: (id, sessionState) => set((state) => ({ agents: state.agents.map((agent) => agent.id === id ? { ...agent, sessionState } : agent) })),
  setProviderStatuses: (providerStatuses) => set({ providerStatuses }),
}), {
  name: 'arke.synapse.agent-policies.v1',
  partialize: (state) => ({
    agents: state.agents.map((agent) => ({
      id: agent.id,
      roleId: agent.roleId,
      role: agent.role,
      priority: agent.priority,
      qualityMode: agent.qualityMode,
      ensemble: agent.ensemble,
      autoResume: agent.autoResume,
      maxResumeAttempts: agent.maxResumeAttempts,
      resumeTokenCap: agent.resumeTokenCap ?? null,
      model: agent.model,
      allowedClis: agent.allowedClis,
    })),
  }) as Partial<AgentStore>,
  merge: (persisted, current) => {
    const saved = (persisted as Partial<AgentStore>)?.agents || [];
    return {
      ...current,
      agents: current.agents.map((agent) => ({ ...agent, ...(saved.find((item) => item.id === agent.id) || {}) })),
    };
  },
}));

