const MIN_PARALLEL_TASKS = 5;
const MIN_PARALLEL_WIDTH = 2;

// Measured in real runs, and almost the same for a small task as for a medium one.
// `null` means that nobody has measured that mode yet.
export const TOKENS_PER_TASK = { light: null, parallel: 200_000 };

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
    Object.entries(TOKENS_PER_TASK).map(([mode, tokens]) => [mode, tokens === null ? null : tokens * taskCount])
  );
  return { ...chooseMode(taskCount, parallelWidth), estimatedTokens };
}
