import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedFiles, lastActivity } from '../src/preflight.js';
import { addSubmodule } from './fixtures/submodule.js';

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'run-state.js');
const NOW = new Date('2026-12-28T20:00:00.000Z');
const MINUTE = 60_000;
const NO_RUN = { active: false, latestAt: null, ageSeconds: null, path: null };

// A repo with an old state.json of tasks 1 and 2, and a worktree for task 1.
function makeRun() {
  const dir = mkdtempSync(path.join(tmpdir(), 'activity-'));
  const git = (...args) => execFileSync('git', [
    '-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args,
  ], { encoding: 'utf8' });
  const touch = (name, minutesAgo, text = 'x') => {
    const file = path.join(dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    const time = new Date(NOW.getTime() - minutesAgo * MINUTE);
    utimesSync(file, time, time);
  };
  git('init', '-q', '-b', 'feat/x');
  touch('.gitignore', 600, '.cys/\n.worktrees/\nnode_modules/\n');
  touch('src/deep/a.js', 600);
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('worktree', 'add', '-q', '-b', 'task-1', path.join(dir, '.worktrees', 'task-1'));
  touch('.worktrees/task-1/.gitignore', 600, '.cys/\n.worktrees/\nnode_modules/\n');
  touch('.worktrees/task-1/src/deep/a.js', 600);
  touch('.cys/state.json', 600, JSON.stringify({ tasks: { 1: { status: 'pending' }, 2: { status: 'pending' } } }));
  return { dir, touch };
}
const activityOf = (dir) => lastActivity(dir, [1, 2], { now: NOW });

for (const [minutes, active] of [[0, true], [119, true], [120, false], [600, false]]) {
  test(`a change ${minutes} minutes old is ${active ? 'active' : 'not active'}`, () => {
    const { dir, touch } = makeRun();
    touch('.cys/task-1-report.md', minutes);
    const { active: actual, ageSeconds } = activityOf(dir);
    assert.equal(actual, active);
    assert.equal(ageSeconds, minutes * 60);
  });
}

test('it reports when and where the newest change was', () => {
  const { dir, touch } = makeRun();
  touch('.cys/progress.md', 30);
  touch('.cys/task-1-report.md', 45);
  assert.deepEqual(activityOf(dir), { active: true, latestAt: '2026-12-28T19:30:00.000Z', ageSeconds: 1800, path: '.cys/progress.md' });
});

test('the age is rounded down to whole seconds', () => {
  const { dir, touch } = makeRun();
  touch('.cys/progress.md', 1.99 / 60);
  assert.equal(activityOf(dir).ageSeconds, 1);
});

for (const [what, name] of [
  ['tracked file', 'src/deep/a.js'],
  ['new file', 'src/deep/new.js'],
  ['new file whose name starts with a space', ' new.js'],
]) {
  test(`a ${what} in the worktree of a task counts`, () => {
    const { dir, touch } = makeRun();
    touch(`.worktrees/task-1/${name}`, 5);
    assert.deepEqual([activityOf(dir).active, activityOf(dir).path], [true, `.worktrees/task-1/${name}`]);
  });
}

for (const name of [
  '.cys/pending.md',
  '.cys/run-start.json',
  '.cys/folder/a.md',
  '.worktrees/task-1/node_modules/x/index.js',
  '.worktrees/task-7/a.js',
]) {
  test(`a change in ${name} does not count`, () => {
    const { dir, touch } = makeRun();
    touch(name, 1);
    assert.deepEqual([activityOf(dir).active, activityOf(dir).path], [false, '.cys/state.json']);
  });
}

test('a new symbolic link does not count', () => {
  const { dir, touch } = makeRun();
  touch('target.md', 1);
  symlinkSync(path.join(dir, 'target.md'), path.join(dir, '.cys', 'link.md'));
  assert.equal(activityOf(dir).path, '.cys/state.json');
});

test('with no file that counts, there is no activity', () => {
  const { dir, touch } = makeRun();
  rmSync(path.join(dir, '.cys', 'state.json'));
  touch('.cys/pending.md', 1);
  assert.deepEqual(lastActivity(dir, [], { now: NOW }), NO_RUN);
});

test('a time in the future counts as active', () => {
  const { dir, touch } = makeRun();
  touch('.cys/task-1-report.md', -60);
  assert.equal(activityOf(dir).active, true);
});

test('the newest change is reported even when .cys/ is recent: a second check compares it with the first', () => {
  const { dir, touch } = makeRun();
  touch('.cys/task-1-report.md', 30);
  touch('.worktrees/task-1/src/deep/a.js', 20);
  assert.equal(activityOf(dir).ageSeconds, 20 * 60);
  touch('.worktrees/task-1/src/deep/a.js', 1);
  assert.deepEqual([activityOf(dir).ageSeconds, activityOf(dir).path], [60, '.worktrees/task-1/src/deep/a.js']);
});

test('a worktree counts when .worktrees is a link to another folder', () => {
  const { dir, touch } = makeRun();
  const elsewhere = path.join(mkdtempSync(path.join(tmpdir(), 'elsewhere-')), 'worktrees');
  execFileSync('git', ['-C', dir, 'worktree', 'remove', '--force', '.worktrees/task-1']);
  rmSync(path.join(dir, '.worktrees'), { recursive: true, force: true });
  mkdirSync(elsewhere);
  symlinkSync(elsewhere, path.join(dir, '.worktrees'));
  execFileSync('git', ['-C', dir, 'worktree', 'add', '-q', '.worktrees/task-1', 'task-1']);
  touch('.worktrees/task-1/.gitignore', 600); // The checkout has just written it.
  touch('.worktrees/task-1/src/deep/a.js', 5);
  assert.deepEqual([activityOf(dir).active, activityOf(dir).path], [true, '.worktrees/task-1/src/deep/a.js']);
});

test('a worktree counts when the repo path is written in another letter case', (t) => {
  const { dir, touch } = makeRun();
  const otherCase = path.join(path.dirname(dir), path.basename(dir).toUpperCase());
  if (!existsSync(otherCase)) return t.skip('this disk tells upper from lower case');
  touch('.worktrees/task-1/src/deep/a.js', 5);
  assert.equal(activityOf(otherCase).path, '.worktrees/task-1/src/deep/a.js');
});

test('a registered worktree whose folder is gone is skipped', () => {
  const { dir } = makeRun();
  renameSync(path.join(dir, '.worktrees', 'task-1'), path.join(dir, 'moved-away'));
  assert.deepEqual([activityOf(dir).active, activityOf(dir).path], [false, '.cys/state.json']);
});

test('an edit inside a submodule of the worktree counts', () => {
  const { dir, touch } = makeRun();
  addSubmodule(path.join(dir, '.worktrees', 'task-1'), 'lib');
  // Only the time: another content in .gitmodules would unregister the submodule.
  const old = new Date(NOW.getTime() - 600 * MINUTE);
  for (const name of ['.gitmodules', 'lib/a.js']) utimesSync(path.join(dir, '.worktrees', 'task-1', name), old, old);
  assert.equal(activityOf(dir).active, false);
  touch('.worktrees/task-1/lib/a.js', 5);
  assert.deepEqual([activityOf(dir).active, activityOf(dir).path], [true, '.worktrees/task-1/lib/a.js']);
});

test('with the same time, the file in .cys/ wins', () => {
  const { dir, touch } = makeRun();
  touch('.cys/state.json', 200);
  touch('.worktrees/task-1/src/deep/a.js', 200);
  assert.equal(activityOf(dir).path, '.cys/state.json');
});

test('a tracked file that was deleted, or whose folder is now a file, is skipped', () => {
  const { dir, touch } = makeRun();
  const folder = path.join(dir, '.worktrees/task-1/src/deep');
  rmSync(path.join(folder, 'a.js'));
  assert.equal(activityOf(dir).path, '.cys/state.json');
  rmSync(folder, { recursive: true });
  touch('.worktrees/task-1/src/deep', 5);
  assert.equal(activityOf(dir).path, '.worktrees/task-1/src/deep');
});

// A cloned repo can carry a folder that git takes for a repository, with a command in its config.
function plantRepo(dir, folder) {
  const planted = path.join(dir, folder);
  const marker = path.join(dir, 'executed');
  execFileSync('git', ['init', '-q', '--bare', planted]);
  const config = (key, value) => execFileSync('git', ['--git-dir', planted, 'config', key, value]);
  config('core.bare', 'false');
  config('core.worktree', planted);
  config('core.fsmonitor', `touch "${marker}"; false`);
  return marker;
}

for (const [what, folder, id] of [
  ['a folder that is not a worktree of the repo', '.worktrees/task-2', '2'],
  ['a task id that leaves .worktrees/', 'planted', '/../../planted'],
]) {
  test(`git never runs inside ${what}`, () => {
    const { dir } = makeRun();
    const marker = plantRepo(dir, folder);
    const { active } = lastActivity(dir, ['1', id], { now: NOW });
    assert.equal(existsSync(marker), false, 'the command of the planted config was executed');
    assert.equal(active, false);
  });
}

const run = (...args) => spawnSync('node', [cli, 'activity', ...args], { encoding: 'utf8' });

test('the activity command finds the live worktree of a task in the state, and changes nothing', () => {
  const { dir } = makeRun();
  const now = new Date();
  // Old for the real clock too, so the command has to read the worktrees.
  utimesSync(path.join(dir, '.cys', 'state.json'), new Date(0), new Date(0));
  utimesSync(path.join(dir, '.worktrees/task-1/src/deep/a.js'), now, now);
  const snapshot = () => ['.cys', '.git', '.git/worktrees/task-1'].flatMap((folder) => (
    readdirSync(path.join(dir, folder)).map((name) => [folder, name, statSync(path.join(dir, folder, name)).mtimeMs])
  ));
  const before = snapshot();
  const { status, stdout } = run(dir);
  assert.equal(status, 0);
  assert.equal(stdout.trim().split('\n').length, 1);
  const { active, path: activePath } = JSON.parse(stdout);
  assert.deepEqual([active, activePath], [true, '.worktrees/task-1/src/deep/a.js']);
  assert.deepEqual(snapshot(), before);
});

test('without a state there is no run', () => {
  const { dir, touch } = makeRun();
  rmSync(path.join(dir, '.cys', 'state.json'));
  touch('.cys/progress.md', 1);
  const { status, stdout } = run(dir);
  assert.equal(status, 0);
  assert.deepEqual(JSON.parse(stdout), NO_RUN);
});

test('an unreadable state is an error', () => {
  const { dir, touch } = makeRun();
  touch('.cys/state.json', 1, '{bad');
  const { status, stdout, stderr } = run(dir);
  assert.deepEqual([status, stdout], [1, '']);
  assert.match(stderr, /cannot read .*state\.json/);
});

test('the activity command takes exactly one argument', () => {
  for (const args of [[], ['a', 'b']]) {
    const { status, stderr } = run(...args);
    assert.equal(status, 1);
    assert.match(stderr, /run-state\.js activity <repo-path>/);
  }
});

// The same repo after its commit got old, with a state in the given mode.
function makeModeRun(mode, minutesSinceCommit = 600) {
  const { dir, touch } = makeRun();
  const date = new Date(NOW.getTime() - minutesSinceCommit * MINUTE).toISOString();
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false',
    'commit', '-q', '--amend', '-m', 'base'], { env: { ...process.env, GIT_COMMITTER_DATE: date } });
  const lightBranch = mode === 'light' ? 'feat/x' : null;
  return { dir, touch, activity: () => lastActivity(dir, [1, 2], { now: NOW, lightBranch }) };
}

for (const [what, file] of [['a modified', 'src/deep/a.js'], ['a new', ' new file.js']]) {
  test(`${what} file of the main tree counts in light mode only`, () => {
    for (const [mode, expected] of [['light', file], ['parallel', '.cys/state.json']]) {
      const { touch, activity } = makeModeRun(mode);
      touch(file, 5, 'changed');
      assert.equal(activity().path, expected);
      assert.equal(activity().active, mode === 'light');
    }
  });
}

for (const [what, file] of [['an edit', 'lib/a.js'], ['a new file', 'lib/new.js']]) {
  test(`light: ${what} inside a submodule counts, and names the file`, () => {
    const { dir, touch } = makeRun();
    addSubmodule(dir, 'lib');
    const activity = () => lastActivity(dir, [1, 2], { now: NOW, lightBranch: 'gone' });
    const old = new Date(NOW.getTime() - 600 * MINUTE);
    for (const name of ['.gitmodules', 'lib/a.js']) utimesSync(path.join(dir, name), old, old);
    assert.equal(activity().path, '.cys/state.json');
    touch(file, 5, 'changed');
    assert.deepEqual([activity().active, activity().path], [true, file]);
  });
}

test('light: an unchanged file of a changed submodule does not count', () => {
  const { dir, touch } = makeRun();
  addSubmodule(dir, 'lib');
  const activity = () => lastActivity(dir, [1], { now: NOW, lightBranch: 'gone' });
  utimesSync(path.join(dir, '.gitmodules'), new Date(0), new Date(0));
  touch('lib/new.js', 700);
  touch('lib/a.js', 5);
  assert.equal(activity().path, '.cys/state.json');
});

test('light: an edit inside a submodule of a submodule counts', () => {
  const { dir, touch } = makeRun();
  addSubmodule(dir, 'lib');
  addSubmodule(path.join(dir, 'lib'), 'deep');
  touch('lib/deep/a.js', 5, 'changed');
  assert.equal(lastActivity(dir, [1], { now: NOW, lightBranch: 'gone' }).path, 'lib/deep/a.js');
});

test('light: git never runs inside a changed folder that is not a repository of its own', () => {
  const { dir } = makeRun();
  addSubmodule(dir, 'lib');
  rmSync(path.join(dir, 'lib'), { recursive: true });
  const marker = plantRepo(dir, 'lib');
  // In the index the submodule now has another commit, so git reports the folder as changed.
  const head = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  execFileSync('git', ['-C', dir, 'update-index', '--cacheinfo', `160000,${head},lib`]);
  assert.ok(changedFiles(dir).includes('lib'));
  assert.equal(lastActivity(dir, [1], { now: NOW, lightBranch: 'gone' }).path, '.cys/state.json');
  assert.equal(existsSync(marker), false, 'the command of the planted config was executed');
});

test('light: a repository that the repo does not track is not looked into', () => {
  const { dir, touch } = makeRun();
  execFileSync('git', ['init', '-q', path.join(dir, 'nested')]);
  touch('nested/a.js', 5);
  assert.ok(changedFiles(dir).includes('nested/'));
  assert.equal(lastActivity(dir, [1], { now: NOW, lightBranch: 'gone' }).path, '.cys/state.json');
});

test('light: the date of the last commit of the branch counts', () => {
  const { active, path: where, ageSeconds } = makeModeRun('light', 30).activity();
  assert.deepEqual([active, where, ageSeconds], [true, 'refs/heads/feat/x', 1800]);
  assert.equal(makeModeRun('light', 300).activity().active, false);
});

test('light: ignored files and unchanged files do not count', () => {
  const { touch, activity } = makeModeRun('light');
  touch('node_modules/x.js', 1);
  touch('src/deep/a.js', 1);
  assert.equal(activity().active, false);
});

test('light: a branch that no longer exists is not an error', () => {
  const { dir } = makeModeRun('light');
  assert.equal(lastActivity(dir, [1], { now: NOW, lightBranch: 'gone' }).path, '.cys/state.json');
  assert.equal(lastActivity(dir, [1], { now: NOW, lightBranch: 'feat' }).path, '.cys/state.json', 'feat/x is another branch');
});

test('the activity command looks at the main tree when the state is light', () => {
  const { dir, touch } = makeRun();
  for (const [mode, expected] of [['light', 'src/deep/a.js'], [undefined, '.cys/state.json']]) {
    touch('.cys/state.json', 600, JSON.stringify({ mode, integrationBranch: 'gone', tasks: {} }));
    touch('src/deep/a.js', 5, 'changed');
    assert.equal(JSON.parse(run(dir).stdout).path, expected);
  }
});
