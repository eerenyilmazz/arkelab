import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Terminal header: Workspace and + always there; PM, Dispatch, Assistant and Activity fold behind the arrow
// beside Workspace. The tool row fits the workspace: copy/paste and font size wait behind ⋯ when narrow.
const artifacts = path.resolve('.test-artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(artifacts, 'terminal-header-ui-'));
const env = { ...process.env, ARKELAB_DATA_DIR: dataDir };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ARKELAB_CHANNEL;

const app = await electron.launch({ args: ['.'], env });
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.locator('.app').waitFor({ timeout: 20000 });
  await page.setViewportSize({ width: 1512, height: 940 });
  const projectId = (await page.evaluate(() => window.arke.call('state'))).projects[0].id;
  await page.evaluate((id) => window.arke.call('terminal:start', { projectId: id, provider: 'shell' }), projectId);
  // Started outside the UI, so the window reads the state again.
  await page.reload();
  await page.locator('.app').waitFor();
  await page.getByRole('navigation').getByRole('button', { name: 'Terminals', exact: true }).click();
  const header = page.locator('.tw-tabs');
  await header.waitFor();
  const toggle = header.locator('.tw-extras-toggle');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'folded by default');
  assert.equal(await header.getByRole('tab', { name: 'Activity' }).count(), 0);
  await header.locator('.tw-new').waitFor();
  await toggle.click();
  await header.getByRole('tab', { name: 'Activity' }).waitFor();
  await header.screenshot({ path: path.join(artifacts, 'terminal-header-open.png') });
  await header.getByRole('tab', { name: 'Activity' }).click();
  await toggle.click();
  assert.equal(await header.getByRole('tab', { name: 'Activity' }).count(), 1, 'the open view keeps its tab when folded');
  await header.locator('.tw-terminal-tabs [role="tab"]').first().click();
  const toolbar = page.locator('.tw-toolbar');
  await toolbar.waitFor();
  for (const width of [1512, 1100, 900]) {
    await page.setViewportSize({ width, height: 940 });
    const over = await toolbar.evaluate((node) => { const box = node.getBoundingClientRect(); return [...node.querySelectorAll('button')].filter((b) => b.offsetParent && b.getBoundingClientRect().right > box.right + 1).length; });
    assert.equal(over, 0, 'no tool runs off the toolbar at ' + width + 'px');
  }
  await page.screenshot({ path: path.join(artifacts, 'terminal-header-900.png') });
  assert.deepEqual(errors, []);
  console.log('PASS: terminal header folds its extras beside Workspace; the tool row fits at 1512/1100/900');
} finally {
  await app.close();
}
