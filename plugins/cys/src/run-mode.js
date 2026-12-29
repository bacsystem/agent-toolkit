const MIN_PARALLEL_TASKS = 5;
const MIN_PARALLEL_WIDTH = 2;

// New tokens (input, cache write and output) of a whole run, divided by its tasks. Parallel: real
// runs of 1 and 9 tasks. Light: a trial with 3 small tasks, so a run with larger ones uses more.
const TOKENS_PER_TASK = { light: 40_000, parallel: 200_000 };

function chooseMode(taskCount, parallelWidth) {
  const count = `${taskCount} task${taskCount === 1 ? '' : 's'}`;
  if (taskCount < MIN_PARALLEL_TASKS) {
    return { mode: 'light', reason: `${count}: parallel pays off from ${MIN_PARALLEL_TASKS} tasks` };
  }
  if (parallelWidth < MIN_PARALLEL_WIDTH) {
    return { mode: 'light', reason: `${count}, but no two can run at the same time` };
  }
  return { mode: 'parallel', reason: `${count}, up to ${parallelWidth} at the same time` };
}

/** The mode that suits a plan, why, and roughly how many tokens each mode would use. */
export function recommendMode({ taskCount, parallelWidth }) {
  const estimatedTokens = Object.fromEntries(
    Object.entries(TOKENS_PER_TASK).map(([mode, tokens]) => [mode, tokens * taskCount])
  );
  return { ...chooseMode(taskCount, parallelWidth), estimatedTokens };
}
