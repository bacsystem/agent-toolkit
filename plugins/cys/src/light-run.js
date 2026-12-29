import { branchRef, git } from './git.js';
import { changedFiles } from './preflight.js';

const FULL_SHA_RE = /^[0-9a-f]{40,64}$/;

export const MODES = ['light', 'parallel'];

/** The mode of a run. States from 0.7.11 or earlier do not have it: only parallel existed. */
export const modeOf = ({ mode }) => mode ?? 'parallel';
export const isLight = (run) => modeOf(run) === 'light';

function assertBranchContains(repoPath, sha, branch) {
  if (!FULL_SHA_RE.test(sha)) {
    throw new Error(`checkpointSha must be a full commit hash, got ${JSON.stringify(sha)}`);
  }
  try {
    git(repoPath, 'merge-base', '--is-ancestor', sha, branchRef(branch));
  } catch (error) {
    // Exit code 1 is git's "no"; anything else means that git could not answer.
    if (error.status !== 1) throw new Error(`cannot compare ${sha} with ${branch}: ${error.stderr?.trim() || error.message}`);
    throw new Error(`${branch} no longer contains ${sha}, the last commit that this run recorded: was the branch rewritten?`);
  }
}

function assertOnBranch(repoPath, branch) {
  const current = git(repoPath, 'rev-parse', '--symbolic-full-name', 'HEAD');
  if (current !== branchRef(branch)) throw new Error(`${repoPath} is not on ${branch}: switch to it first`);
}

/** The commit where a task of a light run ends: the branch tip, once all its work is committed. */
export function finishedTaskSha(repoPath, { integrationBranch, checkpointSha }) {
  assertOnBranch(repoPath, integrationBranch);
  assertBranchContains(repoPath, checkpointSha, integrationBranch);
  const files = changedFiles(repoPath);
  if (files.length > 0) {
    throw new Error(`${repoPath} has uncommitted changes: ${files.map((file) => JSON.stringify(file)).join(', ')}. Commit them before recording the task`);
  }
  return git(repoPath, 'rev-parse', '--verify', `${branchRef(integrationBranch)}^{commit}`);
}

export function doneLine(taskId, fromSha, toSha) {
  const commits = fromSha === toSha ? 'no commits' : `commits ${fromSha.slice(0, 7)}..${toSha.slice(0, 7)}`;
  return `Task ${taskId}: complete (light mode, ${commits})`;
}

/** What a light run left after its last recorded task, and the task that comes next. */
export function interruptedWork({ repoPath, integrationBranch, checkpointSha }, remainingGraph) {
  assertBranchContains(repoPath, checkpointSha, integrationBranch);
  const log = git(repoPath, 'log', '--no-decorate', '--format=%h %s', `${checkpointSha}..${branchRef(integrationBranch)}`);
  const readyIds = Object.keys(remainingGraph).filter((id) => remainingGraph[id].length === 0).map(Number);
  return {
    nextTaskId: readyIds.length > 0 ? Math.min(...readyIds) : null,
    commits: log === '' ? [] : log.split('\n'),
    dirtyFiles: changedFiles(repoPath),
  };
}
