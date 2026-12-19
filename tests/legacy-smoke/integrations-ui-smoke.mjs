import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Connections with a Jira and a GitHub connection already in the profile: cards show counts, recent items and
// pending Jira writes; rarely used Jira tools stay folded; Mobile is a tab of the same page.
const artifacts = path.resolve('.test-artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(artifacts, 'integrations-ui-'));
const env = { ...process.env, ARKELAB_DATA_DIR: dataDir };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ARKELAB_CHANNEL;

const launch = async () => {
  const app = await electron.launch({ args: ['.'], env });
  const page = await app.firstWindow();
  await page.locator('.app').waitFor({ timeout: 20000 });
  return { app, page };
};
// First start writes the profile; the connections are then added to it as the app would have saved them.
let { app } = await launch();
await app.close();
const file = path.join(dataDir, 'state.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const projectId = data.projects[0].id, now = new Date().toISOString();
const issue = (n, category, status) => ({ key: 'ARKE-' + n, title: 'Task ' + n + ': Skill/hook/MCP management, studio- and workspace-scoped on/off with a long Jira title', status, category, updated: new Date(Date.now() - n * 60000).toISOString() });
data.integrations = [
  { id: 'jira-1', projectId, type: 'jira', site: 'https://team.atlassian.net', projectKey: 'ARKE', projectName: 'ArkeLab', accountName: 'Test Person', ui: true, lastSync: now, error: null,
    cache: { issues: [issue(1, 'new', 'To Do'), issue(2, 'indeterminate', 'In Progress'), issue(3, 'done', 'Done'), issue(4, 'new', 'To Do'), issue(5, 'done', 'Done'), issue(6, 'done', 'Done')], incomplete: false },
    outbox: [{ id: 'op-1', type: 'transition', key: 'ARKE-2', from: 'In Progress', to: 'Done', status: 'queued', attempts: 0, createdAt: now, events: [] }, { id: 'op-2', type: 'transition', key: 'ARKE-1', from: 'To Do', to: 'Done', status: 'completed', attempts: 1, createdAt: now, events: [] }] },
  { id: 'gh-1', projectId, type: 'github', repo: 'ARKE-LABS/Arkhelab', ui: true, lastSync: now, error: null,
    cache: { pulls: [{ number: 22, title: 'Mobile access', state: 'open', url: 'https://github.com/ARKE-LABS/Arkhelab/pull/22', draft: false }], runs: [{ id: 1, name: 'ArkeLab Verify', status: 'completed', conclusion: 'success', url: 'https://github.com/x' }, { id: 2, name: 'ArkeLab Verify', status: 'completed', conclusion: 'failure', url: 'https://github.com/y' }], incomplete: false } },
];
fs.writeFileSync(file, JSON.stringify(data));

({ app } = await launch());
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('navigation').getByRole('button', { name: 'Mobile', exact: true }).waitFor({ state: 'detached', timeout: 1000 }).catch(() => assert.fail('Mobile must not be a menu item of its own'));
  await page.getByRole('navigation').getByRole('button', { name: 'Links', exact: true }).click();
  const view = page.locator('.svc-page');
  await view.getByRole('button', { name: 'Project services' }).waitFor({ timeout: 8000 }).catch(async (error) => { await page.screenshot({ path: path.join(artifacts, 'integrations-failure.png') }); throw Error(error.message + ' page errors: ' + errors.join(' | ')); });
  const jira = view.locator('.svc-card').filter({ hasText: 'Jira · ARKE' });
  await jira.waitFor();
  // Counts by Jira status category, the queued write (not the completed one), the newest issues first.
  assert.deepEqual(await jira.locator('.svc-stat strong').allTextContents(), ['2', '1', '3', '1']);
  assert.equal(await jira.locator('.svc-pending-row').count(), 1);
  assert.match(await jira.locator('.svc-list li').first().textContent(), /ARKE-1/);
  assert.equal(await jira.locator('.svc-list li').count(), 5);
  assert.equal(await jira.locator('details.svc-more').getAttribute('open'), null, 'advanced Jira tools must start folded');
  const github = view.locator('.svc-card').filter({ hasText: 'GitHub · ARKE-LABS/Arkhelab' });
  assert.deepEqual(await github.locator('.svc-stat strong').allTextContents(), ['1', '0', '1']);
  assert.equal(await view.locator('form:visible').count(), 0, 'no form is open by default');
  await view.screenshot({ path: path.join(artifacts, 'integrations-services.png') });
  assert.equal(await view.getByRole('heading', { name: 'Links', exact: true }).count(), 0, 'the screen title is shown once, by the app header');
  // Long Jira titles must be cut inside their card, never widen it over the next one; also with the advanced tools open.
  const overflowing = () => page.evaluate(() => [...document.querySelectorAll('.svc-page, .svc-card')].flatMap((box) => {
    const edge = box.getBoundingClientRect().right;
    return [...box.querySelectorAll('*')].filter((n) => n.getClientRects().length && n.getBoundingClientRect().right > edge + 1).map((n) => n.className || n.tagName);
  }));
  for (const open of [false, true]) {
    if (open) await jira.locator('details.svc-more > summary').click();
    for (const width of [1440, 1180, 1024, 700]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(200);
      assert.deepEqual(await overflowing(), [], `Connections overflows at ${width}px` + (open ? ' with advanced tools open' : ''));
    }
  }
  await jira.locator('details.svc-more > summary').click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await view.getByRole('button', { name: 'Mobile' }).click();
  await view.locator('.mobile-page').getByRole('button', { name: 'Add phone' }).waitFor();
  await view.screenshot({ path: path.join(artifacts, 'integrations-mobile.png') });
  assert.deepEqual(errors, []);
  console.log('PASS: Connections cards (counts, recent items, pending Jira writes, folded tools), no open form, responsive, Mobile tab');
} finally {
  await app.close();
}
