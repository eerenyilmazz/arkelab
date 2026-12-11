import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Files and commands in one view: a file finder over the project's files, the editor beside it and the
// project's commands in their own panel; no tabs to switch between.
const artifacts = path.resolve('.test-artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(artifacts, 'daily-files-ui-'));
const env = { ...process.env, ARKELAB_DATA_DIR: dataDir };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ARKELAB_CHANNEL;

const app = await electron.launch({ args: ['.'], env });
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.locator('.app').waitFor({ timeout: 20000 });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('navigation').getByRole('button', { name: 'Files and commands', exact: true }).click();
  const view = page.locator('.df');
  await view.locator('.df-workspace').waitFor({ timeout: 15000 });
  assert.equal(await view.getByRole('tab').count(), 0, 'files, commands and search share one view');
  assert.ok(await view.locator('.df-files button').count() > 5, 'the project files are listed');
  assert.ok(await view.locator('.df-command').count() >= 3, 'each npm script is a card');
  await view.getByLabel('Find file', { exact: true }).fill('package.json');
  const match = view.locator('.df-files button', { hasText: /^package\.json/ });
  await match.first().click();
  await view.locator('.df-editor-head h2', { hasText: 'package.json' }).waitFor();
  assert.match(await view.locator('.df-source').inputValue(), /"name": "arkelab"/);
  await view.locator('.df-commands').waitFor();
  await page.setViewportSize({ width: 900, height: 1000 });
  const width = await view.evaluate((node) => node.scrollWidth - node.clientWidth);
  assert.ok(width <= 1, 'no sideways scroll at 900px');
  await view.screenshot({ path: path.join(artifacts, 'daily-files.png') });
  assert.deepEqual(errors, []);
  console.log('PASS: files screen with finder, editor and command panel in one view, responsive');
} finally {
  await app.close();
}
