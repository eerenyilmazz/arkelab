import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const campusPath = new URL('../src/components/canvas/IsometricCampus.tsx', import.meta.url);
const stylesPath = new URL('../src/components/synapse/synapse.css', import.meta.url);
const workspacePath = new URL('../src/terminal/workspace/TerminalWorkspace.jsx', import.meta.url);
const drawerPath = new URL('../src/components/hud/AgentConfigDrawer.tsx', import.meta.url);
const storePath = new URL('../src/store/useAgentStore.ts', import.meta.url);
const synapsePath = new URL('../src/components/synapse/SynapseWorkspace.tsx', import.meta.url);
const agentPath = new URL('../src/components/agents/AgentMesh.tsx', import.meta.url);

test('Synapse camera yields to free user navigation', async () => {
  const source = await readFile(campusPath, 'utf8');

  assert.match(source, /enablePan\s*\n/);
  assert.match(source, /enableRotate\s*\n/);
  assert.match(source, /screenSpacePanning\s*\n/);
  assert.match(source, /userControlled\.current = true/);
  assert.match(source, /transition\.current\.active = false/);
  assert.match(source, /if \(!orbit \|\| !next\.active \|\| userControlled\.current/);
  assert.match(source, /aria-label="Reset the campus view"/);
  assert.match(source, /data-camera-mode=\{cameraMode\}/);
  assert.doesNotMatch(source, /enablePan=\{false\}/);
});

test('Synapse role HUD exposes cost-aware routing, role packages and durable resume policy', async () => {
  const [drawer, store, workspace] = await Promise.all([
    readFile(drawerPath, 'utf8'),
    readFile(storePath, 'utf8'),
    readFile(workspacePath, 'utf8'),
  ]);

  assert.match(drawer, /PROJECT ROLE \+ INSTRUCTIONS/);
  assert.match(drawer, /QUALITY \/ COST ROUTER/);
  assert.match(drawer, /Verifiable continue-after-quota/);
  assert.match(drawer, /file:write/);
  assert.match(drawer, /terminal:write/);
  assert.match(drawer, /for \(const \[index, step\] of runnable\.entries\(\)\)/);
  assert.match(drawer, /terminal:auto-continue/);
  assert.match(drawer, /start with CLI/);
  assert.match(drawer, /Install location/);
  assert.match(store, /zustand\/middleware/);
  assert.match(store, /arke\.synapse\.agent-policies\.v1/);
  assert.match(store, /'codex', 'claude', 'opencode'/);
  assert.match(workspace, /\['shell', 'Shell'\].+\['opencode', 'OpenCode'\]/s);
});

test('Synapse management surface follows ArkeLab interaction tokens', async () => {
  const styles = await readFile(stylesPath, 'utf8');
  const workspace = await readFile(workspacePath, 'utf8');

  assert.match(styles, /--syn-accent:\s*var\(--accent/);
  assert.match(styles, /font:\s*12px\/1\.45 "Manrope Variable"/);
  assert.match(styles, /button:focus-visible[^}]+outline:\s*2px solid var\(--syn-accent\)/s);
  assert.match(styles, /\.syn-camera-controls button[^}]+min-height:\s*28px/s);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(styles, /fonts\.googleapis\.com/);
  assert.match(workspace, /setView\(view === 'synapse' \? 'terminal' : 'synapse'\)/);
  assert.match(workspace, /React\.lazy\(\(\) => import\('\.\.\/\.\.\/components\/synapse\/SynapseWorkspace'\)/);
  assert.match(workspace, /view === 'synapse' && <React\.Suspense/);
});

test('Synapse uses existing Jira, Git and supervisor runtime instead of demo telemetry', async () => {
  const [synapse, agent, store] = await Promise.all([
    readFile(synapsePath, 'utf8'),
    readFile(agentPath, 'utf8'),
    readFile(storePath, 'utf8'),
  ]);
  assert.match(synapse, /call\('state'\)/);
  assert.match(synapse, /call\('git:summary'/);
  assert.match(synapse, /call\('terminal:snapshot'/);
  assert.match(synapse, /LIVE SUPERVISOR FLOW/);
  assert.doesNotMatch(synapse, /WS:\/\/127\.0\.0\.1|pnpm test -- --runInBand|<b>12<\/b>/);
  assert.doesNotMatch(store, /daemonConnected|synapse-daemon/);
  assert.match(agent, /const AISLE_Z/);
  assert.match(agent, /const CHAIR_OFFSET/);
  assert.match(agent, /path\.current/);
});
