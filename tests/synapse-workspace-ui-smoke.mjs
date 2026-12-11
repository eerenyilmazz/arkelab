import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const artifacts = path.resolve('.test-artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const env = { ...process.env, ARKELAB_DATA_DIR: fs.mkdtempSync(path.join(artifacts, 'synapse-ui-')) };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ARKELAB_CHANNEL;

const app = await electron.launch({ args: ['.'], env });
let page;
try {
  page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.locator('.app').waitFor({ timeout: 20000 });
  await page.setViewportSize({ width: 1512, height: 1000 });
  await page.locator('.tw-workspace-launch').click();
  await page.locator('.synapse-os').waitFor();
  await page.waitForFunction(() => document.querySelector('.syn-top-status')?.textContent?.includes('3/3 CLI'), undefined, { timeout: 15000 });

  await page.getByRole('button', { name: /ST Sam Taylor/ }).click();
  const drawer = page.locator('.syn-agent-drawer');
  await drawer.waitFor();
  assert.equal(await drawer.getByLabel('Ready-made role').locator('option').count(), 10);
  await drawer.getByLabel('Ready-made role').selectOption('ui-ux-engineer');
  await drawer.getByLabel('Kritiklik').selectOption('P0');
  await drawer.getByLabel('Policy').selectOption('economy');
  assert.equal(await drawer.locator('.syn-route-plan article').count(), 3);
  await drawer.getByText('70K token', { exact: false }).waitFor();
  assert.equal(await drawer.locator('.syn-agent-launch > button').isEnabled(), true);
  await page.screenshot({ path: path.join(artifacts, 'synapse-agent-drawer.png') });

  for (const viewport of [{ width: 1024, height: 768 }, { width: 720, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(250);
    const layout = await page.evaluate(() => {
      const root = document.querySelector('.synapse-os');
      const drawer = document.querySelector('.syn-agent-drawer')?.getBoundingClientRect();
      const git = document.querySelector('.syn-git-dock');
      return {
        width: root?.clientWidth,
        scrollWidth: root?.scrollWidth,
        drawerLeft: drawer?.left,
        drawerRight: drawer?.right,
        gitVisible: git ? getComputedStyle(git).display !== 'none' : false,
      };
    });
    assert.equal(layout.width, layout.scrollWidth);
    assert.ok(layout.drawerLeft >= 0 && layout.drawerRight <= viewport.width);
    assert.equal(layout.gitVisible, false);
  }

  await page.setViewportSize({ width: 1512, height: 1000 });
  await drawer.getByRole('button', { name: 'Close the agent panel' }).click();
  await page.locator('.syn-dock button').filter({ hasText: 'Tasks' }).click();
  const board = page.locator('.syn-jira-drawer');
  await board.waitFor();
  await board.getByText('LOCAL BOARD', { exact: true }).waitFor();
  assert.equal(await board.locator('.syn-kanban > section').count(), 6);
  await page.screenshot({ path: path.join(artifacts, 'synapse-real-board.png') });
  await board.getByRole('button', { name: 'Close the task board' }).click();
  await board.waitFor({ state: 'detached' });
  await page.locator('.syn-git-dock').waitFor();
  await page.locator('.syn-git-summary').getByText('changed', { exact: false }).waitFor();
  await page.screenshot({ path: path.join(artifacts, 'synapse-ready-roles.png') });
  assert.deepEqual(errors, []);
  console.log('PASS: live CLI detection, ready roles, real board/Git telemetry, cost policy and responsive HUD');
} catch (error) {
  console.error(error);
  await page?.screenshot({ path: path.join(artifacts, 'synapse-ready-roles-error.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await app.close();
}
