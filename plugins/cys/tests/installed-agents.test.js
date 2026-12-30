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

const agentText = (name) => `---\nname: ${name}\n---\n`;

function addAgent(base, relativePath, name) {
  const file = path.join(base, '.claude', 'agents', relativePath);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, agentText(name));
}

test('reads the subfolders at any depth, as Claude Code does, and only .md files', (t) => {
  const base = baseWith(t, { 'top.md': agentText('top') });
  addAgent(base, 'team/one.md', 'one');
  addAgent(base, 'team/deep/two.md', 'two');
  addAgent(base, '.hidden/three.md', 'three');
  addAgent(base, 'team/upper.MD', 'upper');
  assert.deepEqual(listInstalledAgents([base]), ['one', 'three', 'top', 'two']);
});

test('reads a linked folder, and a link to its own parent does not loop', (t) => {
  const shared = baseWith(t, { 'qa.md': agentText('qa') });
  const base = baseWith(t, { 'top.md': agentText('top') });
  const folder = path.join(base, '.claude', 'agents');
  symlinkSync(path.join(shared, '.claude', 'agents'), path.join(folder, 'shared'), 'junction');
  symlinkSync(folder, path.join(folder, 'loop'), 'junction');
  assert.deepEqual(listInstalledAgents([base]), ['qa', 'top']);
});

test('stops at 200 folders per base, nearest first, because a link may point to a whole disk', (t) => {
  const base = baseWith(t, { 'top.md': agentText('top') });
  for (let i = 0; i < 250; i += 1) addAgent(base, `f${String(i).padStart(3, '0')}/deep/a.md`, `deep-${i}`);
  addAgent(base, 'f000/near.md', 'near');
  const other = baseWith(t, { 'other.md': agentText('other') });
  assert.deepEqual(listInstalledAgents([base, other]), ['near', 'other', 'top']);
});

test('looks at 5,000 entries per base at most, so a repo full of links cannot stall the session start', (t) => {
  const base = baseWith(t, { 'a.md': agentText('first') });
  const folder = path.join(base, '.claude', 'agents');
  for (let i = 0; i < 5000; i += 1) writeFileSync(path.join(folder, `b${String(i).padStart(4, '0')}`), '');
  writeFileSync(path.join(folder, 'z.md'), agentText('beyond-the-limit'));
  assert.deepEqual(listInstalledAgents([base]), ['first']);
});

test('reads only the start of each file: the name is in the frontmatter', (t) => {
  const base = baseWith(t, {
    'long.md': `${agentText('long')}${'x'.repeat(100 * 1024)}`,
    'late.md': `---\n${'a: b\n'.repeat(10 * 1024)}name: late\n---\n`,
  });
  assert.deepEqual(listInstalledAgents([base]), ['long']);
});

test('a line cut by the read limit does not pass for the closing fence', (t) => {
  const limit = 16 * 1024;
  const start = '---\nname: cut\n';
  const upTo = (fence) => `${start}${'#'.repeat(limit - start.length - fence.length)}${fence}`;
  const base = baseWith(t, {
    'cut.md': `${upTo('\n---')}not-a-fence\n`,
    'whole.md': `${upTo('\n---\n').replace('name: cut', 'name: all')}body`,
    'exact.md': upTo('\n---').replace('name: cut', 'name: end'),
  });
  assert.deepEqual(listInstalledAgents([base]), ['all', 'end']);
});
