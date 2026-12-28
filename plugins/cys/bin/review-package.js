#!/usr/bin/env node
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const [, , repoPath, baseSha, headSha, outDir] = process.argv;
if (!repoPath || !baseSha || !headSha || !outDir) {
  console.error('Usage: node bin/review-package.js <repoPath> <baseSha> <headSha> <outDir>');
  process.exit(1);
}

// Archivos que un revisor nunca debería leer línea a línea: wrappers de build, lockfiles y
// bundles minificados. Primera corrida real (2026-12-27): el paquete de la tarea de andamiaje
// pesó 126 KB porque `mvnw`, `mvnw.cmd` y el wrapper de Maven iban enteros en el diff.
// Siguen contando en el stat y se listan aparte; solo su contenido queda fuera.
export const GENERATED_PATTERNS = [
  /(^|\/)mvnw(\.cmd)?$/,
  /(^|\/)gradlew(\.bat)?$/,
  /(^|\/)\.mvn\/wrapper\//,
  /(^|\/)gradle\/wrapper\//,
  /(^|\/)(package-lock|npm-shrinkwrap)\.json$/,
  /(^|\/)(yarn|pnpm-lock|bun)\.lock(b)?$/,
  /(^|\/)(Cargo|poetry|Gemfile|composer|Pipfile)\.lock$/,
  /(^|\/)go\.sum$/,
  /\.min\.(js|css)$/,
  /\.(jar|war|zip|png|jpg|jpeg|gif|pdf|woff2?|ttf)$/,
];

export function isGenerated(file, linguistGenerated = new Set()) {
  return linguistGenerated.has(file) || GENERATED_PATTERNS.some((re) => re.test(file));
}

// execFile (sin shell) con -C: los SHAs y rutas llegan de otros agentes — nada se
// interpola en una línea de shell.
function git(...args) {
  return execFileSync('git', ['-C', repoPath, ...args], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });
}

// Respeta `linguist-generated` de .gitattributes: la marca que GitHub usa para plegar
// archivos generados en su propia vista del diff.
function linguistGeneratedAmong(files) {
  if (files.length === 0) return new Set();
  const out = git('check-attr', 'linguist-generated', '--', ...files);
  const marked = new Set();
  for (const line of out.split('\n')) {
    const m = /^(.*): linguist-generated: (.*)$/.exec(line);
    if (m && m[2] !== 'unspecified' && m[2] !== 'unset' && m[2] !== 'false') marked.add(m[1]);
  }
  return marked;
}

let commits, stat, diff, omitted;
try {
  commits = git('log', '--oneline', `${baseSha}..${headSha}`);
  stat = git('diff', '--stat', `${baseSha}..${headSha}`);
  const files = git('diff', '--name-only', `${baseSha}..${headSha}`).split('\n').filter(Boolean);
  const marked = linguistGeneratedAmong(files);
  omitted = files.filter((f) => isGenerated(f, marked));
  const excludes = omitted.map((f) => `:(exclude,top)${f}`);
  diff = git('diff', `${baseSha}..${headSha}`, '--', '.', ...excludes);
} catch (error) {
  console.error(error.stderr?.toString() || error.message);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const pkgPath = resolve(outDir, `review-${baseSha.slice(0, 7)}..${headSha.slice(0, 7)}.diff`);
writeFileSync(
  pkgPath,
  [
    `# Review package: ${baseSha} -> ${headSha}`,
    '',
    '## Commits',
    '',
    commits.trimEnd(),
    '',
    '## Stat',
    '',
    stat.trimEnd(),
    '',
    '## Omitted from the diff (generated files; still counted in the stat)',
    '',
    omitted.length > 0 ? omitted.map((f) => `- ${f}`).join('\n') : 'None',
    '',
    '## Diff',
    '',
    diff,
  ].join('\n')
);
console.log(pkgPath);
