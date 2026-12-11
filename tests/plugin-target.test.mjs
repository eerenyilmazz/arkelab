import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const require = createRequire(import.meta.url);
const plugins = require('../electron/plugin-catalog.cjs');
const manifest = { schema: 1, id: 'extra-rules', name: 'Extra rules', author: 'burak', type: 'doc', summary: 'An extra checklist for the role.', pros: 'Added without changing the role record.', cons: 'Each user must turn it on separately.', file: 'ek.md', trigger: 'Read when the data pipeline changes', target: { kind: 'role', id: 'frontend-developer' } };
const validate = value => plugins.validate(value, 'burak', 'extra-rules', () => '# Ek');

test('a plugin can target a role, template or add-on without changing that record', () => {
  const entry = validate(manifest);
  assert.deepEqual(entry.target, { kind: 'role', id: 'frontend-developer' });
  assert.match(entry.rule, /^\[role: frontend-developer\]/);
  assert.equal(entry.defaultState, 'off');
  assert.throws(() => validate({ ...manifest, target: { kind: 'project', id: 'x' } }), /target/);
  assert.throws(() => validate({ ...manifest, target: { kind: 'role', id: 'x', extra: 1 } }), /target/);
  assert.throws(() => validate({ ...manifest, type: 'hook', runs: 'x'.repeat(30), hook: { event: 'Stop', command: 'echo ok' } }), /target/);
});

test('the description, pros, cons and trigger stay mandatory for targeted plugins', () => {
  for (const key of ['summary', 'pros', 'cons', 'trigger']) {
    const { [key]: removed, ...rest } = manifest;
    assert.throws(() => validate(rest), /characters|Trigger|Rule/);
  }
});
