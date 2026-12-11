import test from 'node:test';
import assert from 'node:assert/strict';
import { sendPmMessage } from '../src/project-pm.mjs';

test('The PM message is sent to the existing project PM terminal', async () => {
  const calls = [];
  const session = { id: 'pm-1', projectId: 'project-1', roleId: 'project-manager', status: 'running' };
  const result = await sendPmMessage({
    call: async (action, args) => { calls.push([action, args]); return true; },
    sessions: [session], projectId: 'project-1', message: 'Dispatch the work to the frontend role',
  });
  assert.equal(result, session);
  assert.deepEqual(calls.map(([action]) => action), ['terminal:write', 'terminal:write']);
  assert.match(calls[0][1].data, /Dispatch the work to the frontend role/);
  assert.equal(calls[1][1].data, '\r');
});

test('If writing to the PM terminal fails, it does not say the message was sent', async () => {
  const session = { id: 'pm-1', projectId: 'project-1', roleId: 'project-manager', status: 'running' };
  await assert.rejects(sendPmMessage({
    call: async () => null, sessions: [session], projectId: 'project-1', message: 'What is the status?',
  }), /[Cc]ould not write/);
});
