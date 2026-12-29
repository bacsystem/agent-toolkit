# cys Stale Task Branches and Live Runs — Implementation Plan

> **For agentic workers:** execute this plan with the
> parallel-plan-executor Workflow (cys:run / the /cys:run-plan command).
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a new cys run never takes the `task-N` branches of an earlier plan as its own, and the auto-retry routine does not resume a run that showed activity in the last 2 hours.

**Architecture:** a new module, `src/preflight.js`, holds two read-only checks that `bin/run-state.js` exposes as `branches` and `activity`. `startRun` refuses a new run while a branch clashes, the engine accepts a task as already merged only after `baseSha`, and both commands ask the user before anything is deleted.

**Tech Stack:** Node.js 20 or later, ES modules, `node:test`, git. No dependencies.

**Spec:** `docs/cys/specs/2026-12-28-cys-stale-branches-and-live-runs-design.md`

## Global Constraints

- Node 20 or later, standard library only. No new dependency.
- Verification command: `npm --prefix plugins/cys test`, run from the repo root. Exit code 0 is the pass signal.
- `plugins/cys/workflows/parallel-plan-executor.js` is generated. Never edit it by hand: edit the template, run `npm --prefix plugins/cys run build`, and commit both.
- git runs through `execFileSync('git', [...])`, never through a shell.
- `branches` and `activity` are read-only: they never write a file, a ref or the git index.
- Branch names stay `task-N`. Nothing is deleted or renamed without the user's confirmation.
- The schema of `.cys/state.json` does not change.
- Limit of inactivity: 2 hours. Active means less than 2 hours; at exactly 2 hours it is not active.
- Tests use real git in a temporary repo and never wait: they set file times with `utimesSync` or pass `now`.
- The repo is public: no secrets, client data, emails or personal paths in files or commits.
- Commits in English, Conventional Commits. New code comments in English; explain why, not what.
- Do not touch `docs/superpowers/` or older files in `docs/cys/`.

### Command-line contract (shared by tasks 1, 2 and 4)

Exit 0 with one line of JSON on stdout, or exit 1 with the error on stderr.

`node bin/run-state.js branches <plan-path> <repo-path>`:

```json
{"clashes":[{"branch":"task-1","headSha":"<full sha>","group":"merged","mergedInto":["refs/heads/develop"],"worktree":{"path":"/repo/.worktrees/task-1","dirty":false,"missing":false}}]}
```

`group` is `merged` or `unmerged`. `worktree` is `null` when the branch is not checked out.

`node bin/run-state.js activity <repo-path>`:

```json
{"active":true,"latestAt":"2026-12-28T20:15:00.000Z","ageSeconds":120,"path":".cys/state.json"}
```

Without `state.json`: `{"active":false,"latestAt":null,"ageSeconds":null,"path":null}`.

---

### Task 1: Detect the task branches of an earlier plan

**Files:**
- Create: `plugins/cys/src/git.js`
- Create: `plugins/cys/src/preflight.js`
- Modify: `plugins/cys/src/run-state.js`
- Modify: `plugins/cys/src/recover-merged.js`
- Modify: `plugins/cys/bin/run-state.js`
- Test: `plugins/cys/tests/task-branches.test.js`

**Interfaces:**
- Consumes: None
- Produces: `findTaskBranches(repoPath, taskIds)`
- Produces: `src/git.js`

- [ ] **Step 1: Write the failing tests** in `plugins/cys/tests/task-branches.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTaskBranches } from '../src/preflight.js';
import { startRun } from '../src/run-state.js';

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'run-state.js');

function makeRepo() {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'task-branches-')));
  const git = (...args) => execFileSync('git', [
    '-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args,
  ], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  writeFileSync(path.join(dir, '.gitignore'), '.cys/\n.worktrees/\n');
  git('add', '.gitignore');
  git('commit', '-q', '-m', 'base');
  git('switch', '-q', '-c', 'feat/x');
  const commitOn = (branch, from = 'feat/x') => {
    git('switch', '-q', '-c', branch, from);
    writeFileSync(path.join(dir, `${branch.replaceAll('/', '-')}.txt`), branch);
    git('add', '.');
    git('commit', '-q', '-m', `work on ${branch}`);
    git('switch', '-q', 'feat/x');
    return git('rev-parse', branch);
  };
  const mergeInto = (target, branch) => {
    git('switch', '-q', target);
    git('merge', '-q', '--no-ff', '-m', `Merge branch '${branch}'`, branch);
    git('switch', '-q', 'feat/x');
  };
  const addWorktree = (branch) => {
    const folder = path.join(dir, '.worktrees', branch);
    git('worktree', 'add', '-q', folder, branch);
    return folder;
  };
  return { dir, git, commitOn, mergeInto, addWorktree };
}

const only = (dir, ids = [1, 2, 3]) => {
  const clashes = findTaskBranches(dir, ids);
  assert.equal(clashes.length, 1);
  return clashes[0];
};
const inputOf = (dir) => ({
  planPath: '/p/plan.md', repoPath: dir, integrationBranch: 'feat/x', agents: null, taskIds: [1, 2, 3], parallelWidth: 3,
});

test('a repo without task branches, or with one of an id outside the plan, has no clash', () => {
  const { dir, git, commitOn } = makeRepo();
  assert.deepEqual(findTaskBranches(dir, [1, 2, 3]), []);
  commitOn('task-9');
  commitOn('task-10');
  git('branch', 'my-task-1');
  assert.deepEqual(findTaskBranches(dir, [1, 2, 3]), []);
});

test('a branch merged into the integration branch is merged', () => {
  const { dir, commitOn, mergeInto } = makeRepo();
  const headSha = commitOn('task-1');
  mergeInto('feat/x', 'task-1');
  assert.deepEqual(only(dir), { branch: 'task-1', headSha, group: 'merged', mergedInto: ['refs/heads/feat/x'], worktree: null });
});

test('a branch without commits of its own is merged', () => {
  const { dir, git } = makeRepo();
  git('branch', 'task-1');
  assert.equal(only(dir).group, 'merged');
});

test('a branch merged only into another branch is merged, and says which', () => {
  const { dir, git, commitOn, mergeInto } = makeRepo();
  git('branch', 'develop');
  commitOn('task-1');
  mergeInto('develop', 'task-1');
  const { group, mergedInto } = only(dir);
  assert.equal(group, 'merged');
  assert.deepEqual(mergedInto, ['refs/heads/develop']);
});

test('a branch that only a remote-tracking branch contains is merged; its own remote copy does not count', () => {
  const { dir, git, commitOn } = makeRepo();
  const headSha = commitOn('task-1');
  git('update-ref', 'refs/remotes/origin/task-1', headSha);
  assert.equal(only(dir).group, 'unmerged');
  git('update-ref', 'refs/remotes/origin/develop', headSha);
  assert.deepEqual(only(dir).mergedInto, ['refs/remotes/origin/develop']);
});

test('a branch with work that no other branch has is unmerged', () => {
  const { dir, commitOn } = makeRepo();
  commitOn('task-1');
  const { group, mergedInto } = only(dir);
  assert.equal(group, 'unmerged');
  assert.deepEqual(mergedInto, []);
});

test('a branch reachable only from another task branch is unmerged: deleting both would lose it', () => {
  const { dir, commitOn } = makeRepo();
  commitOn('task-1');
  commitOn('task-2', 'task-1');
  assert.deepEqual(findTaskBranches(dir, [1, 2]).map((c) => [c.branch, c.group]), [['task-1', 'unmerged'], ['task-2', 'unmerged']]);
});

test('a squash-merged branch is unmerged, because git cannot tell', () => {
  const { dir, git, commitOn } = makeRepo();
  commitOn('task-1');
  git('merge', '-q', '--squash', 'task-1');
  git('commit', '-q', '-m', 'squash');
  assert.equal(only(dir).group, 'unmerged');
});

test('a branch nested under task-1 clashes too: git cannot create task-1 next to it', () => {
  const { dir, git } = makeRepo();
  git('branch', 'task-1/wip');
  assert.equal(only(dir).branch, 'task-1/wip');
});

test('a clean worktree keeps the group; uncommitted changes, untracked files included, make it unmerged', () => {
  const { dir, git, addWorktree } = makeRepo();
  git('branch', 'task-1');
  const folder = addWorktree('task-1');
  assert.deepEqual(only(dir).worktree, { path: folder, dirty: false, missing: false });
  assert.equal(only(dir).group, 'merged');
  writeFileSync(path.join(folder, 'new.txt'), 'not committed');
  assert.equal(only(dir).worktree.dirty, true);
  assert.equal(only(dir).group, 'unmerged');
});

test('untracked files count even when the git config of the user hides them', () => {
  const { dir, git, addWorktree } = makeRepo();
  git('branch', 'task-1');
  git('config', 'status.showUntrackedFiles', 'no');
  writeFileSync(path.join(addWorktree('task-1'), 'new.txt'), 'not committed');
  assert.equal(only(dir).group, 'unmerged');
});

test('a worktree whose folder is gone is reported as missing', () => {
  const { dir, git, addWorktree } = makeRepo();
  git('branch', 'task-1');
  const folder = addWorktree('task-1');
  rmSync(folder, { recursive: true });
  assert.deepEqual(only(dir).worktree, { path: folder, dirty: false, missing: true });
  assert.equal(only(dir).group, 'merged');
});

test('a new run refuses an old task-1, writes nothing, and starts once the branch is gone', () => {
  const { dir, git, commitOn, mergeInto } = makeRepo();
  commitOn('task-1');
  mergeInto('feat/x', 'task-1');
  assert.throws(() => startRun(inputOf(dir)), /task-1/);
  assert.equal(existsSync(path.join(dir, '.cys')), false);
  git('branch', '-D', 'task-1');
  assert.equal(startRun(inputOf(dir)).started, true);
});

test('--resume keeps the branches of its own run', () => {
  const { dir, commitOn } = makeRepo();
  startRun(inputOf(dir));
  commitOn('task-1');
  assert.equal(startRun(inputOf(dir), { resume: true }).started, true);
});

test('the branches command reads the ids from the plan, prints one line and changes nothing', () => {
  const { dir, git, commitOn } = makeRepo();
  commitOn('task-1');
  commitOn('task-2');
  mkdirSync(path.join(dir, '.cys'));
  const plan = path.join(dir, '.cys', 'plan.md');
  writeFileSync(plan, '### Task 1: Only\n\n**Files:**\n- Create: `a.js`\n\n**Interfaces:**\n- Consumes: None\n');
  const before = git('for-each-ref');
  const { status, stdout } = spawnSync('node', [cli, 'branches', plan, dir], { encoding: 'utf8' });
  assert.equal(status, 0);
  assert.equal(stdout.trim().split('\n').length, 1);
  assert.deepEqual(JSON.parse(stdout).clashes.map((c) => c.branch), ['task-1']);
  assert.equal(git('for-each-ref'), before);
});

test('the branches command fails without a repo, or with a plan that has no tasks', () => {
  const { dir } = makeRepo();
  const plan = path.join(dir, 'empty.md');
  writeFileSync(plan, '# Not a plan\n');
  for (const args of [[plan, dir], [plan, path.join(dir, 'missing')], [path.join(dir, 'missing.md'), dir]]) {
    const { status, stderr } = spawnSync('node', [cli, 'branches', ...args], { encoding: 'utf8' });
    assert.equal(status, 1);
    assert.ok(stderr.trim().length > 0);
  }
});
```

- [ ] **Step 2: Run them, expect FAIL**: `node --test plugins/cys/tests/task-branches.test.js`. Expected: `Cannot find module` for `src/preflight.js`.

- [ ] **Step 3: Move the git helpers.** `run-state.js` will import `preflight.js`, so both need a module below them. Move `git` and `branchRef` from `src/run-state.js` to `src/git.js`, export them there, and import them where they are used (`src/run-state.js`, `src/recover-merged.js`). Do not re-export them. The only change: give `execFileSync` a `maxBuffer` of `1024 * 1024 * 1024`, the value `bin/review-package.js` uses: the default of 1 MB is too small for the file list of a large repo in Task 2.

- [ ] **Step 4: Implement** `export function findTaskBranches(repoPath, taskIds)` in `src/preflight.js`. It returns the `clashes` array of the contract, in the order of `git for-each-ref`:
  - A clash is a local branch called `task-<id>` or nested under it, for an id in `taskIds`. Match the whole number: `task-10` is not `task-1`.
  - `mergedInto`: `git for-each-ref --contains <headSha> --format=%(refname) refs/heads refs/remotes`, without the local or remote-tracking branches named `task-<number>` or nested under one, and without `refs/remotes/<remote>/HEAD`.
  - `worktree`: from `git worktree list --porcelain`. `missing` when its folder does not exist. `dirty` when `git --no-optional-locks status --porcelain --untracked-files=normal`, run in that folder, prints something. Without the first option git may write the index; without the last one, the user's config can hide untracked files, and `git worktree remove` would delete them. A missing folder is not dirty.
  - `group`: `merged` when `mergedInto` is not empty and the worktree is not dirty; otherwise `unmerged`.

- [ ] **Step 5: Add the gate to `startRun`.** Only when `resume` is false, after the integration branch is resolved and before the first write, throw if `findTaskBranches(repoPath, taskIds)` is not empty. The message names every branch and says to delete or rename them first.

- [ ] **Step 6: Add the `branches` subcommand** to `bin/run-state.js`, with 2 arguments, and its line in `USAGE`. It reads the ids with `parsePlanWithDiagnostics` from `src/plan-parser.js` and prints `{ clashes }`. A plan without tasks is an error.

- [ ] **Step 7: Run everything, expect PASS**: `npm --prefix plugins/cys test`.

- [ ] **Step 8: Commit**

```bash
git add plugins/cys/src/git.js plugins/cys/src/preflight.js plugins/cys/src/run-state.js plugins/cys/src/recover-merged.js plugins/cys/bin/run-state.js plugins/cys/tests/task-branches.test.js
git commit -m "fix(cys): refuse a new run while old task branches clash with it"
```

---

### Task 2: Tell a live run from a cut one

**Files:**
- Modify: `plugins/cys/src/preflight.js`
- Modify: `plugins/cys/src/run-state.js`
- Modify: `plugins/cys/bin/run-state.js`
- Test: `plugins/cys/tests/activity.test.js`

**Interfaces:**
- Consumes: `src/git.js`
- Produces: `lastActivity(repoPath, taskIds, options)`

- [ ] **Step 1: Write the failing tests** in `plugins/cys/tests/activity.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastActivity } from '../src/preflight.js';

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

for (const [what, name] of [['tracked', 'src/deep/a.js'], ['new', 'src/deep/new.js']]) {
  test(`a ${what} file nested in the worktree of a task counts`, () => {
    const { dir, touch } = makeRun();
    touch(`.worktrees/task-1/${name}`, 5);
    assert.deepEqual([activityOf(dir).active, activityOf(dir).path], [true, `.worktrees/task-1/${name}`]);
  });
}

test('pending.md, run-start.json, ignored files and worktrees of other tasks do not count', () => {
  const { dir, touch } = makeRun();
  touch('.cys/pending.md', 1);
  touch('.cys/run-start.json', 1);
  touch('.worktrees/task-1/node_modules/x/index.js', 1);
  touch('.worktrees/task-7/a.js', 1);
  assert.deepEqual([activityOf(dir).active, activityOf(dir).path], [false, '.cys/state.json']);
});

test('a time in the future counts as active', () => {
  const { dir, touch } = makeRun();
  touch('.cys/task-1-report.md', -60);
  assert.equal(activityOf(dir).active, true);
});

test('with recent files in .cys/, the worktrees are not read', () => {
  const { dir, touch } = makeRun();
  touch('.cys/task-1-report.md', 10);
  touch('.worktrees/task-1/src/deep/a.js', 1);
  assert.equal(activityOf(dir).path, '.cys/task-1-report.md');
});

test('a tracked file that was deleted is skipped', () => {
  const { dir } = makeRun();
  execFileSync('rm', [path.join(dir, '.worktrees/task-1/src/deep/a.js')]);
  assert.equal(activityOf(dir).active, false);
});

const run = (...args) => spawnSync('node', [cli, 'activity', ...args], { encoding: 'utf8' });

test('the activity command answers for a live run and changes nothing', () => {
  const { dir } = makeRun();
  const now = new Date();
  utimesSync(path.join(dir, '.cys', 'state.json'), now, now);
  const snapshot = () => readdirSync(path.join(dir, '.cys')).map((name) => [name, statSync(path.join(dir, '.cys', name)).mtimeMs]);
  const before = snapshot();
  const { status, stdout } = run(dir);
  assert.equal(status, 0);
  assert.equal(JSON.parse(stdout).active, true);
  assert.equal(stdout.trim().split('\n').length, 1);
  assert.deepEqual(snapshot(), before);
});

test('without a state there is no run, and an unreadable state is an error', () => {
  const { dir, touch } = makeRun();
  touch('.cys/state.json', 1, '{bad');
  assert.equal(run(dir).status, 1);
  assert.match(run(dir).stderr, /cannot read .*state\.json/);
  execFileSync('rm', [path.join(dir, '.cys', 'state.json')]);
  touch('.cys/progress.md', 1);
  assert.deepEqual(JSON.parse(run(dir).stdout), NO_RUN);
});
```

- [ ] **Step 2: Run them, expect FAIL**: `node --test plugins/cys/tests/activity.test.js`. Expected: `lastActivity` is not exported by `src/preflight.js`.

- [ ] **Step 3: Implement** `export function lastActivity(repoPath, taskIds, { now = new Date() } = {})` in `src/preflight.js`, returning the four fields of the contract. The 2 hours are a named constant in that file.
  - Count the regular files directly in `.cys/`, except `pending.md` and `run-start.json`.
  - Only if none of those is recent, also count, in each existing `.worktrees/task-<id>` of `taskIds`, the files that `git --no-optional-locks ls-files -z --cached --others --exclude-standard` lists.
  - Files with the same time: the first one found wins, and `.cys/` is read first.
  - Use `lstat` and skip what is not a regular file. A file that no longer exists is skipped; any other error is thrown.
  - `path` is relative to the repo. `ageSeconds` is rounded down.

- [ ] **Step 4: Add the `activity` subcommand** to `bin/run-state.js`, with 1 argument, and its line in `USAGE`. Export `readState` from `src/run-state.js` to take the task ids from it. When `state.json` does not exist, print the four fields as in the contract. Any other problem with the file is the error that `readState` already throws.

- [ ] **Step 5: Run everything, expect PASS**: `npm --prefix plugins/cys test`.

- [ ] **Step 6: Commit**

```bash
git add plugins/cys/src/preflight.js plugins/cys/src/run-state.js plugins/cys/bin/run-state.js plugins/cys/tests/activity.test.js
git commit -m "feat(cys): report the last activity of a run"
```

---

### Task 3: The engine accepts only merges of this run

**Files:**
- Modify: `plugins/cys/workflows-src/parallel-plan-executor.template.js`
- Modify: `plugins/cys/workflows/parallel-plan-executor.js`
- Test: `plugins/cys/tests/build-workflow.test.js`

**Interfaces:**
- Consumes: None
- Produces: `workflows-src/parallel-plan-executor.template.js`

- [ ] **Step 1: Write the failing tests** at the end of `tests/build-workflow.test.js`. They run the command that the prompt gives, on a real repo:

```js
const implementPrompt = async (paths) => (await runWithAgents({ paths })).launched('implement-1')[0].prompt;

test('the fast exit needs a merge newer than baseSha, and an old merged branch does not pass it', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'engine-fast-exit-'));
  const git = (...args) => execFileSync('git', [
    '-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args,
  ], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feat/x');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  const start = git('rev-parse', 'HEAD');
  git('switch', '-q', '-c', 'task-1');
  git('commit', '-q', '--allow-empty', '-m', 'work of an earlier plan');
  git('switch', '-q', 'feat/x');
  git('merge', '-q', '--no-ff', '-m', "Merge branch 'task-1'", 'task-1');

  const prompt = await implementPrompt({ repoPath: dir });
  const [, command] = prompt.match(/`(git -C \S+ rev-list --first-parent --merges --parents <baseSha>\.\.refs\/heads\/feat\/x)`/);
  const secondParents = (baseSha) => execFileSync('sh', ['-c', command.replace('<baseSha>', baseSha)], { encoding: 'utf8' })
    .split('\n').map((line) => line.split(' ')[2]);
  const tip = git('rev-parse', 'task-1');
  assert.ok(secondParents(start).includes(tip), 'a merge of this run is recognized');
  assert.ok(!secondParents(git('rev-parse', 'feat/x')).includes(tip), 'a merge made before this run is not');
});

test('without that merge the implementer reuses the branch, and never deletes one', async () => {
  const prompt = await implementPrompt();
  assert.ok(prompt.indexOf('baseSha') < prompt.indexOf('alreadyMerged: true'));
  assert.match(prompt, /no `baseSha`/);
  assert.match(prompt, /third hash/);
  assert.ok(!prompt.includes('branch -D'));
  assert.ok(!prompt.includes('--oneline -20'));
  assert.match(prompt, /worktree add \/repo\/\.worktrees\/task-1 task-1`/);
});

test('the answer format gives the same rule for alreadyMerged as the prompt', async () => {
  const { schema } = (await runWithAgents({})).launched('implement-1')[0].opts;
  const { description } = schema.properties.alreadyMerged;
  assert.match(description, /baseSha/);
  assert.doesNotMatch(description, /ancestor/);
});
```

- [ ] **Step 2: Run them, expect FAIL**: `node --test plugins/cys/tests/build-workflow.test.js`. Expected: `prompt.match(...)` is `null`, and the prompt still includes `branch -D`.

- [ ] **Step 3: Rewrite `FAST-EXIT CHECK`** in `implement()` of the template. Keep the words `FAST-EXIT CHECK`, `alreadyMerged: true`, and what to report. The new rule, in this order:
  1. If `refs/heads/task-<id>` does not exist, implement normally.
  2. Read `baseSha` from `.cys/state.json`. If there is no file or no `baseSha`, the task is not already merged.
  3. Run exactly `` `git -C <repo> rev-list --first-parent --merges --parents <baseSha>..refs/heads/<integration>` ``, with `<baseSha>` left as a placeholder in the prompt. The task was merged in this run only if the third hash of some line equals `git -C <repo> rev-parse refs/heads/task-<id>`.
  4. Otherwise the branch may belong to an earlier plan or to a cut attempt: go on with the reuse path below. Never delete it.

  In the reuse path, change "exists but is not merged (an earlier attempt was cut off, rejected or in conflict)" to cover every existing branch that did not pass the check. The rest of that paragraph and the `baseSha` of the report (`git merge-base`) stay as they are.

  The schema of the implementer's answer describes `alreadyMerged` with the old rule ("already an ancestor of the integration branch"), which an old merged branch meets. Change that description to: true only when this run merged the task after its `baseSha`, as FAST-EXIT CHECK says. Update the comment above `if (impl.alreadyMerged)` too.

- [ ] **Step 4: Build and run everything, expect PASS**: `npm --prefix plugins/cys run build && npm --prefix plugins/cys test`.

- [ ] **Step 5: Commit**

```bash
git add plugins/cys/workflows-src/parallel-plan-executor.template.js plugins/cys/workflows/parallel-plan-executor.js plugins/cys/tests/build-workflow.test.js
git commit -m "fix(cys): take a task as already merged only if this run merged it"
```

---

### Task 4: The commands ask before launching

**Files:**
- Modify: `plugins/cys/commands/run-plan.md`
- Modify: `plugins/cys/commands/flow.md`
- Test: `plugins/cys/tests/skills.test.js`

**Interfaces:**
- Consumes: None
- Produces: `commands/run-plan.md`

The scripts are written by tasks 1 and 2 at the same time; use the command-line contract at the top of this plan. Do not renumber the steps of the commands: other steps and tests point to their numbers.

- [ ] **Step 1: Write the failing tests** in `tests/skills.test.js`, next to the other tests that use `command(name)`:

```js
const sliceOf = (text, from, to) => {
  const begin = text.indexOf(from);
  const end = text.indexOf(to, begin);
  assert.ok(begin >= 0 && end > begin, `"${from}" ... "${to}" not found`);
  return text.slice(begin, end + to.length);
};
const branchesBlock = (name) => sliceOf(command(name), '**Task branches of an earlier plan**', 'do not write the state.');
const routineOf = (name) => sliceOf(command(name), 'Name: cys auto-retry', 'Folder: <repo-path>');

test('both commands handle old task branches with the same words, before writing the state', () => {
  assert.equal(branchesBlock('flow.md'), branchesBlock('run-plan.md'));
  for (const name of ['flow.md', 'run-plan.md']) {
    const text = command(name);
    const check = text.indexOf('node REPO/bin/run-state.js branches <plan-path> <repo-path>');
    assert.ok(check >= 0 && check < text.indexOf('run-state.js start <repo-path>'));
    assert.ok(check > text.indexOf('branch --no-track <integration-branch> <base-branch>'));
  }
});

test('the block of old task branches confirms by group, rechecks, and never forces', () => {
  const block = branchesBlock('run-plan.md');
  assert.match(block, /one confirmation for all/);
  assert.match(block, /delete or rename, one by one/);
  assert.match(block, /old-<slug>-task-<id>/);
  assert.match(block, /squash/);
  assert.match(block, /same `headSha`/);
  assert.match(block, /If one changed, show it again and ask again/);
  assert.match(block, /commit or discard them/);
  assert.match(block, /without `--force`/);
  assert.match(block, /worktree prune/);
  assert.match(block, /branch -D/);
  assert.match(block, /If a clash remains or the user declined, do not launch and do not write the state\.$/);
});

test('run-plan.md checks the branches only for a new run', () => {
  assert.match(command('run-plan.md'), /\*\*Task branches of an earlier plan\*\* \(new runs only: skip this when resuming/);
});

for (const [name, before] of [['run-plan.md', 'bin/plan-remainder.js <plan-path>'], ['flow.md', 'Handle that first']]) {
  test(`${name} warns about recent activity before offering anything`, () => {
    const text = command(name);
    const check = text.indexOf('node REPO/bin/run-state.js activity <repo-path>');
    assert.ok(check >= 0 && check < text.indexOf(before));
    assert.match(text, /`active` is `true`[^.]*may still be running/);
  });

  test(`${name} keeps the old state until just before start`, () => {
    const text = command(name);
    const removal = text.indexOf('delete that leftover file now');
    assert.ok(removal >= 0 && removal < text.indexOf('run-state.js start <repo-path>'));
    assert.ok(text.slice(0, removal).includes('Do not delete the file yet'));
  });
}

test('run-plan.md also marks the state as resumed when only the final review is left', () => {
  const text = command('run-plan.md');
  assert.doesNotMatch(text, /Skip this step if `allDone` was `true`/);
  assert.match(text, /If `allDone` was `true`, run `start` with `--resume` too/);
  assert.match(text, /skip steps 5, 6 and 7 below/);
  assert.doesNotMatch(text, /no new state/);
});

test('the routine is the same in both commands, stops on recent activity and never starts fresh', () => {
  const routine = routineOf('run-plan.md');
  assert.equal(routineOf('flow.md'), routine);
  assert.match(routine, /If the file cannot be read, do nothing and finish immediately\./);
  assert.match(routine, /If that command reports activity in the last 2 hours, or a script fails, stop there and finish immediately\./);
  assert.match(routine, /answer continue; never start fresh\./);
  assert.doesNotMatch(routine, /REPO|run-state\.js/, 'the path of the plugin changes with each version');
});
```

  In the existing test `run-plan.md resumes with --resume, skips start when all is done, and never deletes a resumed state`, remove the assertion about skipping the step and `skips start when all is done` from its name.

- [ ] **Step 2: Run them, expect FAIL**: `node --test plugins/cys/tests/skills.test.js`. Expected: the new tests fail with `"**Task branches of an earlier plan**" ... not found`.

- [ ] **Step 3: Add the block of old task branches**, word for word the same in both files (only the indentation changes): in `run-plan.md` at the end of step 5, in `flow.md` at the end of step 7. Its text:

```markdown
**Task branches of an earlier plan** (new runs only: skip this when resuming, those
branches belong to the run). Run
`node REPO/bin/run-state.js branches <plan-path> <repo-path>`. If it fails, show its
error and stop. If `clashes` is empty, go on without mentioning it. Otherwise nothing
launches until they are settled:
- **Show two groups** by `group`. For each branch, its worktree if it has one, whether
  that worktree has uncommitted changes, and, for unmerged ones, its commits
  (`git -C <repo-path> log --oneline -10 <integration-branch>..<branch>`) and that it may
  come from a squash merge, which git cannot recognize.
- **Merged**: deleting them loses nothing. Offer to delete them, one confirmation for all.
- **Unmerged**: the user chooses to delete or rename, one by one. The new name is
  `old-<slug>-task-<id>`; if it is taken, pick another, never overwrite.
- **Uncommitted changes**: ask first whether to commit or discard them, and never remove
  that worktree before the answer. Do it inside that worktree, so that removing it needs no
  force.
- **Just before acting**, run `branches` again and act only on the branches that still have
  the same `headSha`, `group` and `worktree`. If one changed, show it again and ask again.
  Free the worktree first: `git worktree remove`
  without `--force`, or `git worktree prune` if `missing` is `true`. Then
  `git branch -D <branch>`, because `-d` refuses a branch merged elsewhere, or
  `git branch -m <branch> <new-name>`.
- **Run `branches` once more.** If a clash remains or the user declined, do not launch and
  do not write the state.
```

- [ ] **Step 4: Add the activity check** where each command finds an existing `state.json` (`run-plan.md` step 2, `flow.md` step 3), as the first thing it does with it: run `node REPO/bin/run-state.js activity <repo-path>`; if it fails, show its error and stop; if `active` is `true`, the run may still be running: say when the last change was (`latestAt`, in local time) and in which file, and ask whether to go on anyway or stop. On "no", stop and change nothing.

- [ ] **Step 5: Delay the deletion of the old state.** In both files, every option that starts fresh or discards the old run says "Do not delete the file yet": it is deleted just before `start`. In `run-plan.md` this applies to all three cases of step 2, and step 10 gets the sentence that `flow.md` step 12 already has ("delete that leftover file now: `start` refuses to overwrite one"). In `flow.md` step 3, "Ignore it and continue" and "Delete it and continue" now do the same, so keep one option, and reword step 12, which still names the old one ("If the user chose in step 3 to ignore a leftover").

- [ ] **Step 6: Run `start` when only the final review is left** (`run-plan.md`). Step 4 says "skip steps 5, 6 and 7 below" and no longer skips step 10; remove "no new state" from its list of reasons. Step 10 says: "If `allDone` was `true`, run `start` with `--resume` too, so that the state looks recent during the final review", with `agents` from `state.json`, and `taskIds` and `parallelWidth` from `node REPO/bin/parse-plan.js <plan-path>`.

- [ ] **Step 7: Replace the routine's instructions** in both files. Keep the other lines, the schedule and the folder:

```text
Check whether <repo-path>/.cys/state.json exists. If it does not
exist, do nothing and finish immediately.
If the file cannot be read, do nothing and finish immediately.
If any task in it has status "failed", do nothing and finish
immediately: a person decides that retry.
If it exists, resume the interrupted cys run: invoke
/cys:run-plan <plan-path> <repo-path> <integration-branch>.
If that command reports activity in the last 2 hours, or a script
fails, stop there and finish immediately.
When asked whether to continue or start fresh, answer continue; never
start fresh.
```

  After the block, where the commands say when to disable the routine, add that a run waiting more than 2 hours for a merge permission looks cut, so the routine should be disabled when nobody will be there to answer.

- [ ] **Step 8: Run everything, expect PASS**: `npm --prefix plugins/cys test && bash scripts/tests/test-cys-plugin.sh`.

- [ ] **Step 9: Commit**

```bash
git add plugins/cys/commands/run-plan.md plugins/cys/commands/flow.md plugins/cys/tests/skills.test.js
git commit -m "fix(cys): ask about old task branches and live runs before launching"
```

---

### Task 5: Documentation and version 0.7.10

**Files:**
- Modify: `plugins/cys/README.md`
- Modify: `plugins/cys/package.json`
- Modify: `plugins/cys/.claude-plugin/plugin.json`
- Modify: `CHANGELOG.md`
- Modify: `VERSIONES.md`

**Interfaces:**
- Consumes: `findTaskBranches(repoPath, taskIds)`
- Consumes: `lastActivity(repoPath, taskIds, options)`
- Consumes: `workflows-src/parallel-plan-executor.template.js`
- Consumes: `commands/run-plan.md`
- Produces: None

Starts after tasks 1 to 4: read their final text and code, and describe what they do, not what this plan expected.

- [ ] **Step 1: Set version `0.7.10`** in `package.json` and `plugin.json`, and run `bash scripts/tests/test-versiones.sh`. Expected: FAIL, because the CHANGELOG still has 0.7.9 on top.

- [ ] **Step 2: Update the README of cys**, in English, in "Run state and resuming":
  - Old task branches: when a new run stops, the two groups, that nothing is deleted without confirmation, and that `start` refuses while a clash remains.
  - A live run: the 2 hours, what counts as activity, and that the routine does nothing in the meantime.
  - The five known limits of the spec, in the section "Known limitations (v1)".
  - "Discard it: delete `.cys/state.json`" also has to say that the next run will ask about the `task-<id>` branches that remain.
  - In "Common errors", a row for the message of `start` about old task branches.
  - In "Manual invocation", that skipping `start` also skips the protection against old branches.

- [ ] **Step 3: Add `## [0.7.10] - <date>`** on top of `CHANGELOG.md`, in Spanish, with the date of the day of the commit (`date +%F`) and links to the spec and this plan like the 0.7.9 entry. Under `### Corregido`: old branches, the engine rule, the second run of the routine, and the final review launched twice. Under `### Cambiado`: the state is deleted just before the new one is written, and, in bold, that **routines already created must have their text replaced**, where (Claude Code Desktop → Routines), and how to get the new text (answer yes when `/cys:run-plan` or `/cys:flow` offers it after launching).

- [ ] **Step 4: Add the row** for `v0.7.10` on top of the table in `VERSIONES.md`, in Spanish, with the same date.

- [ ] **Step 5: Run the checks, expect PASS**: `bash scripts/tests/test-versiones.sh && bash scripts/tests/test-cys-plugin.sh && npm --prefix plugins/cys test`.

- [ ] **Step 6: Commit**

```bash
git add plugins/cys/README.md plugins/cys/package.json plugins/cys/.claude-plugin/plugin.json CHANGELOG.md VERSIONES.md
git commit -m "docs(cys): document old task branches and live runs, and bump to 0.7.10"
```

---

## After the run (not a task)

The trial with real agents, in a disposable repo with an old merged `task-1`, is launched by the session only after the owner authorizes it. The PR says `Closes #74` only if that trial shows Task 1 implemented.
