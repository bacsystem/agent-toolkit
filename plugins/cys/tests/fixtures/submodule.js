import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export function addSubmodule(folder, name) {
  const source = mkdtempSync(path.join(tmpdir(), 'submodule-'));
  const git = (cwd, ...args) => execFileSync('git', [
    '-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'protocol.file.allow=always', ...args,
  ], { encoding: 'utf8', stdio: 'pipe' });
  git(source, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(source, 'a.js'), 'x');
  git(source, 'add', '.');
  git(source, 'commit', '-q', '-m', 'lib');
  git(folder, 'submodule', 'add', '-q', source, name);
  git(folder, 'commit', '-q', '-m', 'add a submodule');
}
