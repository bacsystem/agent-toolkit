import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recommendMode, TOKENS_PER_TASK } from '../src/run-mode.js';

const CASES = [
  [1, 1, 'light', '1 task: parallel pays off from 5 tasks'],
  [4, 4, 'light', '4 tasks: parallel pays off from 5 tasks'],
  [5, 1, 'light', '5 tasks, but no two can run at the same time'],
  [5, 2, 'parallel', '5 tasks, up to 2 at the same time'],
];

for (const [taskCount, parallelWidth, mode, reason] of CASES) {
  test(`${taskCount} task(s) with width ${parallelWidth}: ${mode}`, () => {
    const actual = recommendMode({ taskCount, parallelWidth });
    assert.equal(actual.mode, mode);
    assert.equal(actual.reason, reason);
    assert.equal(actual.estimatedTokens.parallel, taskCount * 200_000);
  });
}

test('a mode without a measured cost has no estimate, never a zero', () => {
  const { estimatedTokens } = recommendMode({ taskCount: 3, parallelWidth: 1 });
  assert.equal(estimatedTokens.light, TOKENS_PER_TASK.light === null ? null : 3 * TOKENS_PER_TASK.light);
  assert.notEqual(estimatedTokens.light, 0);
});
