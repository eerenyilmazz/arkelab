import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const { pick, remaining } = createRequire(import.meta.url)('../electron/provider-routing.cjs');
const both = ['codex', 'claude'];

test('remaining uses the tightest limit window and null when unmeasured', () => {
  assert.equal(remaining({ limits: [{ usedPercent: 30 }, { usedPercent: 85 }] }), 15);
  assert.equal(remaining({ limits: [] }), null);
  assert.equal(remaining(undefined), null);
});

test('single-provider modes obey the user and fail clearly when the CLI is missing', () => {
  assert.equal(pick({ mode: 'codex', installed: both, left: { codex: 3, claude: 90 } }).provider, 'codex');
  assert.throws(() => pick({ mode: 'claude', installed: ['codex'] }), /claude CLI is not installed/);
});

test('auto prefers the provider with more left, skips an exhausted one and keeps the preferred on a near tie', () => {
  assert.equal(pick({ mode: 'auto', preferred: 'codex', installed: both, left: { codex: 20, claude: 70 } }).provider, 'claude');
  assert.equal(pick({ mode: 'auto', preferred: 'codex', installed: both, left: { codex: 60, claude: 66 } }).provider, 'codex');
  assert.equal(pick({ mode: 'auto', preferred: 'codex', installed: both, left: { codex: 5, claude: 40 } }).provider, 'claude');
  assert.throws(() => pick({ mode: 'auto', installed: both, left: { codex: 2, claude: 4 } }), /No usable provider/);
  assert.equal(pick({ mode: 'auto', preferred: 'claude', installed: both, left: {} }).provider, 'claude');
});

test('balanced picks the provider running fewer sessions', () => {
  assert.equal(pick({ mode: 'balanced', preferred: 'codex', installed: both, load: { codex: 2, claude: 1 } }).provider, 'claude');
  assert.equal(pick({ mode: 'balanced', preferred: 'claude', installed: both, load: {} }).provider, 'claude');
});

test('project team keeps its distribution mode and rejects unknown modes', async () => {
  const company = createRequire(import.meta.url)('../electron/company-system.cjs');
  const s = { data: { projects: [{ id: 'p1', name: 'P' }] }, project(id) { return this.data.projects.find(item => item.id === id); }, save() { return this.data; } };
  company.catalog(s);
  const run = values => { const plan = company.plan(s, { kind: 'project-team', values: { projectId: 'p1', templateIds: [], roleIds: [], addonIds: [], components: [], ...values } }); company.apply(s, plan.id, plan.hash); };
  run({});
  assert.equal(s.data.company.projectTeams.p1.distribution, 'auto');
  run({ distribution: 'claude' });
  assert.equal(s.data.company.projectTeams.p1.distribution, 'claude');
  run({});
  assert.equal(s.data.company.projectTeams.p1.distribution, 'claude');
  assert.throws(() => company.plan(s, { kind: 'project-team', values: { projectId: 'p1', distribution: 'all' } }), /Invalid dispatch mode/);
});
