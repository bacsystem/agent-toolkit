import { execFileSync } from 'node:child_process';

export function git(repoPath, ...args) {
  return execFileSync('git', ['-C', repoPath, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    // The default of 1 MB is too small for the file list of a large repo.
    maxBuffer: 1024 * 1024 * 1024,
  }).trim();
}

// The full ref name: a branch called like an option, or like a tag, cannot be read as one.
export const branchRef = (branch) => `refs/heads/${branch}`;
