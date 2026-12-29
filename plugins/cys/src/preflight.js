import { existsSync } from 'node:fs';
import { branchRef, git } from './git.js';

const LOCAL_TASK_REF_RE = /^refs\/heads\/task-(\d+)(?:\/|$)/;
// The task branches of any run may be deleted, and a remote's HEAD is only an alias of
// another ref: none of them proves that the work is kept somewhere else.
const NOT_A_HOLDER_RE = /^refs\/(?:heads|remotes\/[^/]+)\/task-\d+(?:\/|$)|^refs\/remotes\/[^/]+\/HEAD$/;

const linesOf = (output) => output.split('\n').filter((line) => line !== '');

function refsHolding(repoPath, headSha) {
  const refs = git(repoPath, 'for-each-ref', '--contains', headSha, '--format=%(refname)', 'refs/heads', 'refs/remotes');
  return linesOf(refs).filter((ref) => !NOT_A_HOLDER_RE.test(ref));
}

function worktreePathsByRef(repoPath) {
  const entries = git(repoPath, 'worktree', 'list', '--porcelain').split('\n\n').map((entry) => {
    const lines = entry.split('\n');
    const valueOf = (key) => lines.find((line) => line.startsWith(`${key} `))?.slice(key.length + 1);
    return [valueOf('branch'), valueOf('worktree')];
  });
  return new Map(entries.filter(([ref]) => ref !== undefined));
}

function hasUncommittedChanges(worktreePath) {
  // Without the first option git may write the index. Without the last one the user's config can
  // hide untracked files, and `git worktree remove` would delete them.
  return git(worktreePath, '--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal') !== '';
}

function inspectWorktree(worktreePath) {
  const missing = !existsSync(worktreePath);
  return { path: worktreePath, dirty: !missing && hasUncommittedChanges(worktreePath), missing };
}

/** The local branches that stop a run from creating `task-<id>`, and whether their work is kept elsewhere. */
export function findTaskBranches(repoPath, taskIds) {
  const ids = new Set(taskIds.map(String));
  const branches = linesOf(git(repoPath, 'for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads'))
    .map((line) => line.split(' '))
    .filter(([, ref]) => ids.has(LOCAL_TASK_REF_RE.exec(ref)?.[1]));
  if (branches.length === 0) return [];

  const worktreePaths = worktreePathsByRef(repoPath);
  return branches.map(([headSha, ref]) => {
    const mergedInto = refsHolding(repoPath, headSha);
    const worktree = worktreePaths.has(ref) ? inspectWorktree(worktreePaths.get(ref)) : null;
    const group = mergedInto.length > 0 && !worktree?.dirty ? 'merged' : 'unmerged';
    return { branch: ref.slice(branchRef('').length), headSha, group, mergedInto, worktree };
  });
}
