import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { listInstalledAgents } from '../src/installed-agents.js';

function baseWith(t, files) {
  const base = mkdtempSync(path.join(tmpdir(), 'agents-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const folder = path.join(base, '.claude', 'agents');
  mkdirSync(folder, { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(folder, name), content);
  return base;
}

test('reads the declared name: quoted, with CRLF, sorted and without duplicates across folders', (t) => {
  const home = baseWith(t, { 'b.md': '---\nname: "qa"\n---\n', 'a.md': "---\r\ndescription: x\r\nname: 'go-dev'\r\n---\r\n" });
  const project = baseWith(t, { 'qa.md': '---\nname: qa\n---\n' });
  assert.deepEqual(listInstalledAgents([home, project, '/does/not/exist']), ['go-dev', 'qa']);
});

test('a file without a declared name is not an agent, even if its body mentions one', (t) => {
  const base = baseWith(t, {
    'README.md': '# Agents\nname: fake\n',
    'no-name.md': '---\ndescription: x\n---\nname: fake\n',
    'unclosed.md': '---\nname: fake\n',
    'nested.md': '---\nhooks:\n  name: fake\n---\n',
  });
  assert.deepEqual(listInstalledAgents([base]), []);
});

test('follows symlinks, as the installer creates them, and skips broken ones, pipes and huge files', (t) => {
  const source = baseWith(t, { 'qa.md': '---\nname: qa\n---\n' });
  const base = baseWith(t, { 'huge.md': `---\nname: huge\n---\n${'x'.repeat(1024 * 1024)}` });
  const folder = path.join(base, '.claude', 'agents');
  symlinkSync(path.join(source, '.claude', 'agents', 'qa.md'), path.join(folder, 'qa.md'));
  symlinkSync(path.join(source, 'missing.md'), path.join(folder, 'broken.md'));
  if (process.platform !== 'win32') execFileSync('mkfifo', [path.join(folder, 'pipe.md')]);
  assert.deepEqual(listInstalledAgents([base]), ['qa']);
});
