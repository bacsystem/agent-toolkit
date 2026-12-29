#!/usr/bin/env node
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const [, , repoPath, baseSha, headSha, outDir] = process.argv;
if (!repoPath || !baseSha || !headSha || !outDir) {
  console.error('Usage: node bin/review-package.js <repoPath> <baseSha> <headSha> <outDir>');
  process.exit(1);
}

// Other agents write these values: one that starts with a dash would reach git as an option,
// and `--output=<file>` makes git write that file.
for (const [name, value] of Object.entries({ baseSha, headSha })) {
  if (!/^[0-9a-f]{7,64}$/.test(value)) {
    console.error(`${name} must be 7 to 64 lowercase hex characters, got ${JSON.stringify(value)}`);
    process.exit(1);
  }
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
  /(^|\/)(yarn|bun)\.lock(b)?$/,
  /(^|\/)pnpm-lock\.yaml$/,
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

// Lista de nombres como bytes: un nombre que no es UTF-8 válido no sobrevive el viaje
// string → pathspec, así que en ese caso no se omite nada y el diff va entero.
function changedFiles() {
  const raw = execFileSync('git', ['-C', repoPath, 'diff', '--no-renames', '--name-only', '-z', '--end-of-options', `${baseSha}..${headSha}`], { maxBuffer: 1024 * 1024 * 1024 });
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
    if (!Buffer.from(decoded, 'utf8').equals(raw)) return { files: [], lossless: false };
    return { files: decoded.split('\0').filter(Boolean), lossless: true };
  } catch {
    return { files: [], lossless: false };
  }
}

// Blob real en headSha: un gitlink (submódulo) o un árbol nunca se omite. Un error de git
// aquí sale ruidoso, no se traga.
function blobOid(file, revision = headSha) {
  const entries = git('--literal-pathspecs', 'ls-tree', '-z', '--full-tree', revision, '--', file).split('\0').filter(Boolean);
  for (const entry of entries) {
    const m = /^(\d+) (\w+) ([0-9a-f]+)\t(.*)$/s.exec(entry);
    // Solo archivos regulares: un enlace simbólico, un submódulo o un árbol se quedan en el diff.
    if (m && m[4] === file) return m[2] === 'blob' && (m[1] === '100644' || m[1] === '100755') ? m[3] : 'not-a-blob';
  }
  return null; // no existe en esa revisión
}

// Qué se puede omitir y cómo leerlo: un archivo regular presente en headSha se lee por su
// OID; uno borrado se resuelve contra baseSha (solo si allí era regular) y se lee por el OID
// de la base. Lo que no es regular en ninguna de las dos se queda en el diff.
function omissionOf(file) {
  const head = blobOid(file, headSha);
  if (head === 'not-a-blob') return null;
  if (head) return { oid: head, state: 'present' };
  const base = blobOid(file, baseSha);
  if (!base || base === 'not-a-blob') return null;
  return { oid: base, state: 'deleted' };
}

// Respeta `linguist-generated` de .gitattributes: la marca que GitHub usa para plegar
// archivos generados en su propia vista del diff.
// Lee los atributos del commit revisado (headSha), no del checkout actual: la rama de
// integración aún no tiene el .gitattributes que la tarea pueda haber añadido. `--source`
// existe desde git 2.40; con un git más viejo se cae al checkout, como antes.
function linguistGeneratedAmong(files) {
  if (files.length === 0) return new Set();
  let out;
  try {
    out = git('check-attr', `--source=${headSha}`, '-z', 'linguist-generated', '--', ...files);
  } catch {
    out = git('check-attr', '-z', 'linguist-generated', '--', ...files);
  }
  const marked = new Set();
  const fields = out.split('\0');
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const value = fields[i + 2];
    if (value !== 'unspecified' && value !== 'unset' && value !== 'false') marked.add(fields[i]);
  }
  return marked;
}

// El revisor no arma comandos con nombres que escribió otro agente: el nombre se muestra
// codificado como JSON y el comando de lectura va en su propia línea y usa el OID del blob,
// que no contiene el nombre. Un archivo borrado en headSha no tiene nada que leer.
function shellQuote(text) {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

function describeOmitted(o) {
  const state = o.state === 'deleted' ? '; deleted in the reviewed commit, the command shows its previous content' : '';
  return `- ${JSON.stringify(o.file)} (${o.reason}${state})\n  read with: git -C ${shellQuote(repoPath)} show ${o.oid}`;
}

let commits, stat, diff, omitted;
try {
  commits = git('log', '--oneline', '--end-of-options', `${baseSha}..${headSha}`);
  stat = git('diff', '--no-renames', '--stat', '--summary', '--end-of-options', `${baseSha}..${headSha}`);
  const { files, lossless } = changedFiles();
  let marked;
  try {
    marked = linguistGeneratedAmong(files);
  } catch (error) {
    // Miles de archivos cambiados desbordan la lista de argumentos (E2BIG): sin filtro, el
    // diff va entero antes que perder un archivo.
    if (error.code !== 'E2BIG') throw error;
    marked = null;
  }
  if (marked === null) {
    omitted = [];
    diff = git('diff', '--no-renames', '--end-of-options', `${baseSha}..${headSha}`);
  } else {
  // Un nombre con caracteres de control no se excluye: su contenido se queda en el diff.
  omitted = files
    .filter((f) => isGenerated(f, marked) && !/[\x00-\x1f\x7f]/.test(f))
    .map((f) => ({ file: f, reason: marked.has(f) ? 'linguist-generated in .gitattributes' : 'generated by pattern', ...omissionOf(f) }))
    .filter((o) => o.oid);
  // El diff se pide por la lista explícita de incluidos, con pathspecs literales y sin
  // detección de renombres: así un omitido nunca arrastra por prefijo a un archivo que sí
  // hay que revisar, y el origen de un renombre hacia un nombre generado sigue en el diff.
  const omittedSet = new Set(omitted.map((o) => o.file));
  const included = files.filter((f) => !omittedSet.has(f));
  if (!lossless) {
    diff = git('diff', '--no-renames', '--end-of-options', `${baseSha}..${headSha}`);
  } else {
    diff = included.length > 0
      ? git('diff', '--no-renames', '--end-of-options', `${baseSha}..${headSha}`, '--', ...included.map((f) => `:(top,literal)${f}`))
      : '';
  }
  }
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
    omitted.length > 0 ? omitted.map(describeOmitted).join('\n') : 'None',
    '',
    '## Diff',
    '',
    diff,
  ].join('\n')
);
console.log(pkgPath);
