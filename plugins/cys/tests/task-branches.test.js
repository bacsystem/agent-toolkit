import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTaskBranches } from '../src/preflight.js';
import { startRun } from '../src/run-state.js';
import { addSubmodule } from './fixtures/submodule.js';

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'run-state.js');

function makeRepo(name = 'repo') {
  const dir = path.join(realpathSync(mkdtempSync(path.join(tmpdir(), 'task-branches-'))), name);
  mkdirSync(dir);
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

test('the HEAD of a remote is an alias, not a branch that holds the work', () => {
  const { dir, git, commitOn } = makeRepo();
  git('update-ref', 'refs/remotes/origin/task-1', commitOn('task-1'));
  git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/task-1');
  assert.deepEqual(only(dir).mergedInto, []);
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

test('a folder that lost its .git file is not taken as clean: git would answer for the main repo', () => {
  const { dir, git, addWorktree } = makeRepo();
  git('branch', 'task-1');
  const folder = addWorktree('task-1');
  rmSync(path.join(folder, '.git'));
  assert.deepEqual(only(dir).worktree, { path: folder, dirty: true, missing: false });
  assert.equal(only(dir).group, 'unmerged');
});

test('a setting that hides the changes of a submodule does not make the worktree clean', () => {
  const { dir, git, addWorktree } = makeRepo();
  git('branch', 'task-1');
  const folder = addWorktree('task-1');
  addSubmodule(folder, 'lib');
  git('config', 'submodule.lib.ignore', 'all');
  assert.equal(only(dir).worktree.dirty, false);
  writeFileSync(path.join(folder, 'lib', 'a.js'), 'edited');
  assert.equal(only(dir).worktree.dirty, true);
});

test('a branch that differs only in case clashes: on macOS and Windows git takes it as the same one', () => {
  const { dir, git } = makeRepo();
  git('branch', 'Task-1');
  assert.equal(only(dir).branch, 'Task-1');
});

test('the worktree is found when the path of the repo has a line break', () => {
  const { dir, git, addWorktree } = makeRepo('two\nlines');
  git('branch', 'task-1');
  const folder = addWorktree('task-1');
  writeFileSync(path.join(folder, 'new.txt'), 'x');
  const clash = only(dir);
  assert.deepEqual([clash.group, clash.worktree], ['unmerged', { path: folder, dirty: true, missing: false }]);
});

test('with a git older than 2.36, which has no `worktree list -z`, the worktree is found too', () => {
  const { dir, git, addWorktree } = makeRepo();
  git('branch', 'task-1');
  const folder = addWorktree('task-1');
  const bin = mkdtempSync(path.join(tmpdir(), 'old-git-'));
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const script = `#!/bin/sh\ncase "$*" in *"worktree list"*-z*) echo "error: unknown switch" >&2; exit 129;; esac\nexec "${realGit}" "$@"\n`;
  writeFileSync(path.join(bin, 'git'), script, { mode: 0o755 });
  const originalPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${originalPath}`;
  try {
    assert.equal(only(dir).worktree.path, folder);
  } finally {
    process.env.PATH = originalPath;
  }
});

test('a remote copy that differs only in case does not count as another place either', () => {
  const { dir, git, commitOn } = makeRepo();
  git('update-ref', 'refs/remotes/origin/Task-1', commitOn('task-1'));
  assert.equal(only(dir).group, 'unmerged');
});

test('the copy of the branch in a remote whose name has a slash does not count either', () => {
  const { dir, git, commitOn } = makeRepo();
  git('update-ref', 'refs/remotes/team/origin/task-1', commitOn('task-1'));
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
  git('branch', 'task-3/wip');
  assert.throws(() => startRun(inputOf(dir)), /task-1, task-3\/wip.*delete or rename/i);
  assert.equal(existsSync(path.join(dir, '.cys')), false);
  git('branch', '-D', 'task-1', 'task-3/wip');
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

test('looking for uncommitted changes does not write the index of the worktree', () => {
  const { dir, git, addWorktree } = makeRepo();
  git('branch', 'task-1');
  const folder = addWorktree('task-1');
  const indexPath = path.join(dir, '.git', 'worktrees', 'task-1', 'index');
  // A file with a new time and the same content is what makes a plain git status refresh the index.
  utimesSync(path.join(folder, '.gitignore'), new Date('2020-01-01'), new Date('2020-01-01'));
  const before = readFileSync(indexPath);
  assert.equal(only(dir).worktree.dirty, false);
  assert.deepEqual(readFileSync(indexPath), before);
});

test('the branches command fails without a repo, or with a plan that has no tasks', () => {
  const { dir } = makeRepo();
  const plan = path.join(dir, 'empty.md');
  writeFileSync(plan, '# Not a plan\n');
  const validPlan = path.join(dir, 'plan.md');
  writeFileSync(validPlan, '### Task 1: Only\n\n**Files:**\n- Create: `a.js`\n\n**Interfaces:**\n- Consumes: None\n');
  const failures = [
    [[plan, dir], /no "### Task N:" blocks found in .*empty\.md/],
    [[validPlan, path.join(dir, 'missing')], /missing/],
    [[path.join(dir, 'missing.md'), dir], /missing\.md/],
  ];
  for (const [args, expected] of failures) {
    const { status, stdout, stderr } = spawnSync('node', [cli, 'branches', ...args], { encoding: 'utf8' });
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.match(stderr, expected);
  }
});
