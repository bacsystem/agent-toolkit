import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { branchRef, git } from './git.js';

// Any letter case: on macOS and Windows git takes `Task-1` and `task-1` as the same branch.
const LOCAL_TASK_REF_RE = /^refs\/heads\/task-(\d+)(?:\/|$)/i;
// The task branches of any run may be deleted, and a remote's HEAD is only an alias of
// another ref: none of them proves that the work is kept somewhere else. The name of a remote
// can have slashes, so any remote ref that ends like a task branch is taken as one.
const NOT_A_HOLDER_RE = /^refs\/(?:heads|remotes\/.+)\/task-\d+(?:\/|$)|^refs\/remotes\/.+\/HEAD$/i;

const INACTIVITY_LIMIT_MS = 2 * 60 * 60 * 1000;
// The session that prepares a launch writes these two, so they do not show that a run is alive.
const NOT_RUN_ACTIVITY = new Set(['pending.md', 'run-start.json']);
export const NO_ACTIVITY = { active: false, latestAt: null, ageSeconds: null, path: null };

const linesOf = (output) => output.split('\n').filter((line) => line !== '');

function refsHolding(repoPath, headSha) {
  const refs = git(repoPath, 'for-each-ref', '--contains', headSha, '--format=%(refname)', 'refs/heads', 'refs/remotes');
  return linesOf(refs).filter((ref) => !NOT_A_HOLDER_RE.test(ref));
}

const GIT_USAGE_ERROR = 129;

// A path can have line breaks, and only `-z` keeps them apart from the end of a line.
function worktreeRecords(repoPath) {
  try {
    return { output: git(repoPath, 'worktree', 'list', '--porcelain', '-z'), separator: '\0' };
  } catch (error) {
    // git older than 2.36 does not have `-z` here.
    if (error.status !== GIT_USAGE_ERROR) throw error;
    return { output: git(repoPath, 'worktree', 'list', '--porcelain'), separator: '\n' };
  }
}

function listWorktrees(repoPath) {
  const { output, separator } = worktreeRecords(repoPath);
  // With `-z` the output ends in a separator, which leaves an empty entry.
  return output.split(separator.repeat(2)).filter((entry) => entry !== '').map((entry) => {
    const fields = entry.split(separator);
    const valueOf = (key) => fields.find((field) => field.startsWith(`${key} `))?.slice(key.length + 1);
    return { ref: valueOf('branch'), path: valueOf('worktree') };
  });
}

const isLinkedWorktree = (worktreePath) => existsSync(path.join(worktreePath, '.git'));

function hasUncommittedChanges(worktreePath) {
  // Without the first option git may write the index. Without the last two the user's config can
  // hide changes in a submodule, and untracked files that `git worktree remove` would delete.
  const changes = git(
    worktreePath, '--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none'
  );
  return changes !== '';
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

function realPathOf(folder) {
  try {
    // The native version also gives the real letter case, which macOS and Windows do not require.
    return realpathSync.native(folder);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

// Only the worktrees that git has registered. A cloned repo can carry a `state.json` and a folder
// with its own git config, and running git inside that folder could execute a command from it.
// Real paths, because `.worktrees` can be a link and git registers where it leads.
function taskWorktreeFolders(repoPath, taskIds) {
  const registered = new Set(listWorktrees(repoPath).map((worktree) => realPathOf(worktree.path)));
  registered.delete(null);
  return taskIds
    .map((id) => `.worktrees/task-${id}`)
    .filter((folder) => registered.has(realPathOf(path.join(repoPath, folder))));
}

function listWorktreeFiles(repoPath, folder) {
  // `-t` puts a tag and a space before each name: `git()` trims its output, and without the
  // tag it would cut the spaces that a first name can start with.
  const list = (...options) => git(path.join(repoPath, folder), '--no-optional-locks', 'ls-files', '-t', '-z', ...options)
    .split('\0')
    .filter((entry) => entry !== '')
    .map((entry) => `${folder}/${entry.slice(2)}`);
  // git can only enter the submodules for tracked files.
  return [...list('--cached', '--recurse-submodules'), ...list('--others', '--exclude-standard')];
}

/** Every file of the main tree that is not as in the last commit, new ones included. */
export function changedFiles(repoPath) {
  // `git()` trims its output, and the first status can start with a space: the line of
  // `--branch` goes before it. The user's config decides about submodules.
  const [, ...entries] = git(
    repoPath, '--no-optional-locks', 'status', '--porcelain', '--branch', '--no-renames', '--untracked-files=all', '-z'
  ).split('\0');
  return entries.filter((entry) => entry !== '').map((entry) => entry.slice('XY '.length));
}

// Without a date when the branch does not exist: for-each-ref also exits 0 then.
function lastCommitOf(repoPath, branch) {
  const ref = branchRef(branch);
  // The pattern also matches the branches nested under that name.
  const line = linesOf(git(repoPath, 'for-each-ref', '--format=%(refname) %(committerdate:unix)', ref))
    .find((entry) => entry.startsWith(`${ref} `));
  return line === undefined ? null : { path: ref, modifiedAt: Number(line.slice(ref.length + 1)) * 1000 };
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

// git reports a changed submodule as one folder, and a folder has no useful date. Without its own
// .git, the folder could carry a planted git config: see `taskWorktreeFolders`. An untracked
// repository ends in a slash, and git does not enter it either.
const isSubmodule = (repoPath, name) => !name.endsWith('/') && isLinkedWorktree(path.join(repoPath, name));

function changedFilesWithSubmodules(repoPath) {
  return changedFiles(repoPath).flatMap((name) => (
    isSubmodule(repoPath, name)
      ? changedFilesWithSubmodules(path.join(repoPath, name)).map((file) => `${name}/${file}`)
      : [name]
  ));
}

// A light run works in the main tree, and between two tasks only its commits are recent.
function lightActivity(repoPath, branch) {
  const files = changedFilesWithSubmodules(repoPath);
  return [newestOf(repoPath, files), lastCommitOf(repoPath, branch)];
}

/**
 * When and where a run last changed something: a run in another session leaves no other trace.
 * `lightBranch` is the branch of a run in light mode, and null in parallel mode.
 */
export function lastActivity(repoPath, taskIds, { now = new Date(), lightBranch = null } = {}) {
  const isRecent = ({ modifiedAt }) => now.getTime() - modifiedAt < INACTIVITY_LIMIT_MS;
  // Always the worktrees too: the commands compare `latestAt` with an earlier one to notice a change.
  const worktreeFiles = taskWorktreeFolders(repoPath, taskIds).flatMap((folder) => listWorktreeFiles(repoPath, folder));
  const changes = [
    newestOf(repoPath, [...listRunFiles(repoPath), ...worktreeFiles]),
    ...(lightBranch === null ? [] : lightActivity(repoPath, lightBranch)),
  ].filter((change) => change !== null);
  const newest = changes.reduce((latest, change) => (latest === null || change.modifiedAt > latest.modifiedAt ? change : latest), null);
  if (newest === null) return NO_ACTIVITY;
  return {
    active: isRecent(newest),
    latestAt: new Date(newest.modifiedAt).toISOString(),
    ageSeconds: Math.floor((now.getTime() - newest.modifiedAt) / 1000),
    path: newest.path,
  };
}
