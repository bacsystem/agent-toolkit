import { execFileSync } from 'node:child_process';

// Neither a command named in a config nor a repository hidden in a plain folder is trusted.
const SAFE_CONFIG = ['-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit'];

export function git(repoPath, ...args) {
  return execFileSync('git', [...SAFE_CONFIG, '-C', repoPath, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    // The default of 1 MB is too small for the file list of a large repo.
    maxBuffer: 1024 * 1024 * 1024,
  }).trim();
}

// The full ref name: a branch called like an option, or like a tag, cannot be read as one.
export const branchRef = (branch) => `refs/heads/${branch}`;
