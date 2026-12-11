import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const artifacts = path.resolve('.test-artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(artifacts, 'mobile-ui-'));
const env = { ...process.env, ARKELAB_DATA_DIR: dataDir };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ARKELAB_CHANNEL;

const app = await electron.launch({ args: ['.'], env });
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.locator('.app').waitFor({ timeout: 20000 });
  await page.setViewportSize({ width: 1512, height: 1000 });
  // Mobile access is a tab of Connections, apart from the project's Jira/GitHub services.
  await page.getByRole('navigation').getByRole('button', { name: 'Links', exact: true }).click();
  await page.locator('.svc-tabs').getByRole('button', { name: 'Mobile' }).click();
  const card = page.locator('.mobile-page');
  await card.getByRole('button', { name: 'Add phone' }).waitFor();
  assert.equal(await page.locator('.mobile-access').count(), 0);
  // Closed by default: no tailnet node runs, nothing listens, and a phone cannot be added yet.
  await page.waitForTimeout(500);
  const closed = await page.evaluate(() => window.arke.call('mobile:transport-status'));
  assert.deepEqual([closed.running, closed.endpoint, closed.tailnet.state], [false, null, 'Stopped']);
  assert.equal(await card.getByRole('button', { name: 'Add phone' }).isEnabled(), false);
  assert.equal(await card.locator('.mobile-switch').getByRole('button', { name: 'Open', exact: true }).isEnabled(), true, 'the switch works with either the Tailscale app or ArkeLab\'s own node');

  await assert.rejects(page.evaluate(() => window.arke.call('mobile:pair', { name: 'Test telefonu', capabilities: ['read'] })), /turn on the connection/);
  assert.deepEqual((await page.evaluate(() => window.arke.call('mobile:status'))).devices, []);
  await card.getByText('No paired phones yet.').waitFor();
  // Adding phones without a browser step is offered as a one-time setting.
  await page.getByText('Don\'t open the browser when adding a phone (one-time setting)').waitFor();
  await card.screenshot({ path: path.join(artifacts, 'mobile-access-card.png') });

  for (const viewport of [{ width: 1024, height: 768 }, { width: 640, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(() => {
      const box = document.querySelector('.mobile-page').getBoundingClientRect();
      return [...document.querySelectorAll('.mobile-page *')].some((node) => node.getBoundingClientRect().right > box.right + 1);
    });
    assert.equal(overflow, false, `mobile card overflows at ${viewport.width}px`);
  }
  await card.screenshot({ path: path.join(artifacts, 'mobile-access-card-narrow.png') });

  // End to end with a phone: the tailnet node is stood in for by the loopback address itself, as if signed in.
  await app.evaluate(({ app }) => {
    const req = process.mainModule.require.bind(process.mainModule), join = req('node:path').join;
    const { Tailnet } = req(join(app.getAppPath(), 'electron', 'tailnet.cjs'));
    // This test drives ArkeLab's own node; a Tailscale app on the test machine would be used instead.
    req(join(app.getAppPath(), 'electron', 'tailscale.cjs')).status = async () => ({ installed: false, connected: false, address: null, state: 'NotInstalled' });
    Tailnet.prototype.available = () => true;
    Tailnet.prototype.start = function (target) { this.target = target; this.update({ state: 'Running', dnsName: 'arkelab-test.tail0.ts.net' }); return this.status(); };
    Tailnet.prototype.endpoint = function () { return this.target && this.state.state === 'Running' ? `http://${this.target}/v1` : null; };
    // The phone's node is approved in the browser a moment later; the link is not a login.tailscale.com one, so nothing opens.
    Tailnet.prototype.enroll = function ({ hostname, onLink }) {
      globalThis.enrolledName = hostname;
      onLink('https://example.invalid/approve');
      const done = new Promise((resolve) => setTimeout(() => resolve('UEhPTkUtTk9ERQ=='), 1200));
      done.cancel = () => {};
      return done;
    };
    Tailnet.prototype.forget = function (dir) { globalThis.forgotten = dir; };
  });
  await page.setViewportSize({ width: 1512, height: 1000 });
  // Open starts the node; once it is on the tailnet a phone can be added with a large code.
  await card.locator('.mobile-switch').getByRole('button', { name: 'Open', exact: true }).click();
  await card.getByText('Connection open').waitFor();
  const add = card.getByRole('button', { name: 'Add phone' });
  await page.waitForFunction(() => [...document.querySelectorAll('.mobile-add button')].some((b) => !b.disabled && /Add phone/.test(b.textContent)), null, { timeout: 8000 });
  await add.click();
  // First the phone's node is approved on this computer, then the code appears; the phone needs no login.
  await card.getByText('Approve in this computer\'s browser').waitFor();
  await card.locator('.mobile-qr svg').waitFor();
  assert.ok((await card.locator('.mobile-qr svg').boundingBox()).width >= 260, 'pairing code is too small');
  await card.screenshot({ path: path.join(artifacts, 'mobile-access-qr.png') });
  const { endpoint } = await page.evaluate(() => window.arke.call('mobile:transport-status'));
  const { pairing: code } = await page.evaluate(() => window.arke.call('mobile:pair-status'));
  assert.deepEqual([code.net, code.netName, await app.evaluate(() => globalThis.enrolledName)], ['UEhPTkUtTk9ERQ==', 'arkelab-phone-1', 'arkelab-phone-1']);
  // Pairing secrets and the phone's node live only in memory; the profile files never hold them.
  const stored = fs.readdirSync(dataDir, { recursive: true }).filter((file) => /\.json$/.test(file)).map((file) => fs.readFileSync(path.join(dataDir, file), 'utf8')).join('\n');
  assert.equal(stored.includes(code.pairingSecret) || stored.includes(code.net), false);
  const { pair, request } = await import('../apps/mobile/protocol.js');
  const phone = await pair({ ...code, name: 'iPhone', endpoint });
  const status = await request(phone, 'status.read');
  assert.ok(status.projects.length >= 1);
  assert.deepEqual(status.sessions, []);
  await assert.rejects(request(phone, 'session.write', { id: 'missing', text: 'merhaba' }), (error) => error.status === 400 && /terminal not found/.test(error.message));
  await assert.rejects(request(phone, 'agent.start', { projectId: status.projects[0].id, provider: 'bash' }), (error) => error.status === 400);
  // A shell opened from the phone in an existing project runs the first command and takes later messages.
  const shell = await request(phone, 'agent.start', { projectId: status.projects[0].id, provider: 'shell', prompt: 'echo arkelab-mobile-$((40+2))' });
  assert.equal(shell.provider, 'shell');
  const listed = await request(phone, 'status.read');
  assert.deepEqual(listed.sessions.map((s) => [s.id, s.provider]), [[shell.id, 'shell']]);
  // The chat list has a row per project with its live terminal; a project without agent logs reads as an empty chat.
  assert.deepEqual(listed.chats.find((c) => c.projectId === status.projects[0].id)?.live.map((s) => s.id), [shell.id]);
  const page1 = await request(phone, 'project.read', { projectId: status.projects[0].id });
  assert.deepEqual([page1.agents.length, page1.terminals.map((s) => s.id)], [0, [shell.id]]);
  await assert.rejects(request(phone, 'chat.read', { projectId: status.projects[0].id, sessionId: shell.id }), (error) => error.status === 400 && /has closed/.test(error.message));
  await assert.rejects(request(phone, 'chat.send', { projectId: status.projects[0].id, conversation: 'claude:nope', text: 'continue' }), (error) => error.status === 400 && /not found/.test(error.message));
  const chat = await request(phone, 'chat.read', { projectId: status.projects[0].id });
  assert.equal(chat.readable, true);
  await assert.rejects(request(phone, 'chat.send', { projectId: status.projects[0].id, text: 'x', provider: 'bash' }), (error) => error.status === 400);
  await request(phone, 'session.write', { id: shell.id, text: 'echo second-$((1+1))' });
  const output = async (text) => {
    for (let i = 0; i < 60; i++) {
      const found = await page.evaluate(async ([id, text]) => {
        const replay = await window.arke.call('terminal:buffer', { id }).catch(() => null);
        return JSON.stringify(replay || '').includes(text);
      }, [shell.id, text]);
      if (found) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  };
  assert.equal(await output('arkelab-mobile-42'), true, 'first command from the phone did not run');
  assert.equal(await output('second-2'), true, 'message from the phone did not reach the shell');
  // The phone reads the drawn screen, unchanged reads come back empty, and menu keys reach the shell.
  const screen = await request(phone, 'session.read', { id: shell.id });
  assert.ok(screen.lines.some((line) => line.includes('second-2')) && !screen.lines.join('').includes('\x1b'), 'phone screen misses shell output');
  assert.deepEqual(await request(phone, 'session.read', { id: shell.id, seq: screen.seq }), { id: shell.id, seq: screen.seq, unchanged: true });
  await request(phone, 'session.key', { id: shell.id, key: 'ctrl-c' });
  await assert.rejects(request(phone, 'session.key', { id: shell.id, key: 'rm' }), (error) => error.status === 400);
  assert.deepEqual(await request(phone, 'agent.stop', { id: shell.id }), { id: shell.id, stopped: true });
  // The QR card closes itself once the phone pairs, and the phone appears in the list.
  await card.getByText('iPhone', { exact: true }).waitFor();
  await card.locator('.mobile-qr').waitFor({ state: 'detached', timeout: 5000 });
  // The phone now owns that node, so it is not signed out of the tailnet.
  await page.waitForTimeout(300);
  assert.equal(await app.evaluate(() => globalThis.forgotten), undefined);
  // Screen access is off until granted for this phone; the phone is told why rather than unpaired.
  await assert.rejects(request(phone, 'screen.frame', {}), (error) => error.status === 400 && /screen permission is off/.test(error.message));
  const screenButton = card.locator('.mobile-device').filter({ hasText: 'iPhone' }).getByRole('button', { name: 'Screen' });
  await screenButton.click();
  await page.waitForFunction(() => document.querySelector('.mobile-screen')?.getAttribute('aria-pressed') === 'true');
  await assert.rejects(request(phone, 'screen.input', { type: 'exec' }), (error) => error.status === 400 && /not supported/.test(error.message));
  await screenButton.click();
  await page.waitForFunction(() => document.querySelector('.mobile-screen')?.getAttribute('aria-pressed') === 'false');
  await assert.rejects(request(phone, 'screen.input', { type: 'click', x: 0, y: 0 }), (error) => error.status === 400 && /screen permission is off/.test(error.message));
  await card.screenshot({ path: path.join(artifacts, 'mobile-access-paired.png') });
  await card.getByRole('button', { name: 'Remove iPhone access' }).click();
  await card.getByText('No paired phones yet.').waitFor();
  await assert.rejects(request(phone, 'status.read'), (error) => error.revoked);
  await card.locator('.mobile-switch').getByRole('button', { name: 'Close', exact: true }).click();
  await card.locator('.mobile-switch').getByRole('button', { name: 'Open', exact: true }).waitFor();
  await assert.rejects(request(phone, 'status.read'), (error) => error.status === 0);
  // The switch is remembered: closing it turns it off for the next start too.
  const saved = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8')).mobileAccess?.enabled;
  assert.equal(saved(), false);
  await card.locator('.mobile-switch').getByRole('button', { name: 'Open', exact: true }).click();
  await card.locator('.mobile-switch').getByRole('button', { name: 'Close', exact: true }).waitFor();
  assert.equal((await page.evaluate(() => window.arke.call('mobile:transport-status'))).running, true);
  await page.waitForTimeout(300);
  assert.equal(saved(), true);
  await card.locator('.mobile-switch').getByRole('button', { name: 'Close', exact: true }).click();
  assert.deepEqual(errors, []);
  console.log('PASS: mobile access card, closed by default, memory-only pairing secret, responsive layout, phone pairing, phone-opened shell, per-phone screen access, revocation, shutdown and remembered switch');
} finally {
  await app.close();
}
