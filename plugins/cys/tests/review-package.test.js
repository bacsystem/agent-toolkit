import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, '..', 'bin', 'review-package.js');

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}

function makeRepoWithTwoCommits() {
  const repo = mkdtempSync(path.join(tmpdir(), 'review-package-'));
  execFileSync('git', ['init', repo], { encoding: 'utf8' });
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'user.name', 'Test');
  writeFileSync(path.join(repo, 'a.txt'), 'first\n');
  git(repo, 'add', 'a.txt');
  git(repo, 'commit', '-m', 'feat: first');
  const baseSha = git(repo, 'rev-parse', 'HEAD');
  writeFileSync(path.join(repo, 'a.txt'), 'first\nsecond\n');
  git(repo, 'add', 'a.txt');
  git(repo, 'commit', '-m', 'feat: second');
  const headSha = git(repo, 'rev-parse', 'HEAD');
  return { repo, baseSha, headSha };
}

test('escribe el paquete de review con commits, stat y diff, e imprime su ruta', () => {
  const { repo, baseSha, headSha } = makeRepoWithTwoCommits();
  const outDir = path.join(repo, '.cys');

  const stdout = execFileSync('node', [cli, repo, baseSha, headSha, outDir], { encoding: 'utf8' }).trim();

  const expected = path.resolve(outDir, `review-${baseSha.slice(0, 7)}..${headSha.slice(0, 7)}.diff`);
  assert.equal(stdout, expected);
  assert.ok(existsSync(stdout));
  const content = readFileSync(stdout, 'utf8');
  assert.ok(content.includes('feat: second'), 'la lista de commits del rango debe estar');
  assert.ok(!content.includes('feat: first'), 'el commit base queda fuera del rango base..head');
  assert.ok(content.includes('a.txt'), 'el stat debe nombrar el archivo tocado');
  assert.ok(content.includes('+second'), 'el diff completo debe estar incluido');
});

test('falla ruidosamente con SHAs inválidos o args faltantes', () => {
  const { repo } = makeRepoWithTwoCommits();
  assert.throws(() => execFileSync('node', [cli], { encoding: 'utf8', stdio: 'pipe' }));
  assert.throws(() =>
    execFileSync('node', [cli, repo, 'deadbeef', 'cafebabe', path.join(repo, '.cys')], {
      encoding: 'utf8',
      stdio: 'pipe',
    })
  );
});

test('deja fuera del diff los archivos generados (wrappers, lockfiles, linguist-generated) y los lista aparte', () => {
  const { repo, baseSha } = makeRepoWithTwoCommits();
  writeFileSync(path.join(repo, 'mvnw'), '#!/bin/sh\necho wrapper-body-should-not-be-in-diff\n');
  writeFileSync(path.join(repo, 'package-lock.json'), '{"lockfileVersion": 3, "marker": "lock-body-should-not-be-in-diff"}\n');
  writeFileSync(path.join(repo, 'schema.gen.ts'), 'export const generatedMarker = 1;\n');
  writeFileSync(path.join(repo, '.gitattributes'), 'schema.gen.ts linguist-generated=true\n');
  writeFileSync(path.join(repo, 'src.js'), 'export const real = 1;\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'feat: scaffolding');
  const headSha = git(repo, 'rev-parse', 'HEAD');

  const pkg = execFileSync('node', [cli, repo, baseSha, headSha, path.join(repo, '.cys')], { encoding: 'utf8' }).trim();
  const content = readFileSync(pkg, 'utf8');

  assert.ok(content.includes('+export const real = 1;'), 'el código real sigue en el diff');
  assert.ok(!content.includes('wrapper-body-should-not-be-in-diff'), 'mvnw no va en el diff');
  assert.ok(!content.includes('lock-body-should-not-be-in-diff'), 'package-lock.json no va en el diff');
  assert.ok(!content.includes('generatedMarker'), 'un archivo linguist-generated no va en el diff');
  assert.ok(content.includes('+schema.gen.ts linguist-generated=true'), '.gitattributes sí se revisa');
  const omitted = content.split('## Omitted from the diff')[1].split('## Diff')[0];
  for (const f of ['mvnw', 'package-lock.json', 'schema.gen.ts']) {
    assert.ok(omitted.includes(`- "${f}"`), `${f} debe estar en la lista de omitidos`);
    assert.ok(content.split('## Stat')[1].split('## Omitted')[0].includes(f), `${f} sigue contando en el stat`);
  }
});

test('sin archivos generados la sección de omitidos dice None', () => {
  const { repo, baseSha, headSha } = makeRepoWithTwoCommits();
  const pkg = execFileSync('node', [cli, repo, baseSha, headSha, path.join(repo, '.cys')], { encoding: 'utf8' }).trim();
  assert.match(readFileSync(pkg, 'utf8'), /## Omitted from the diff[^\n]*\n\nNone\n/);
});

test('los nombres excluidos son literales (un asterisco en el nombre no se vuelve glob) y cada omitido dice su motivo', () => {
  const { repo, baseSha } = makeRepoWithTwoCommits();
  writeFileSync(path.join(repo, 'mvnw'), '#!/bin/sh\nwrapper-marker\n');
  writeFileSync(path.join(repo, 'm*nw'), 'star-file-marker\n');
  writeFileSync(path.join(repo, 'gen.ts'), 'attr-marker\n');
  writeFileSync(path.join(repo, '.gitattributes'), 'gen.ts linguist-generated=true\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'feat: odd names');
  const headSha = git(repo, 'rev-parse', 'HEAD');
  const pkg = execFileSync('node', [cli, repo, baseSha, headSha, path.join(repo, '.cys')], { encoding: 'utf8' }).trim();
  const content = readFileSync(pkg, 'utf8');
  assert.ok(content.includes('+star-file-marker'), 'm*nw no es generado y debe estar en el diff');
  assert.ok(!content.includes('wrapper-marker'));
  const oid = git(repo, 'rev-parse', `${headSha}:mvnw`);
  assert.ok(content.includes(`- "mvnw" (generated by pattern)\n  read with: git -C '${repo}' show ${oid}`), 'cada omitido trae su git show por OID, sin el nombre');
  assert.ok(content.includes('- "gen.ts" (linguist-generated in .gitattributes)'));
});

test('honra un linguist-generated que la tarea añadió en su propio commit aunque el checkout no lo tenga (git >= 2.40)', () => {
  const { repo, baseSha } = makeRepoWithTwoCommits();
  git(repo, 'switch', '-c', 'task-1');
  writeFileSync(path.join(repo, 'gen.ts'), 'attr-only-in-head\n');
  writeFileSync(path.join(repo, '.gitattributes'), 'gen.ts linguist-generated=true\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'feat: generated');
  const headSha = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'switch', '-'); // el checkout vuelve a la base, sin .gitattributes
  const pkg = execFileSync('node', [cli, repo, baseSha, headSha, path.join(repo, '.cys')], { encoding: 'utf8' }).trim();
  const content = readFileSync(pkg, 'utf8');
  const gitVersion = execFileSync('git', ['--version'], { encoding: 'utf8' }).match(/(\d+)\.(\d+)/);
  const supportsSource = Number(gitVersion[1]) > 2 || (Number(gitVersion[1]) === 2 && Number(gitVersion[2]) >= 40);
  if (supportsSource) {
    assert.ok(!content.includes('attr-only-in-head'), 'el atributo del commit revisado se honra');
    assert.ok(content.includes('- "gen.ts" (linguist-generated in .gitattributes)'));
  } else {
    assert.ok(content.includes('attr-only-in-head'), 'git viejo: se cae al checkout');
  }
});

test('un omitido no arrastra por prefijo a un archivo del mismo nombre de carpeta, y un archivo generado borrado se marca sin comando', () => {
  const { repo, baseSha } = makeRepoWithTwoCommits();
  writeFileSync(path.join(repo, 'mvnw'), '#!/bin/sh\nwrapper-marker\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'feat: wrapper');
  const midSha = git(repo, 'rev-parse', 'HEAD');
  execFileSync('git', ['-C', repo, 'rm', '-q', 'mvnw']);
  writeFileSync(path.join(repo, 'real.js'), 'export const kept = 1;\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'feat: drop wrapper');
  const headSha = git(repo, 'rev-parse', 'HEAD');
  const pkg = execFileSync('node', [cli, repo, midSha, headSha, path.join(repo, '.cys')], { encoding: 'utf8' }).trim();
  const content = readFileSync(pkg, 'utf8');
  assert.ok(content.includes('+export const kept = 1;'));
  assert.ok(!content.includes('wrapper-marker'));
  const baseOid = git(repo, 'rev-parse', `${midSha}:mvnw`);
  assert.ok(content.includes(`- "mvnw" (generated by pattern; deleted in the reviewed commit, the command shows its previous content)\n  read with: git -C '${repo}' show ${baseOid}`));
  assert.ok(baseSha !== headSha);
});

test('renombrar un archivo normal a un nombre generado deja la eliminación del origen en el diff', () => {
  const { repo, baseSha, headSha: midSha } = makeRepoWithTwoCommits();
  execFileSync('git', ['-C', repo, 'mv', 'a.txt', 'mvnw']);
  git(repo, 'commit', '-m', 'refactor: hide as wrapper');
  const headSha = git(repo, 'rev-parse', 'HEAD');
  const pkg = execFileSync('node', [cli, repo, midSha, headSha, path.join(repo, '.cys')], { encoding: 'utf8' }).trim();
  const content = readFileSync(pkg, 'utf8');
  assert.ok(content.includes('-second'), 'la eliminación de a.txt se ve en el diff');
  assert.ok(content.includes('deleted file mode') || content.includes('--- a/a.txt'));
  assert.ok(content.includes('- "mvnw" (generated by pattern)'));
  assert.ok(baseSha !== headSha);
});

test('un enlace simbólico con nombre generado no se omite, y un nombre con BOM no rompe la lista', () => {
  const { repo, baseSha } = makeRepoWithTwoCommits();
  execFileSync('ln', ['-s', 'a.txt', path.join(repo, 'mvnw')]);
  writeFileSync(path.join(repo, '\uFEFFbom.txt'), 'bom-marker\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'feat: symlink and bom');
  const headSha = git(repo, 'rev-parse', 'HEAD');
  const pkg = execFileSync('node', [cli, repo, baseSha, headSha, path.join(repo, '.cys')], { encoding: 'utf8' }).trim();
  const content = readFileSync(pkg, 'utf8');
  assert.ok(content.includes('+a.txt'), 'el destino del symlink mvnw se ve en el diff');
  assert.ok(!content.includes('- "mvnw"'), 'el symlink no está en los omitidos');
  assert.ok(content.includes('+bom-marker'));
});

test('un symlink borrado con nombre generado se queda en el diff, y pnpm-lock.yaml se omite', () => {
  const { repo, baseSha } = makeRepoWithTwoCommits();
  execFileSync('ln', ['-s', 'a.txt', path.join(repo, 'mvnw')]);
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'feat: symlink');
  const midSha = git(repo, 'rev-parse', 'HEAD');
  execFileSync('git', ['-C', repo, 'rm', '-q', 'mvnw']);
  writeFileSync(path.join(repo, 'pnpm-lock.yaml'), 'lockfileVersion: 9\npnpm-marker: 1\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'feat: drop symlink, add lock');
  const headSha = git(repo, 'rev-parse', 'HEAD');
  const content = readFileSync(execFileSync('node', [cli, repo, midSha, headSha, path.join(repo, '.cys')], { encoding: 'utf8' }).trim(), 'utf8');
  assert.ok(content.includes('-a.txt'), 'la eliminación del symlink sigue en el diff');
  assert.ok(!content.includes('- "mvnw"'));
  assert.ok(!content.includes('pnpm-marker'));
  assert.ok(content.includes('- "pnpm-lock.yaml" (generated by pattern)'));
  assert.ok(baseSha !== headSha);
});
