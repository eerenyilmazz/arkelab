export const PROVIDER_GUIDES = {
  codex: {
    label: 'Codex',
    instructionFile: 'AGENTS.md',
    installUrl: 'https://developers.openai.com/codex/cli',
    installHint: 'npm install -g @openai/codex@latest',
  },
  claude: {
    label: 'Claude Code',
    instructionFile: 'CLAUDE.md',
    installUrl: 'https://code.claude.com/docs/en/getting-started',
    installHint: 'curl -fsSL https://claude.ai/install.sh | bash',
  },
  opencode: {
    label: 'OpenCode',
    instructionFile: 'AGENTS.md',
    installUrl: 'https://opencode.ai/docs/',
    installHint: 'brew install anomalyco/tap/opencode',
  },
};

export const ROLE_PROFILES = [
  {
    id: 'project-manager', title: 'Project manager (PM)', short: 'Dispatches work, monitors live sessions and presents results to the user', defaultPriority: 'P1', providerOrder: ['codex', 'claude'], strengths: ['task dispatch', 'status tracking', 'decision summary'],
    instructions: [
      'Learn the roles linked to the project with company.brief; send suitable work to the related specialist terminal with company.dispatch.',
      'Monitor the live team flow with company.sessions, report results to the user with evidence.',
      'Combine the results specialists send with company.report; pass options and open decisions to the user.',
      'Don\'t start review or security checks automatically at every step. Send to the related role when the user asks; make the fix decision with the user.',
    ],
  },
  {
    id: 'decision-maker',
    title: 'Product Orchestrator',
    short: 'Decisions, architecture approval and risk management',
    defaultPriority: 'P0',
    providerOrder: ['codex', 'claude', 'opencode'],
    strengths: ['architecture decision', 'sprint priority', 'merge approval'],
    instructions: [
      'First verify the goal, constraints and acceptance criteria; turn uncertainty into a decision record.',
      'For P0 decisions ask for evidence from at least two independent providers and make contradictions visible.',
      'Don\'t suggest a release, merge or irreversible operation before the quality gates pass.',
    ],
  },
  {
    id: 'researcher',
    title: 'Product Researcher',
    short: 'Sources, benchmarks and decision matrices',
    defaultPriority: 'P1',
    providerOrder: ['claude', 'opencode', 'codex'],
    strengths: ['research', 'benchmark', 'PRD evidence'],
    instructions: [
      'Prefer primary sources; record the date, version and measurement conditions together.',
      'Compare options by quality, cost, risk and maintenance burden.',
      'Prepare the result for docs/PRD.md briefly, traceably and with assumptions separated.',
    ],
  },
  {
    id: 'ai-rnd',
    title: 'R&D and AI Systems',
    short: 'Model, data and inference prototypes',
    defaultPriority: 'P0',
    providerOrder: ['codex', 'opencode', 'claude'],
    strengths: ['algorithm', 'inference', 'measurable prototype'],
    instructions: [
      'First set up a reproducible baseline; optimize after measuring.',
      'Keep model quality, latency, VRAM/RAM and token cost in the same experiment table.',
      'Keep experiment code apart from production code and record failed hypotheses too.',
    ],
  },
  {
    id: 'lead-developer',
    title: 'Lead Developer',
    short: 'Implementation, TDD and integration',
    defaultPriority: 'P1',
    providerOrder: ['codex', 'claude', 'opencode'],
    strengths: ['kodlama', 'debugging', 'test-driven delivery'],
    instructions: [
      'Don\'t add new abstractions without reviewing existing patterns and tests.',
      'Make the smallest safe change; run the related test, build and diff check.',
      'To save tokens, use the existing context before rereading the same files.',
    ],
  },
  {
    id: 'technical-writer',
    title: 'Technical Documentation',
    short: 'Architecture, README and changelog',
    defaultPriority: 'P2',
    providerOrder: ['claude', 'codex', 'opencode'],
    strengths: ['documentation', 'Mermaid', 'repo diff'],
    instructions: [
      'Produce documents only from verified code and test behavior.',
      'Keep user flow, architecture boundaries and run steps separate.',
      'Keep the existing terminology; avoid needless repetition and marketing language.',
    ],
  },
  {
    id: 'qa-security',
    title: 'QA and Security',
    short: 'Test automation and threat analysis',
    defaultPriority: 'P0',
    providerOrder: ['codex', 'claude', 'opencode'],
    strengths: ['regression', 'security', 'negatif senaryo'],
    instructions: [
      'Test boundary, permission, race condition and abuse scenarios as much as the happy path.',
      'Report findings with severity, reproduction steps and evidence.',
      'Review critical diffs again with a provider independent of the model that applied the fix.',
    ],
  },
  {
    id: 'devops-cloud',
    title: 'DevOps and Cloud',
    short: 'CI/CD, containers and reliability',
    defaultPriority: 'P1',
    providerOrder: ['opencode', 'codex', 'claude'],
    strengths: ['Docker', 'CI/CD', 'observability'],
    instructions: [
      'Block destructive commands by default; define rollback and health checks first.',
      'Don\'t write secrets into source, logs or images; validate environment variables with a schema.',
      'Keep deployment steps idempotent and verifiable locally.',
    ],
  },
  {
    id: 'ui-ux-engineer',
    title: 'UI/UX Systems Engineer',
    short: 'Interaction, accessibility and visual quality',
    defaultPriority: 'P1',
    providerOrder: ['claude', 'codex', 'opencode'],
    strengths: ['design system', 'accessibility', 'responsive QA'],
    instructions: [
      'Keep the existing ArkeLab tokens, component rhythm and interaction patterns.',
      'Verify keyboard, focus-visible, reduced-motion and narrow-screen behavior.',
      'Test visual changes in a real browser in at least two viewports.',
    ],
  },
  {
    id: 'backend-architect',
    title: 'Backend and API Architect',
    short: 'Contracts, data integrity and service boundaries',
    defaultPriority: 'P0',
    providerOrder: ['codex', 'claude', 'opencode'],
    strengths: ['API contract', 'data model', 'concurrency'],
    instructions: [
      'Write the contract, error semantics and idempotency rules first.',
      'Design data migrations to be reversible and version-compatible.',
      'Measure performance decisions; test authorization and validation boundaries.',
    ],
  },
  {
    id: 'data-engineer',
    title: 'Data and Analytics',
    short: 'Pipelines, quality and measurement',
    defaultPriority: 'P1',
    providerOrder: ['opencode', 'codex', 'claude'],
    strengths: ['ETL', 'data quality', 'cost analysis'],
    instructions: [
      'Version schema, lineage and quality checks together with the pipeline.',
      'Prefer incremental, idempotent steps over full reprocessing.',
      'Report compute and storage cost together with accuracy measurements.',
    ],
  },
];

export const ROLE_BY_ID = Object.fromEntries(ROLE_PROFILES.map((role) => [role.id, role]));

export function catalogRoles(company, projectId) {
  const assigned = company?.projectTeams?.[projectId]?.roleIds;
  const records = (company?.roles || []).filter(role => !assigned?.length || assigned.includes(role.id));
  if (!records.length) return ROLE_PROFILES;
  return records.map(role => {
    const builtIn = ROLE_BY_ID[role.id];
    return {
      ...builtIn,
      id: role.id,
      title: role.name,
      short: role.purpose,
      defaultPriority: builtIn?.defaultPriority || 'P1',
      providerOrder: role.preferredProvider === 'claude' ? ['claude', 'codex'] : ['codex', 'claude'],
      strengths: builtIn?.strengths || [],
      instructions: [...(builtIn?.instructions || []), ...(role.rules ? [role.rules] : [])],
      resources: role.resources,
      models: role.models,
      version: role.version,
    };
  });
}

const MODEL_MATRIX = {
  codex: {
    quality: { P0: 'gpt-6-astra', P1: 'gpt-6.1-sol', P2: 'gpt-6.1-sol' },
    balanced: { P0: 'gpt-6.1-sol', P1: 'gpt-6.1-sol', P2: 'gpt-6-luna' },
    economy: { P0: 'gpt-6.1-sol', P1: 'gpt-6-luna', P2: 'gpt-6-luna' },
  },
  claude: {
    quality: { P0: 'claude-opus-5', P1: 'claude-sonnet-5', P2: 'claude-sonnet-5' },
    balanced: { P0: 'claude-opus-5', P1: 'claude-sonnet-5', P2: 'claude-sonnet-5' },
    economy: { P0: 'claude-sonnet-5', P1: 'claude-sonnet-5', P2: 'claude-sonnet-5' },
  },
  opencode: {
    quality: { P0: 'openai/gpt-6.1-sol', P1: 'anthropic/claude-sonnet-5', P2: 'openai/gpt-6-luna' },
    balanced: { P0: 'openai/gpt-6.1-sol', P1: 'openai/gpt-6-luna', P2: 'ollama/qwen3-coder:30b' },
    economy: { P0: 'openai/gpt-6-luna', P1: 'ollama/qwen3-coder:30b', P2: 'ollama/qwen3-coder:30b' },
  },
};

const TOKEN_BUDGET = {
  quality: { P0: 180000, P1: 100000, P2: 50000 },
  balanced: { P0: 110000, P1: 65000, P2: 30000 },
  economy: { P0: 70000, P1: 35000, P2: 16000 },
};

export function normalizeProviderStatus(statuses = []) {
  return Object.fromEntries(['codex', 'claude', 'opencode'].map((id) => {
    const match = statuses.find((status) => status.id === id);
    return [id, { id, installed: Boolean(match?.installed), version: match?.version || null }];
  }));
}

export function buildRoute(role, statuses = [], quality = 'balanced', priority = role.defaultPriority, ensemble = true) {
  const availability = normalizeProviderStatus(statuses);
  const wanted = 1;
  const ordered = [...role.providerOrder].sort((a, b) => Number(availability[b].installed) - Number(availability[a].installed));
  const steps = ordered.slice(0, wanted).map((provider, index) => ({
    provider,
    label: PROVIDER_GUIDES[provider].label,
    model: role.models?.[provider]?.model || MODEL_MATRIX[provider][quality][priority],
    effort: role.models?.[provider]?.effort || null,
    installed: availability[provider].installed,
    version: availability[provider].version,
    duty: 'apply',
    installUrl: PROVIDER_GUIDES[provider].installUrl,
  }));
  const primary = steps.find((step) => step.installed) || steps[0];
  return {
    priority,
    quality,
    steps,
    primary,
    tokenBudget: TOKEN_BUDGET[quality][priority],
    mode: steps.length > 1 ? `${steps.length} provider verification` : 'single provider',
    missing: steps.filter((step) => !step.installed),
  };
}

export function roleFileName(role) {
  return `SYNAPSE.${role.id.toUpperCase()}${role.version ? '.V' + role.version : ''}.md`;
}

export function roleMarkdown(role) {
  return [
    `# Synapse ready-made role: ${role.title}`,
    '',
    '> This file is a role specialty added by Synapse OS. The user instructions in the project, AGENTS.md / CLAUDE.md and arkelab-context.md always take higher priority.',
    '',
    '## Purpose',
    role.short,
    '',
    '## Expertise',
    ...role.strengths.map((item) => `- ${item}`),
    '',
    '## Working principles',
    ...role.instructions.map((item) => `- ${item}`),
    ...(role.resources ? ['', '## Resources to use when needed', ...Object.entries(role.resources).filter(([,ids])=>ids.length).map(([kind,ids])=>`- ${kind}: ${ids.join(', ')}`)] : []),
    '',
    '## Universal quality and cost policy',
    '- First review the existing code, tests and project rules; don\'t read unnecessary files or reload context.',
    '- Route critical decisions to the strongest suitable model; leave routine work to a cheaper model.',
    '- Keep the token budget visible, but don\'t lower a correctness or security gate for cost.',
    '- Don\'t count the work as done until the related tests, build and UI checks pass.',
    '- If the result is uncertain, don\'t automatically repeat an operation with external effects.',
    '',
  ].join('\n');
}

export function buildLaunchPrompt(role, provider, route, assignedStep = route.primary) {
  return [
    `Synapse role: ${role.title}.`,
    `Read the \`${roleFileName(role)}\` file for the role. Open only the task-related section of the project guide when needed.`,
    `This job ${route.priority}; quality mode ${route.quality}; target session token budget ${route.tokenBudget.toLocaleString('en-US')}.`,
    `Your responsibility: ${assignedStep.duty}. Suggested model: ${assignedStep.model}.`,
    'Keep the existing work and test evidence. Avoid needless context repetition; record critical findings with a short handoff summary suitable for review by the other provider.',
  ].join('\n');
}
