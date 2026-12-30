import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { branchRef, git } from './git.js';
import { assertAllCommitted, assertGivenBase, doneLine, finishedTaskSha, isLight, MODES, modeOf } from './light-run.js';
import { findTaskBranches } from './preflight.js';
import { formatDuration, hhmmssToSeconds } from './time.js';

const SHA_RE = /^[0-9a-f]{7,64}$/;

export const statePathOf = (repoPath) => path.join(repoPath, '.cys', 'state.json');
const ledgerPathOf = (repoPath) => path.join(repoPath, '.cys', 'progress.md');
const lightReviewPathOf = (repoPath) => path.join(repoPath, '.cys', 'light-review.md');

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isTaskId = (value) => Number.isInteger(value) && value > 0;

function assertField(isValid, name, expectation, value) {
  if (!isValid) throw new Error(`${name} must be ${expectation}, got ${JSON.stringify(value)}`);
}

export function localTime() {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

function resolveBranch(repoPath, branch) {
  try {
    return git(repoPath, 'rev-parse', '--verify', `${branchRef(branch)}^{commit}`);
  } catch (error) {
    throw new Error(`cannot resolve integration branch "${branch}" in ${repoPath}: ${error.stderr?.trim() || error.message}`);
  }
}

export function assertMerged(repoPath, headSha, branch) {
  try {
    git(repoPath, 'merge-base', '--is-ancestor', headSha, branchRef(branch));
  } catch (error) {
    // Exit code 1 is git's "no"; anything else means that git could not answer.
    if (error.status === 1) throw new Error(`commit ${headSha} is not merged into ${branch}`);
    throw new Error(`cannot check whether ${headSha} is merged into ${branch}: ${error.stderr?.trim() || error.message}`);
  }
}

export function readState(repoPath) {
  const filePath = statePathOf(repoPath);
  if (!existsSync(filePath)) throw new Error(`${filePath} does not exist: no run was started`);
  let state;
  try {
    state = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read ${filePath}: ${error.message}`);
  }
  assertField(isObject(state?.tasks), `"tasks" in ${filePath}`, 'an object', state?.tasks);
  return state;
}

export function writeStateFile(filePath, state) {
  // Same folder, so the rename is atomic: a cut leaves the old state or the new one.
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    writeFileSync(temporaryPath, `${JSON.stringify(state, null, 2)}\n`);
    renameSync(temporaryPath, filePath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
}

export function appendLedgerLines(repoPath, lines) {
  if (lines.length === 0) return;
  const ledgerPath = ledgerPathOf(repoPath);
  mkdirSync(path.dirname(ledgerPath), { recursive: true });
  // Earlier versions let agents write this file, so its last line may have no line break.
  const isLastLineOpen = existsSync(ledgerPath) && /[^\n]$/.test(readFileSync(ledgerPath, 'utf8'));
  const text = lines.map((line) => `${line.replace(/\s*[\r\n\u2028\u2029]\s*/g, ' ')}\n`).join('');
  appendFileSync(ledgerPath, isLastLineOpen ? `\n${text}` : text);
}

function assertRunInput(input) {
  assertField(isObject(input), 'the run input', 'an object', input);
  for (const name of ['planPath', 'repoPath', 'integrationBranch']) {
    assertField(isText(input[name]), name, 'a non-empty string', input[name]);
  }
  const { taskIds, parallelWidth, maxConcurrency, agents } = input;
  assertField(MODES.includes(modeOf(input)), 'mode', '"light" or "parallel"', input.mode);
  assertField(Array.isArray(taskIds) && taskIds.length > 0 && taskIds.every(isTaskId), 'taskIds', 'a non-empty array of positive integers', taskIds);
  assertField(isTaskId(parallelWidth), 'parallelWidth', 'a positive integer', parallelWidth);
  assertField((maxConcurrency ?? null) === null || isTaskId(maxConcurrency), 'maxConcurrency', 'a positive integer or null', maxConcurrency);
  assertField((agents ?? null) === null || isObject(agents.byTask), 'agents', 'null or { byTask, reviewer }', agents);
}

function runStartedLine(input, pendingIds) {
  const { planPath, integrationBranch, agents, parallelWidth, maxConcurrency } = input;
  const work = `${pendingIds.length} task(s) from ${planPath} into ${integrationBranch}`;
  if (isLight(input)) return `Run started in light mode: ${work}`;
  const assignedCount = pendingIds.filter((id) => agents?.byTask[id]).length;
  const cap = maxConcurrency ? `, capped at ${maxConcurrency}` : '';
  return `Run started: ${work} ` +
    `(parallel width ${parallelWidth}${cap}, agents: ${assignedCount} of ${pendingIds.length} tasks, reviewer ${agents?.reviewer ?? 'generic'})`;
}

function readResumableState(input) {
  const { repoPath, integrationBranch } = input;
  const state = readState(repoPath);
  if (state.integrationBranch !== integrationBranch) {
    throw new Error(`the run to resume merges into ${state.integrationBranch}, not ${integrationBranch}`);
  }
  // Parallel to light would ignore unmerged task branches; light to parallel, commits that nobody reviewed.
  if (modeOf(state) !== modeOf(input)) {
    throw new Error(`the run to resume started in ${modeOf(state)} mode, not ${modeOf(input)}`);
  }
  return state;
}

// The reason of a failed attempt outlives the reset, for the agent that retries the task. It
// also outlives a second cut, when the task is still pending.
function pendingEntryOf({ status, reason, previousFailure } = {}) {
  const failure = status === 'failed' ? reason : previousFailure;
  return failure === undefined ? { status: 'pending' } : { status: 'pending', previousFailure: failure };
}

// A task whose branch already exists would reuse the commits of another run.
function assertNoTaskBranches(repoPath, taskIds) {
  const names = findTaskBranches(repoPath, taskIds).map(({ branch }) => branch);
  if (names.length === 0) return;
  throw new Error(`task branches from an earlier run already exist in ${repoPath}: ${names.join(', ')}. Delete or rename them first`);
}

// The findings, reports and logs of an earlier run would pass for those of this one.
function deleteEarlierResults(repoPath, taskIds) {
  const taskFiles = taskIds.flatMap((id) => ['report.md', 'tests.log', 'record.json'].map((name) => `task-${id}-${name}`));
  const paths = [lightReviewPathOf(repoPath), ...taskFiles.map((name) => path.join(repoPath, '.cys', name))];
  paths.forEach((file) => rmSync(file, { force: true }));
}

export function startRun(input, { resume = false, now = localTime() } = {}) {
  assertRunInput(input);
  const { planPath, repoPath, integrationBranch, agents, taskIds } = input;
  const statePath = statePathOf(repoPath);
  if (!resume && existsSync(statePath)) {
    throw new Error(`${statePath} already exists: resume that run with --resume, or delete the file to start over`);
  }
  const branchTip = resolveBranch(repoPath, integrationBranch);
  if (!resume && !isLight(input)) assertNoTaskBranches(repoPath, taskIds);
  if (!resume && input.baseSha !== undefined) assertGivenBase(input);
  const previous = resume ? readResumableState(input) : { baseSha: input.baseSha ?? branchTip, checkpointSha: branchTip, tasks: {} };

  const isDone = (id) => previous.tasks[id]?.status === 'done';
  const pendingIds = taskIds.filter((id) => !isDone(id));
  const doneTasks = Object.fromEntries(Object.entries(previous.tasks).filter(([id]) => isDone(id)));
  const { baseSha } = previous; // Undefined in a state from 0.7.8 or earlier: today's tip is not where that run began.

  if (!resume) deleteEarlierResults(repoPath, taskIds);
  appendLedgerLines(repoPath, [runStartedLine(input, pendingIds)]);
  writeStateFile(statePath, {
    mode: modeOf(input),
    planPath,
    repoPath,
    integrationBranch,
    updatedAt: now,
    baseSha,
    checkpointSha: isLight(input) ? previous.checkpointSha : undefined,
    agents: agents ?? null,
    tasks: { ...Object.fromEntries(pendingIds.map((id) => [id, pendingEntryOf(previous.tasks[id])])), ...doneTasks },
  });
  return { started: true, baseSha };
}

function assertOutcome(record, tasks) {
  assertField(isObject(record), 'the record', 'an object', record);
  const { taskId, status, concerns, reason } = record;
  if (!isTaskId(taskId) || !Object.hasOwn(tasks, taskId)) {
    throw new Error(`task ${JSON.stringify(taskId)} is not part of this run`);
  }
  assertField(['done', 'failed'].includes(status), 'status', '"done" or "failed"', status);
  assertField(concerns === undefined || typeof concerns === 'string', 'concerns', 'a string when present', concerns);
  if (status === 'failed') assertField(isText(reason), 'reason', 'a non-empty string', reason);
}

function assertEngineRecord({ status, headSha, branch, ledgerLines, completion }) {
  assertField(Array.isArray(ledgerLines) && ledgerLines.every((line) => typeof line === 'string'), 'ledgerLines', 'an array of strings', ledgerLines);
  assertField(branch === undefined || typeof branch === 'string', 'branch', 'a string when present', branch);
  if (status === 'done' || headSha !== undefined) {
    assertField(typeof headSha === 'string' && SHA_RE.test(headSha), 'headSha', 'a commit hash of 7 to 64 hex digits', headSha);
  }
  if (status === 'failed') return;
  const hasCompletion = typeof completion?.before === 'string' && typeof completion?.after === 'string';
  assertField(hasCompletion, 'completion', '{ before, after } with two strings', completion);
}

function completionLine({ completion, startedAt }, mergedAt) {
  const merge = mergedAt ? `, ${formatDuration(startedAt, mergedAt)} from start to merge at ${mergedAt}` : '';
  return `${completion.before}${merge}${completion.after}`;
}

function stateEntryOf({ status, branch, headSha, concerns, reason }) {
  const fields = Object.entries({ status, branch, headSha, concerns, reason });
  return Object.fromEntries(fields.filter(([, value]) => value !== undefined));
}

// What a parallel run records: the engine sends the commit and the texts of the ledger.
function engineResult(repoPath, record, { integrationBranch }, mergedAt) {
  assertEngineRecord(record);
  if (record.status === 'failed') return { entry: stateEntryOf(record), lines: record.ledgerLines };
  // An agent reports headSha. The branch, if it is still there, has the last word.
  const branchTips = findTaskBranches(repoPath, [record.taskId]).map(({ headSha }) => headSha);
  [record.headSha, ...branchTips].forEach((sha) => assertMerged(repoPath, sha, integrationBranch));
  return { entry: stateEntryOf(record), lines: [...record.ledgerLines, completionLine(record, mergedAt)] };
}

// What a light run records: the session only says how the task ended, and git gives the rest.
function lightResult(repoPath, { taskId, status, concerns, reason }, state) {
  if (status === 'failed') {
    return { entry: stateEntryOf({ status, concerns, reason }), lines: [`Task ${taskId}: FAILED — ${reason}`] };
  }
  const headSha = finishedTaskSha(repoPath, state);
  return {
    entry: stateEntryOf({ status, headSha, concerns }),
    lines: [doneLine(taskId, state.checkpointSha, headSha)],
    checkpointSha: headSha,
  };
}

export function recordTask(repoPath, record, { mergedAt, now = localTime() } = {}) {
  const state = readState(repoPath);
  assertOutcome(record, state.tasks);
  assertField(mergedAt === undefined || hhmmssToSeconds(mergedAt) !== null, 'mergedAt', 'a time as HH:MM:SS', mergedAt);
  const unchanged = { recorded: true, changed: false };
  const previous = state.tasks[record.taskId];
  // In light mode the branch tip already belongs to a later task.
  if (isLight(state) && previous.status === 'done') return unchanged;

  const { entry, lines, checkpointSha = state.checkpointSha } = isLight(state)
    ? lightResult(repoPath, record, state)
    : engineResult(repoPath, record, state, mergedAt);
  // A merge is final: a late failure must not send a merged task to be implemented again.
  if (previous.status === 'done' || isDeepStrictEqual(previous, entry)) return unchanged;

  // Ledger first: a cut between the two writes can repeat a line, but never lose one.
  appendLedgerLines(repoPath, lines);
  writeStateFile(statePathOf(repoPath), {
    ...state,
    updatedAt: now,
    checkpointSha,
    tasks: { ...state.tasks, [record.taskId]: entry },
  });
  return { recorded: true, changed: true };
}

export function closeRun(repoPath) {
  const statePath = statePathOf(repoPath);
  if (!existsSync(statePath)) return { closed: true, left: [] };
  const state = readState(repoPath);
  const left = Object.entries(state.tasks)
    .filter(([, { status }]) => status !== 'done')
    .map(([id]) => Number(id));
  if (left.length > 0) return { closed: false, left };
  if (isLight(state)) assertAllCommitted(repoPath);
  rmSync(statePath);
  return { closed: true, left };
}
