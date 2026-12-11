import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const board = require('../electron/task-board.cjs');

test('legacy board migration keeps task data and is idempotent', () => {
  const tasks = [{ id: 'a', title: 'Existing work', status: 'running' }];
  assert.equal(board.migrateTasks(tasks), true);
  assert.equal(tasks[0].status, 'in_progress');
  assert.equal(tasks[0].title, 'Existing work');
  assert.equal(board.migrateTasks(tasks), false);
});

test('board rejects unknown status and enforces review and completion checks', () => {
  assert.throws(() => board.buildTask('p', 'Work', { status: 'typo' }), /Invalid/);
  assert.throws(() => board.assertTransition('todo', 'done'), /Invalid/);
  board.assertTransition('in_test', 'done');
  assert.throws(() => board.assertDoDForDone({ testsPassed: false }, 'done'), /testsPassed/);
  assert.throws(() => board.assertDoDForDone({ humanReviewed: false }, 'done'), /humanReviewed/);
});

test('rejected task edits leave the complete task unchanged', () => {
  const task = board.buildTask('p', 'Work', { priority: 'low', roles: { developer: 'burak' } });
  const before = structuredClone(task);
  assert.throws(() => board.applyTaskUpdate(task, { priority: 'high', roles: { tester: 'ayaz' }, testsPassed: 'yes' }), /check/);
  assert.deepEqual(task, before);
  assert.throws(() => board.applyTaskUpdate(task, { priority: 'high', acceptance: 4 }), /text/);
  assert.deepEqual(task, before);
  board.applyTaskUpdate(task, { roles: { tester: 'ayaz' }, testsPassed: true });
  assert.equal(task.roles.developer, 'burak');
  assert.equal(task.roles.tester, 'ayaz');
  assert.equal(task.testsPassed, true);
});
