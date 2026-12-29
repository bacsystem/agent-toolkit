import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recommendMode } from '../src/run-mode.js';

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
    assert.deepEqual(actual.estimatedTokens, { light: taskCount * 40_000, parallel: taskCount * 200_000 });
  });
}
