import { branchRef, git } from './git.js';
import { assertMerged } from './run-state.js';

const FULL_SHA_RE = /^[0-9a-f]{40,64}$/;

// Empty when the branch does not exist. for-each-ref also exits 0 then, so any
// other failure of git still throws instead of looking like a missing branch.
function branchTip(repoPath, branch) {
  const ref = branchRef(branch);
  const lines = git(repoPath, 'for-each-ref', '--format=%(refname) %(objectname)', ref).split('\n');
  // The pattern also matches branches nested under that name, such as task-1/wip.
  return lines.find((line) => line.startsWith(`${ref} `))?.slice(ref.length + 1) ?? '';
}

function mergedTips(repoPath, baseSha, integrationBranch) {
  const merges = git(
    repoPath, 'rev-list', '--first-parent', '--merges', '--parents', `${baseSha}..${branchRef(integrationBranch)}`
  );
  return new Set(merges.split('\n').map((line) => line.split(' ')[2]));
}

/** The tasks of a run that git shows as merged although its state does not say so. */
export function findMergedTasks({ repoPath, integrationBranch, baseSha, tasks = {} }) {
  // A state from 0.7.8 or earlier: without the start of the run, an old task-1 looks like this one's.
  if (baseSha === undefined) return [];
  if (!FULL_SHA_RE.test(baseSha)) {
    throw new Error(`baseSha must be a full commit hash, got ${JSON.stringify(baseSha)}`);
  }
  assertMerged(repoPath, baseSha, integrationBranch);

  const tips = mergedTips(repoPath, baseSha, integrationBranch);
  return Object.entries(tasks)
    .filter(([, { status }]) => status !== 'done')
    .map(([id]) => ({ id: Number(id), headSha: branchTip(repoPath, `task-${id}`) }))
    .filter(({ headSha }) => tips.has(headSha));
}
