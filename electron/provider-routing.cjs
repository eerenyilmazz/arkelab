// Chooses Codex or Claude for a specialist role from the project's distribution mode and the measured remaining limits.
// Pure functions: callers pass what is installed, the account limits and how many sessions each provider already runs.
const MODES = ['auto', 'codex', 'claude', 'balanced'];
const LOW = 8; // percent left at which a provider counts as nearly exhausted
const PROVIDERS = ['codex', 'claude'];

// Lowest remaining percentage across the provider's limit windows, or null when nothing was measured.
function remaining(cli) {
  const used = (cli?.limits || []).map(item => item.usedPercent).filter(Number.isFinite);
  return used.length ? Math.max(0, 100 - Math.max(...used)) : null;
}

function pick({ mode = 'auto', preferred = 'codex', installed = [], left = {}, load = {} }) {
  if (!MODES.includes(mode)) throw Error('Invalid dispatch mode');
  const available = PROVIDERS.filter(id => installed.includes(id));
  if (!available.length) throw Error('Codex or Claude CLI is not installed');
  if (mode === 'codex' || mode === 'claude') {
    if (!available.includes(mode)) throw Error(`Dispatch was set to ${mode} only, but the ${mode} CLI is not installed`);
    return { provider: mode, reason: left[mode] !== null && left[mode] !== undefined && left[mode] <= LOW ? `only ${mode} chosen; remaining limit %${left[mode]}` : `only ${mode} chosen` };
  }
  if (mode === 'balanced') {
    const [first, second] = [...available].sort((a, b) => (load[a] || 0) - (load[b] || 0) || (a === preferred ? -1 : 1));
    return { provider: first, reason: second && (load[first] || 0) === (load[second] || 0) ? 'even split; same load, the preferred one chosen' : 'even split; the one with fewer sessions chosen' };
  }
  // auto: skip providers that are nearly out, then take the one with more left (preferred wins a near tie).
  const usable = available.filter(id => left[id] === null || left[id] === undefined || left[id] > LOW);
  if (!usable.length) throw Error(`No usable provider: remaining limit ${available.map(id => `${id} %${left[id]}`).join(', ')}`);
  const score = id => left[id] ?? 50; // unknown limit is treated as mid-range rather than empty or full
  const best = [...usable].sort((a, b) => score(b) - score(a))[0];
  const other = usable.find(id => id !== best);
  if (other && usable.includes(preferred) && best !== preferred && score(best) - score(preferred) < 10) return { provider: preferred, reason: 'remaining limits are close; the role\'s preferred one chosen' };
  return { provider: best, reason: usable.length === 1 ? `${best} the provider other than is about to hit its limit or is not installed` : `higher remaining limit: ${best} %${left[best] ?? '?'}` };
}

const handoffRequest = provider => `Caution: ${provider} usage limit is about to run out. Do this now: write a "Handoff note" on the task card with task_comment (done, remaining, changed files, next step, blockers if any). Then send company_report {status:"handoff", summary:"limit running out, handoff note on the task card"}. Don't start new work.`;

module.exports = { MODES, LOW, remaining, pick, handoffRequest };
