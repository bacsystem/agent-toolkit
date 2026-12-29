import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { git } from '../src/git.js';

const makeFolder = () => mkdtempSync(path.join(tmpdir(), 'git-'));

test('git never runs the fsmonitor command that a config names', () => {
  const dir = makeFolder();
  const marker = path.join(dir, 'executed');
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'config', 'core.fsmonitor', `touch "${marker}"; false`]);
  git(dir, 'status', '--porcelain');
  assert.equal(existsSync(marker), false);
});

test('git does not take a plain folder that looks like a bare repository as one', () => {
  const dir = makeFolder();
  execFileSync('git', ['init', '-q', '--bare', dir]);
  assert.throws(() => git(dir, 'rev-parse', '--git-dir'));
});
