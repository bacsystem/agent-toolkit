import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { branchRef, git } from './git.js';

const LOCAL_TASK_REF_RE = /^refs\/heads\/task-(\d+)(?:\/|$)/;
// The task branches of any run may be deleted, and a remote's HEAD is only an alias of
// another ref: none of them proves that the work is kept somewhere else.
const NOT_A_HOLDER_RE = /^refs\/(?:heads|remotes\/[^/]+)\/task-\d+(?:\/|$)|^refs\/remotes\/[^/]+\/HEAD$/;

const INACTIVITY_LIMIT_MS = 2 * 60 * 60 * 1000;
// The session that prepares a launch writes these two, so they do not show that a run is alive.
const NOT_RUN_ACTIVITY = new Set(['pending.md', 'run-start.json']);
export const NO_ACTIVITY = { active: false, latestAt: null, ageSeconds: null, path: null };

const linesOf = (output) => output.split('\n').filter((line) => line !== '');

function refsHolding(repoPath, headSha) {
  const refs = git(repoPath, 'for-each-ref', '--contains', headSha, '--format=%(refname)', 'refs/heads', 'refs/remotes');
  return linesOf(refs).filter((ref) => !NOT_A_HOLDER_RE.test(ref));
}

function listWorktrees(repoPath) {
  return git(repoPath, 'worktree', 'list', '--porcelain').split('\n\n').map((entry) => {
    const lines = entry.split('\n');
    const valueOf = (key) => lines.find((line) => line.startsWith(`${key} `))?.slice(key.length + 1);
    return { ref: valueOf('branch'), path: valueOf('worktree') };
  });
}

const isLinkedWorktree = (worktreePath) => existsSync(path.join(worktreePath, '.git'));

function hasUncommittedChanges(worktreePath) {
  // Without the first option git may write the index. Without the last one the user's config can
  // hide untracked files, and `git worktree remove` would delete them.
  return git(worktreePath, '--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal') !== '';
}

function inspectWorktree(worktreePath) {
  if (!existsSync(worktreePath)) return { path: worktreePath, dirty: false, missing: true };
  // Without its .git file, git would answer for the main repo: the content cannot be checked.
  return { path: worktreePath, dirty: !isLinkedWorktree(worktreePath) || hasUncommittedChanges(worktreePath), missing: false };
}

/** The local branches that stop a run from creating `task-<id>`, and whether their work is kept elsewhere. */
export function findTaskBranches(repoPath, taskIds) {
  const ids = new Set(taskIds.map(String));
  const branches = linesOf(git(repoPath, 'for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads'))
    .map((line) => line.split(' '))
    .filter(([, ref]) => ids.has(LOCAL_TASK_REF_RE.exec(ref)?.[1]));
  if (branches.length === 0) return [];

  const worktreePaths = new Map(listWorktrees(repoPath).map((worktree) => [worktree.ref, worktree.path]));
  return branches.map(([headSha, ref]) => {
    const mergedInto = refsHolding(repoPath, headSha);
    const worktree = worktreePaths.has(ref) ? inspectWorktree(worktreePaths.get(ref)) : null;
    const group = mergedInto.length > 0 && !worktree?.dirty ? 'merged' : 'unmerged';
    return { branch: ref.slice(branchRef('').length), headSha, group, mergedInto, worktree };
  });
}

function listRunFiles(repoPath) {
  return readdirSync(path.join(repoPath, '.cys'))
    .filter((name) => !NOT_RUN_ACTIVITY.has(name))
    .map((name) => `.cys/${name}`);
}

// Only the worktrees that git has registered. A cloned repo can carry a `state.json` and a folder
// with its own git config, and running git inside that folder could execute a command from it.
function taskWorktreeFolders(repoPath, taskIds) {
  const folders = new Set(taskIds.map((id) => `.worktrees/task-${id}`));
  const root = realpathSync(repoPath);
  return listWorktrees(repoPath)
    .filter((worktree) => isLinkedWorktree(worktree.path))
    .map((worktree) => path.relative(root, worktree.path).split(path.sep).join('/'))
    .filter((folder) => folders.has(folder));
}

function listWorktreeFiles(repoPath, folder) {
  const worktreePath = path.join(repoPath, folder);
  // `-t` puts a tag and a space before each name: `git()` trims its output, and without the
  // tag it would cut the spaces that a first name can start with.
  return git(worktreePath, '--no-optional-locks', 'ls-files', '-t', '-z', '--cached', '--others', '--exclude-standard')
    .split('\0')
    .filter((entry) => entry !== '')
    .map((entry) => `${folder}/${entry.slice(2)}`);
}

function modifiedAtOf(filePath) {
  try {
    const stats = lstatSync(filePath);
    return stats.isFile() ? stats.mtimeMs : null;
  } catch (error) {
    // git still lists a deleted file, and a live run can delete one at any moment.
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

function newestOf(repoPath, files) {
  let newest = null;
  for (const file of files) {
    const modifiedAt = modifiedAtOf(path.join(repoPath, file));
    if (modifiedAt !== null && (newest === null || modifiedAt > newest.modifiedAt)) newest = { path: file, modifiedAt };
  }
  return newest;
}

/** When and where a run last changed a file: a run in another session leaves no other trace. */
export function lastActivity(repoPath, taskIds, { now = new Date() } = {}) {
  const isRecent = ({ modifiedAt }) => now.getTime() - modifiedAt < INACTIVITY_LIMIT_MS;
  const runFiles = listRunFiles(repoPath);
  let newest = newestOf(repoPath, runFiles);
  // The worktrees can hold many files, so they are read only when `.cys/` does not settle it.
  if (newest === null || !isRecent(newest)) {
    newest = newestOf(repoPath, [...runFiles, ...taskWorktreeFolders(repoPath, taskIds).flatMap((folder) => listWorktreeFiles(repoPath, folder))]);
  }
  if (newest === null) return NO_ACTIVITY;
  return {
    active: isRecent(newest),
    latestAt: new Date(newest.modifiedAt).toISOString(),
    ageSeconds: Math.floor((now.getTime() - newest.modifiedAt) / 1000),
    path: newest.path,
  };
}
