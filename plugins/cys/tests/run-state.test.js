import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addSubmodule } from './fixtures/submodule.js';
import { appendLedgerLines, recordTask, startRun, writeStateFile } from '../src/run-state.js';

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'run-state.js');

function makeRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'run-state-'));
  const git = (...args) => execFileSync('git', [
    '-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args,
  ], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feat/x');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  mkdirSync(path.join(dir, '.cys'));
  return { dir, git };
}

function commitTask({ git }, id, { merge = true } = {}) {
  git('switch', '-q', '-c', `task-${id}`);
  git('commit', '-q', '--allow-empty', '-m', `work ${id}`);
  const headSha = git('rev-parse', 'HEAD');
  git('switch', '-q', 'feat/x');
  if (merge) git('merge', '-q', '--no-ff', '-m', `Merge branch 'task-${id}'`, `task-${id}`);
  return headSha;
}

const statePath = (dir) => path.join(dir, '.cys', 'state.json');
const stateOf = (dir) => JSON.parse(readFileSync(statePath(dir), 'utf8'));
const ledgerOf = (dir) => readFileSync(path.join(dir, '.cys', 'progress.md'), 'utf8').trimEnd().split('\n');
const run = (...args) => {
  const { status, stdout, stderr } = spawnSync('node', [cli, ...args], { encoding: 'utf8' });
  return { status, stderr, json: status === 0 ? JSON.parse(stdout) : null };
};
const writeJson = (dir, name, value) => {
  const file = path.join(dir, '.cys', name);
  writeFileSync(file, JSON.stringify(value));
  return file;
};
const inputOf = (dir, extra = {}) => ({
  planPath: '/p/plan.md', repoPath: dir, integrationBranch: 'feat/x',
  agents: { byTask: { 1: 'some-dev', 2: null }, reviewer: 'some-reviewer' },
  taskIds: [1, 2, 3], parallelWidth: 3, maxConcurrency: null, ...extra,
});
const start = (dir, extra, ...flags) => run('start', writeJson(dir, 'run-start.json', inputOf(dir, extra)), ...flags);
const doneRecord = (id, headSha, extra = {}) => ({
  taskId: id, status: 'done', branch: `task-${id}`, headSha, startedAt: '10:00:00', ledgerLines: [],
  completion: { before: `Task ${id}: complete (implemented by some-dev in 1m00s`, after: ', review clean)' }, ...extra,
});
const record = (dir, value, ...flags) => run('record', dir, writeJson(dir, `task-${value.taskId}-record.json`, value), ...flags);

test('start writes every task as pending, the base commit and the Run started line', () => {
  const { dir, git } = makeRepo();
  const { status, json } = start(dir);
  assert.equal(status, 0);
  const base = git('rev-parse', 'feat/x');
  assert.deepEqual(json, { started: true, baseSha: base });
  const state = stateOf(dir);
  assert.equal(state.baseSha, base);
  assert.match(state.updatedAt, /^\d{2}:\d{2}:\d{2}$/);
  assert.deepEqual(state.tasks, { 1: { status: 'pending' }, 2: { status: 'pending' }, 3: { status: 'pending' } });
  assert.deepEqual(state.agents, inputOf(dir).agents);
  assert.deepEqual(ledgerOf(dir), [
    'Run started: 3 task(s) from /p/plan.md into feat/x (parallel width 3, agents: 1 of 3 tasks, reviewer some-reviewer)',
  ]);
});

test('start without agents stores null, says generic, and names the cap when there is one', () => {
  const { dir } = makeRepo();
  start(dir, { agents: undefined, maxConcurrency: 2 });
  assert.equal(stateOf(dir).agents, null);
  assert.match(ledgerOf(dir)[0], /\(parallel width 3, capped at 2, agents: 0 of 3 tasks, reviewer generic\)$/);
});

test('start refuses to overwrite a state, and --resume refuses to run without one', () => {
  const { dir } = makeRepo();
  const resumed = start(dir, {}, '--resume');
  assert.notEqual(resumed.status, 0);
  assert.match(resumed.stderr, /state\.json does not exist/);
  assert.equal(start(dir).status, 0);
  const again = start(dir);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /state\.json already exists/);
});

test('start fails, and writes nothing, when the integration branch does not exist', () => {
  const { dir } = makeRepo();
  assert.notEqual(start(dir, { integrationBranch: 'nope' }).status, 0);
  assert.deepEqual(readdirSync(path.join(dir, '.cys')), ['run-start.json']);
});

test('two cuts in a row: --resume keeps the base commit and the done tasks, and resets the rest', () => {
  const repo = makeRepo();
  const base = start(repo.dir).json.baseSha;
  const sha = commitTask(repo, 1);
  record(repo.dir, doneRecord(1, sha));
  record(repo.dir, { taskId: 2, status: 'failed', reason: 'boom', ledgerLines: ['Task 2: FAILED — boom'] });
  for (let i = 0; i < 2; i += 1) {
    const resumed = start(repo.dir, { agents: { byTask: { 2: 'other-dev' }, reviewer: null } }, '--resume');
    assert.equal(resumed.status, 0);
    const state = stateOf(repo.dir);
    assert.equal(state.baseSha, base);
    assert.equal(state.tasks[1].status, 'done');
    assert.equal(state.tasks[1].headSha, sha);
    assert.deepEqual([state.tasks[2], state.tasks[3]], [{ status: 'pending', previousFailure: 'boom' }, { status: 'pending' }]);
    assert.deepEqual(state.agents, { byTask: { 2: 'other-dev' }, reviewer: null });
  }
  assert.match(ledgerOf(repo.dir).at(-1), /^Run started: 2 task\(s\).*agents: 1 of 2 tasks, reviewer generic/);
});

test('--resume of a state without baseSha leaves it out, and rejects another integration branch', () => {
  const { dir, git } = makeRepo();
  git('branch', 'feat/other');
  writeFileSync(statePath(dir), JSON.stringify({ integrationBranch: 'feat/x', tasks: { 1: { status: 'done' } } }));
  const other = start(dir, { integrationBranch: 'feat/other' }, '--resume');
  assert.notEqual(other.status, 0);
  assert.match(other.stderr, /into feat\/x, not feat\/other/);
  assert.equal(start(dir, {}, '--resume').status, 0);
  assert.ok(!('baseSha' in stateOf(dir)));
});

test('a written record is deleted, so a retry does not find an old one; a rejected record stays', () => {
  const { dir } = makeRepo();
  start(dir);
  const recordPath = path.join(dir, '.cys', 'task-1-record.json');
  const failed = { taskId: 1, status: 'failed', reason: 'x', ledgerLines: [] };
  assert.notEqual(record(dir, { ...failed, reason: '' }).status, 0);
  assert.ok(existsSync(recordPath));
  for (const changed of [true, false]) {
    assert.equal(record(dir, failed).json.changed, changed);
    assert.ok(!existsSync(recordPath));
  }
});

test('record done writes the state and the ledger, with the start-to-merge time', () => {
  const repo = makeRepo();
  start(repo.dir);
  const headSha = commitTask(repo, 1);
  const waiting = 'Task 1: agent some-dev unavailable, ran generic';
  const result = record(repo.dir, doneRecord(1, headSha, { ledgerLines: [waiting], concerns: 'port busy' }), '--merged-at', '10:02:00');
  assert.deepEqual(result.json, { recorded: true, changed: true });
  assert.deepEqual(stateOf(repo.dir).tasks[1], { status: 'done', branch: 'task-1', headSha, concerns: 'port busy' });
  assert.deepEqual(ledgerOf(repo.dir).slice(1), [
    waiting,
    'Task 1: complete (implemented by some-dev in 1m00s, 2m00s from start to merge at 10:02:00, review clean)',
  ]);
});

test('record done without a merge time leaves that part out', () => {
  const repo = makeRepo();
  start(repo.dir);
  record(repo.dir, doneRecord(1, commitTask(repo, 1)));
  assert.equal(ledgerOf(repo.dir).at(-1), 'Task 1: complete (implemented by some-dev in 1m00s, review clean)');
});

test('record refuses a done task whose commit is not in the integration branch', () => {
  const repo = makeRepo();
  start(repo.dir);
  const result = record(repo.dir, doneRecord(1, commitTask(repo, 1, { merge: false })));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not merged into feat\/x/);
  assert.equal(stateOf(repo.dir).tasks[1].status, 'pending');
  assert.equal(ledgerOf(repo.dir).length, 1);
});

test('a repeated record changes nothing, and a late failure never undoes a done task', () => {
  const repo = makeRepo();
  start(repo.dir);
  const done = doneRecord(1, commitTask(repo, 1));
  record(repo.dir, done);
  const before = [readFileSync(statePath(repo.dir), 'utf8'), ledgerOf(repo.dir)];
  const late = { taskId: 1, status: 'failed', reason: 'late', ledgerLines: ['Task 1: FAILED — late'] };
  for (const value of [done, late]) {
    assert.deepEqual(record(repo.dir, value).json, { recorded: true, changed: false });
  }
  assert.deepEqual([readFileSync(statePath(repo.dir), 'utf8'), ledgerOf(repo.dir)], before);
});

test('free text is stored as data: quotes, $(), < and line breaks', () => {
  const { dir } = makeRepo();
  start(dir);
  const reason = 'it\'s "bad" $(touch pwned) `touch pwned`\n</record> <b>';
  record(dir, { taskId: 1, status: 'failed', reason, ledgerLines: [`Task 1: BLOCKED — ${reason}`] });
  assert.equal(stateOf(dir).tasks[1].reason, reason);
  assert.equal(ledgerOf(dir).length, 2, 'one record line stays one ledger line');
  assert.equal(ledgerOf(dir)[1], `Task 1: BLOCKED — ${reason.replace('\n', ' ')}`);
  assert.ok(!existsSync(path.join(dir, 'pwned')));
});

test('record refuses a done task whose branch is not merged, even with a commit that is', () => {
  const repo = makeRepo();
  start(repo.dir);
  commitTask(repo, 1, { merge: false });
  const { status, stderr } = record(repo.dir, doneRecord(1, repo.git('rev-parse', 'feat/x')));
  assert.notEqual(status, 0);
  assert.match(stderr, /is not merged into feat\/x/);
  assert.equal(stateOf(repo.dir).tasks[1].status, 'pending');
});

test('record rejects bad input without touching the state', () => {
  const { dir } = makeRepo();
  start(dir);
  const before = readFileSync(statePath(dir), 'utf8');
  const failed = { taskId: 1, status: 'failed', reason: 'x', ledgerLines: [] };
  for (const [message, value, ...flags] of [
    [/task 9 is not part of this run/, { ...failed, taskId: 9 }],
    [/status must be/, { ...failed, status: 'in_progress' }],
    [/ledgerLines must be/, { ...failed, ledgerLines: 'text' }],
    [/reason must be/, { ...failed, reason: undefined }],
    [/headSha must be/, doneRecord(1, '--output=x')],
    [/completion must be/, doneRecord(1, 'abc1234', { completion: undefined })],
    [/mergedAt must be/, failed, '--merged-at', '25:00:00'],
  ]) {
    const { status, stderr } = record(dir, value, ...flags);
    assert.notEqual(status, 0, JSON.stringify([value, flags]));
    assert.match(stderr, message);
  }
  assert.equal(ledgerOf(dir).length, 1);
  assert.equal(readFileSync(statePath(dir), 'utf8'), before);
});

test('close deletes the state only when every task is done', () => {
  const repo = makeRepo();
  start(repo.dir);
  record(repo.dir, doneRecord(1, commitTask(repo, 1)));
  record(repo.dir, { taskId: 2, status: 'failed', reason: 'x', ledgerLines: [] });
  assert.deepEqual(run('close', repo.dir).json, { closed: false, left: [2, 3] });
  assert.ok(existsSync(statePath(repo.dir)));
  for (const id of [2, 3]) record(repo.dir, doneRecord(id, commitTask(repo, id)));
  assert.deepEqual(run('close', repo.dir).json, { closed: true, left: [] });
  assert.ok(!existsSync(statePath(repo.dir)));
  assert.deepEqual(run('close', repo.dir).json, { closed: true, left: [] }, 'a missing state is a success');
});

test('no temporary file is left in .cys/', () => {
  const { dir } = makeRepo();
  start(dir);
  assert.deepEqual(readdirSync(path.join(dir, '.cys')).sort(), ['progress.md', 'run-start.json', 'state.json']);
});

test('an unknown command or missing arguments print the usage and fail', () => {
  for (const args of [
    [], ['nope'], ['start'], ['record', '/repo'], ['close', '/repo', '--resume'], ['record', '/repo', 'r.json', '--merged-at'],
  ]) {
    const { status, stderr } = run(...args);
    assert.notEqual(status, 0);
    assert.match(stderr, /Usage: node bin\/run-state\.js/);
  }
});

test('an error is one message on stderr, without a stack trace', () => {
  const { dir } = makeRepo();
  const file = path.join(dir, '.cys', 'run-start.json');
  writeFileSync(file, '{ not json');
  const { status, stderr } = run('start', file);
  assert.equal(status, 1);
  assert.ok(stderr.includes(file));
  assert.doesNotMatch(stderr, /\n\s+at /);
});

test('a repeated failure adds no second ledger line', () => {
  const { dir } = makeRepo();
  start(dir);
  const failed = { taskId: 1, status: 'failed', reason: 'x', ledgerLines: ['Task 1: FAILED — x'] };
  assert.equal(record(dir, failed).json.changed, true);
  assert.equal(record(dir, failed).json.changed, false);
  assert.equal(ledgerOf(dir).length, 2);
});

test('when the ledger cannot be written, the task stays unrecorded so a retry can write both', () => {
  const { dir } = makeRepo();
  startRun(inputOf(dir), { now: '10:00:00' });
  const before = readFileSync(statePath(dir), 'utf8');
  rmSync(path.join(dir, '.cys', 'progress.md'));
  mkdirSync(path.join(dir, '.cys', 'progress.md'));
  assert.throws(() => recordTask(dir, { taskId: 1, status: 'failed', reason: 'x', ledgerLines: ['line'] }));
  assert.equal(readFileSync(statePath(dir), 'utf8'), before);
});

test('writeStateFile replaces the file instead of rewriting it, so a cut never leaves half a state', () => {
  const { dir } = makeRepo();
  const previous = path.join(dir, 'previous.json');
  writeStateFile(statePath(dir), { version: 1 });
  linkSync(statePath(dir), previous);
  writeStateFile(statePath(dir), { version: 2 });
  assert.deepEqual(JSON.parse(readFileSync(previous, 'utf8')), { version: 1 });
  assert.deepEqual(stateOf(dir), { version: 2 });
});

test('appendLedgerLines creates .cys/, keeps plain spaces, and never joins an unfinished last line', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'run-state-'));
  appendLedgerLines(dir, ['a  b \r\n\n  c']);
  assert.deepEqual(ledgerOf(dir), ['a  b c']);
  writeFileSync(path.join(dir, '.cys', 'progress.md'), 'cut');
  appendLedgerLines(dir, ['next']);
  assert.deepEqual(ledgerOf(dir), ['cut', 'next']);
});

test('the time given as now is the one stored', () => {
  const { dir } = makeRepo();
  startRun(inputOf(dir), { now: '01:02:03' });
  assert.equal(stateOf(dir).updatedAt, '01:02:03');
  recordTask(dir, { taskId: 1, status: 'failed', reason: 'x', ledgerLines: [] }, { now: '04:05:06' });
  assert.equal(stateOf(dir).updatedAt, '04:05:06');
});

function makeLightRepo() {
  const repo = makeRepo();
  // As in a real run, where the commands make sure that git ignores it.
  writeFileSync(path.join(repo.dir, '.git', 'info', 'exclude'), '.cys/\n');
  return repo;
}
const startLight = (dir, ...flags) => start(dir, { mode: 'light', agents: null }, ...flags);
const lightDone = (id, extra = {}) => ({ taskId: id, status: 'done', ...extra });
const commit = ({ git }, message) => git('commit', '-q', '--allow-empty', '-m', message);

test('light: start stores the mode and the checkpoint, and accepts old task branches', () => {
  const { dir, git } = makeLightRepo();
  git('branch', 'task-1');
  const tip = git('rev-parse', 'HEAD');
  assert.equal(startLight(dir).status, 0);
  const { mode, checkpointSha, baseSha } = stateOf(dir);
  assert.deepEqual([mode, checkpointSha, baseSha], ['light', tip, tip]);
  assert.deepEqual(ledgerOf(dir), ['Run started in light mode: 3 task(s) from /p/plan.md into feat/x']);
});

test('parallel: start stores the mode and no checkpoint, and an unknown mode is rejected', () => {
  const { dir } = makeRepo();
  const { status, stderr } = start(dir, { mode: 'turbo' });
  assert.notEqual(status, 0);
  assert.match(stderr, /mode must be "light" or "parallel"/);
  assert.equal(existsSync(statePath(dir)), false);
  start(dir);
  assert.equal(stateOf(dir).mode, 'parallel');
  assert.equal('checkpointSha' in stateOf(dir), false);
});

test('light: record takes the commit from the branch tip and moves the checkpoint', () => {
  const repo = makeLightRepo();
  const { dir, git } = repo;
  startLight(dir);
  const from = stateOf(dir).checkpointSha.slice(0, 7);
  commit(repo, 'work');
  const tip = git('rev-parse', 'HEAD');
  assert.equal(record(dir, lightDone(1, { concerns: 'slow query' })).status, 0);
  const state = stateOf(dir);
  assert.deepEqual(state.tasks[1], { status: 'done', headSha: tip, concerns: 'slow query' });
  assert.equal(state.checkpointSha, tip);
  assert.equal(ledgerOf(dir).at(-1), `Task 1: complete (light mode, commits ${from}..${tip.slice(0, 7)})`);
});

test('light: a done task without new commits is accepted, and the ledger says so', () => {
  const { dir } = makeLightRepo();
  startLight(dir);
  assert.equal(record(dir, lightDone(1)).status, 0);
  assert.equal(ledgerOf(dir).at(-1), 'Task 1: complete (light mode, no commits)');
});

for (const [what, breakIt, message] of [
  ['an untracked file', ({ dir }) => writeFileSync(path.join(dir, 'new.js'), 'x'), /uncommitted changes/],
  ['another branch', ({ git }) => git('switch', '-q', '-c', 'other'), /is not on feat\/x/],
  ['a rewritten branch', ({ git }) => git('commit', '-q', '--amend', '--allow-empty', '-m', 'rewritten'), /no longer contains/],
]) {
  test(`light: record refuses a done task with ${what}, and writes nothing`, () => {
    const repo = makeLightRepo();
    startLight(repo.dir);
    const before = readFileSync(statePath(repo.dir), 'utf8');
    breakIt(repo);
    const { status, stderr } = record(repo.dir, lightDone(1));
    assert.notEqual(status, 0);
    assert.match(stderr, message);
    assert.equal(readFileSync(statePath(repo.dir), 'utf8'), before);
    assert.equal(ledgerOf(repo.dir).length, 1);
  });
}

test('light: a failed task keeps the checkpoint, even with a dirty tree', () => {
  const repo = makeLightRepo();
  const { dir } = repo;
  startLight(dir);
  const { checkpointSha } = stateOf(dir);
  commit(repo, 'half');
  writeFileSync(path.join(dir, 'half.js'), 'x');
  assert.equal(record(dir, { taskId: 1, status: 'failed', reason: 'no database' }).status, 0);
  assert.deepEqual(stateOf(dir).tasks[1], { status: 'failed', reason: 'no database' });
  assert.equal(stateOf(dir).checkpointSha, checkpointSha);
  assert.equal(ledgerOf(dir).at(-1), 'Task 1: FAILED — no database');
});

test('light: a repeated done record changes nothing, even with a dirty tree', () => {
  const repo = makeLightRepo();
  startLight(repo.dir);
  record(repo.dir, lightDone(1));
  commit(repo, 'work of task 2');
  writeFileSync(path.join(repo.dir, 'half.js'), 'x');
  const before = readFileSync(statePath(repo.dir), 'utf8');
  assert.deepEqual(record(repo.dir, lightDone(1)).json, { recorded: true, changed: false });
  assert.equal(readFileSync(statePath(repo.dir), 'utf8'), before);
});

test('light: --resume keeps the mode and the checkpoint', () => {
  const repo = makeLightRepo();
  startLight(repo.dir);
  commit(repo, 'work');
  record(repo.dir, lightDone(1));
  const { checkpointSha } = stateOf(repo.dir);
  commit(repo, 'half of task 2');
  assert.equal(startLight(repo.dir, '--resume').status, 0);
  const state = stateOf(repo.dir);
  assert.deepEqual([state.mode, state.checkpointSha, state.tasks[1].status], ['light', checkpointSha, 'done']);
});

test('--resume refuses the other mode in both directions, and an old state counts as parallel', () => {
  const light = makeLightRepo();
  startLight(light.dir);
  assert.match(start(light.dir, {}, '--resume').stderr, /started in light mode, not parallel/);
  const parallel = makeRepo();
  start(parallel.dir);
  const { mode, ...oldState } = stateOf(parallel.dir);
  writeFileSync(statePath(parallel.dir), JSON.stringify(oldState));
  assert.match(startLight(parallel.dir, '--resume').stderr, /started in parallel mode, not light/);
  assert.equal(start(parallel.dir, {}, '--resume').status, 0);
});

test('light: a new run deletes the review of an earlier one, and --resume keeps it', () => {
  const { dir } = makeLightRepo();
  const review = path.join(dir, '.cys', 'light-review.md');
  writeFileSync(review, 'old');
  startLight(dir);
  assert.equal(existsSync(review), false);
  writeFileSync(review, 'findings');
  startLight(dir, '--resume');
  assert.equal(readFileSync(review, 'utf8'), 'findings');
});

test('light: close deletes the state only when every task is done', () => {
  const { dir } = makeLightRepo();
  start(dir, { mode: 'light', taskIds: [1] });
  assert.deepEqual(run('close', dir).json, { closed: false, left: [1] });
  record(dir, lightDone(1));
  assert.deepEqual(run('close', dir).json, { closed: true, left: [] });
});

test('light: close refuses while there are uncommitted changes, and keeps the state', () => {
  const { dir } = makeLightRepo();
  start(dir, { mode: 'light', taskIds: [1] });
  record(dir, lightDone(1));
  writeFileSync(path.join(dir, 'fix.js'), 'x');
  const { status, stderr } = run('close', dir);
  assert.notEqual(status, 0);
  assert.match(stderr, /uncommitted changes: "fix\.js"/);
  assert.equal(existsSync(statePath(dir)), true);
  rmSync(path.join(dir, 'fix.js'));
  assert.equal(run('close', dir).json.closed, true);
});

test('light: a run that starts over can keep the base of the old one, so its commits are reviewed', () => {
  const repo = makeLightRepo();
  const { dir, git } = repo;
  const oldBase = git('rev-parse', 'HEAD');
  commit(repo, 'work of the old run');
  const tip = git('rev-parse', 'HEAD');
  assert.equal(start(dir, { mode: 'light', baseSha: oldBase }).status, 0);
  assert.deepEqual([stateOf(dir).baseSha, stateOf(dir).checkpointSha], [oldBase, tip]);
});

test('start rejects a base that is not in the branch, that is not a hash, or in parallel mode', () => {
  const { dir, git } = makeLightRepo();
  const base = git('rev-parse', 'HEAD');
  git('commit', '-q', '--amend', '--allow-empty', '-m', 'rewritten');
  for (const [extra, message] of [
    [{ mode: 'light', baseSha: base }, /does not contain/],
    [{ mode: 'light', baseSha: '--all' }, /baseSha must be a full commit hash/],
    [{ baseSha: git('rev-parse', 'HEAD') }, /baseSha is only for light mode/],
  ]) {
    const { status, stderr } = start(dir, extra);
    assert.notEqual(status, 0);
    assert.match(stderr, message);
    assert.equal(existsSync(statePath(dir)), false);
  }
});

test('light: a submodule that git status ignores does not block a task', () => {
  const { dir, git } = makeLightRepo();
  addSubmodule(dir, 'lib');
  git('config', 'submodule.lib.ignore', 'all');
  startLight(dir);
  writeFileSync(path.join(dir, 'lib', 'a.js'), 'changed');
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(record(dir, lightDone(1)).status, 0);
});

test('light: a new file inside a submodule blocks the record, as git status shows it', () => {
  const { dir } = makeLightRepo();
  addSubmodule(dir, 'lib');
  startLight(dir);
  writeFileSync(path.join(dir, 'lib', 'new.js'), 'x');
  assert.match(record(dir, lightDone(1)).stderr, /uncommitted changes: "lib"/);
});

const TASK_FILES = ['task-1-report.md', 'task-1-tests.log', 'task-1-record.json'];
const OTHER_FILES = ['task-9-report.md', 'pending.md'];
const leftOf = (dir) => [...TASK_FILES, ...OTHER_FILES].filter((name) => existsSync(path.join(dir, '.cys', name)));
function leaveOldFiles(dir) {
  for (const name of [...TASK_FILES, ...OTHER_FILES]) writeFileSync(path.join(dir, '.cys', name), 'old');
}

for (const [mode, startRunOf] of [['parallel', (dir, ...flags) => start(dir, {}, ...flags)], ['light', startLight]]) {
  test(`${mode}: a new run deletes what an earlier plan left for its tasks, and --resume keeps it`, () => {
    const { dir } = makeLightRepo();
    leaveOldFiles(dir);
    assert.equal(startRunOf(dir).status, 0);
    assert.deepEqual(leftOf(dir), OTHER_FILES);
    leaveOldFiles(dir);
    assert.equal(startRunOf(dir, '--resume').status, 0);
    assert.deepEqual(leftOf(dir), [...TASK_FILES, ...OTHER_FILES]);
  });
}

test('a start that is refused deletes nothing', () => {
  const { dir, git } = makeLightRepo();
  leaveOldFiles(dir);
  git('branch', 'task-1');
  assert.notEqual(start(dir).status, 0);
  assert.deepEqual(leftOf(dir), [...TASK_FILES, ...OTHER_FILES]);
  git('branch', '-D', 'task-1');
  start(dir);
  leaveOldFiles(dir);
  assert.match(start(dir).stderr, /already exists/);
  assert.deepEqual(leftOf(dir), [...TASK_FILES, ...OTHER_FILES]);
});

test('the report of an earlier plan is not listed for the task that depends on it', () => {
  const { dir } = makeLightRepo();
  const plan = path.join(dir, 'plan.md');
  const task = (id, consumes, produces) =>
    `### Task ${id}: T${id}\n\n**Files:**\n- Create: \`${id}.js\`\n\n**Interfaces:**\n- Consumes: ${consumes}\n- Produces: ${produces}\n`;
  writeFileSync(plan, `# P\n\n${task(1, 'None', '`one()`')}\n${task(2, '`one()`', 'None')}`);
  const reportsFor2 = () => {
    execFileSync('node', [path.join(path.dirname(cli), 'task-brief.js'), plan, '2', path.join(dir, '.cys')]);
    return readFileSync(path.join(dir, '.cys', 'task-2-deps.md'), 'utf8');
  };
  leaveOldFiles(dir);
  start(dir, { planPath: plan, taskIds: [1, 2] });
  assert.match(reportsFor2(), /Task 1: report not found/);
  leaveOldFiles(dir);
  start(dir, { planPath: plan, taskIds: [1, 2] }, '--resume');
  assert.match(reportsFor2(), /Task 1: .*task-1-report\.md/);
});
