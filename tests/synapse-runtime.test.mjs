import assert from 'node:assert/strict';
import test from 'node:test';
import { agentIdFromTask, cardKey, labelsForAgent, lifecycleFromRuntime, sessionForAgent, taskColumn, terminalLines } from '../src/components/synapse/runtimeAdapters.mjs';

test('Synapse projects real Jira/local tasks without replacing human ownership', () => {
  const jira = { id: 'local-1', source: 'jira', remoteId: 'conn:ARKE-42', status: 'ready', labels: ['backend', 'synapse-agent-old'] };
  assert.equal(cardKey(jira), 'ARKE-42');
  assert.equal(taskColumn(jira), 'todo');
  assert.deepEqual(labelsForAgent(jira.labels, 'sam'), ['backend', 'synapse-agent-sam']);
  assert.equal(agentIdFromTask({ ...jira, labels: labelsForAgent(jira.labels, 'sam') }), 'sam');
  assert.equal(taskColumn({ status: 'blocked' }), 'blocked');
});

test('terminal telemetry removes control sequences and links only scoped running sessions', () => {
  assert.deepEqual(terminalLines('\u001b[32mready\u001b[0m\r\n$\nrun tests\n', 2), ['ready', 'run tests']);
  const agent = { id: 'sam', name: 'Sam Taylor', issue: 'ARKE-42' };
  const tasks = [{ id: 't1', source: 'jira', remoteId: 'c:ARKE-42', labels: ['synapse-agent-sam'] }];
  const sessions = [{ id: 'wrong', status: 'exited', name: 'Sam Taylor · old' }, { id: 'live', status: 'running', taskId: 't1' }];
  assert.equal(sessionForAgent(agent, sessions, tasks).id, 'live');
});

test('lifecycle is derived from runtime evidence rather than a manual demo counter', () => {
  const base = lifecycleFromRuntime({ prd: true, spec: true, tasks: [{ status: 'ready' }] });
  assert.equal(base.stage, 3);
  assert.equal(base.items[2][1], '1 task');
  const release = lifecycleFromRuntime({ prd: true, spec: true, tasks: [{ status: 'done' }], git: { repository: true, files: [] } });
  assert.equal(release.stage, 5);
  assert.equal(release.items[5][1], 'ready');
});
