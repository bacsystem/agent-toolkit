import { globMatch } from './glob-match.js';

const HEADING_RE = /^(#+)\s+(.*)$/;
const OWNERSHIP_TITLE_RE = /propiedad de archivos|file ownership/i;
const BULLET_ROW_RE = /^\s*[-*]\s+([^→:]+)(?:→|:)(.+)$/;
const TABLE_ROW_RE = /^\s*\|([^|]+)\|([^|]+)\|/;
const TABLE_SEPARATOR_RE = /^\s*\|[\s:|-]+$/;

const CODE_FILE_PATTERNS = [
  '*.java', '*.kt', '*.go', '*.ts', '*.tsx', '*.js', '*.mjs', '*.cjs', '*.py', '*.sql', '*.rs', '*.cs',
  'src/**', 'app/**', 'internal/**', 'cmd/**', 'lib/**', 'pkg/**',
];

function extractOwnershipLines(contextText) {
  const lines = contextText.split(/\r?\n/);
  const start = lines.findIndex((line) => OWNERSHIP_TITLE_RE.test(line.match(HEADING_RE)?.[2] ?? ''));
  if (start === -1) return [];
  const sectionLevel = lines[start].match(HEADING_RE)[1].length;
  const section = lines.slice(start + 1);
  const end = section.findIndex((line) => (line.match(HEADING_RE)?.[1].length ?? Infinity) <= sectionLevel);
  return end === -1 ? section : section.slice(0, end);
}

function parsePaths(text) {
  return text.replaceAll('`', '').split(',').map((part) => part.trim()).filter(Boolean);
}

export function parseOwnership(contextText) {
  const ownership = new Map();
  const lines = extractOwnershipLines(contextText);
  lines.forEach((line, index) => {
    const isTableHeader = TABLE_SEPARATOR_RE.test(lines[index + 1] ?? '');
    if (TABLE_SEPARATOR_RE.test(line) || isTableHeader) return;
    const row = line.match(TABLE_ROW_RE) ?? line.match(BULLET_ROW_RE);
    if (!row) return;
    const role = row[1].replaceAll('`', '').trim();
    ownership.set(role, [...(ownership.get(role) ?? []), ...parsePaths(row[2])]);
  });
  return ownership;
}

function matchesAny(patterns, file) {
  return patterns.some((pattern) => globMatch(pattern, file));
}

function findAgentType(role, registry) {
  if (Object.hasOwn(registry, role)) return role;
  const aliased = Object.keys(registry).find((name) => matchesAny(registry[name].aliases ?? [], role));
  return aliased ?? role;
}

export function resolveRole(role, registry, installed) {
  const agent = findAgentType(role, registry);
  return installed.includes(agent) ? agent : null;
}

function ownsFile(ownedPaths, file) {
  return ownedPaths.some((ownedPath) => {
    // globMatch normalizes the file but not the pattern, and people write `./infra/`.
    const pattern = ownedPath.replace(/^\.?\//, '').replace(/\/$/, '');
    return globMatch(pattern, file) || globMatch(`${pattern}/**`, file);
  });
}

function compareCandidates(a, b) {
  return b.hits - a.hits
    || Number(b.isDeveloper) - Number(a.isDeveloper)
    || Number(b.inRepoTree) - Number(a.inRepoTree)
    || (a.name < b.name ? -1 : 1);
}

function pickWinner(candidates) {
  if (candidates.length === 0) return null;
  const [winner, runnerUp] = candidates.toSorted(compareCandidates);
  if (runnerUp?.hits !== winner.hits) return { ...winner, tieNote: '' };
  return { ...winner, tieNote: ` (tie → ${winner.isDeveloper ? 'developer' : 'alphabetical'})` };
}

function assignByOwnership(files, { registry, ownership, installed }) {
  const candidates = [...ownership].map(([role, ownedPaths]) => {
    const agent = resolveRole(role, registry, installed);
    return {
      name: role,
      agent,
      hits: files.filter((file) => ownsFile(ownedPaths, file)).length,
      isDeveloper: registry[agent]?.role === 'developer',
      inRepoTree: false,
    };
  });
  const winner = pickWinner(candidates.filter(({ hits }) => hits > 0));
  if (!winner) return null;
  const notInstalled = winner.agent === null ? ' → not installed' : '';
  return {
    agent: winner.agent,
    reason: `context file: ${winner.name} owns ${winner.hits}/${files.length} files${notInstalled}${winner.tieNote}`,
  };
}

function assignByStack(files, { registry, installed, repoFiles }) {
  const hasCode = files.some((file) => matchesAny(CODE_FILE_PATTERNS, file));
  const candidates = Object.entries(registry)
    .filter(([, { signals }]) => signals)
    .map(([name, { role, signals }]) => ({
      name,
      hits: files.filter((file) => matchesAny(signals, file)).length,
      isDeveloper: role === 'developer',
      inRepoTree: repoFiles.some((file) => matchesAny(signals, file)),
    }))
    .filter(({ hits, isDeveloper, inRepoTree }) => hits > 0 || (hasCode && isDeveloper && inRepoTree));
  const winner = pickWinner(candidates);
  if (!winner) return null;
  if (!installed.includes(winner.name)) {
    return { agent: null, reason: `${winner.name} not installed (stack)` };
  }
  const evidence = winner.hits > 0 ? `${winner.hits}/${files.length} files` : 'the repo tree';
  return { agent: winner.name, reason: `stack: ${winner.name} signals match ${evidence}${winner.tieNote}` };
}

function findReviewer(registry, installed) {
  return Object.keys(registry).find((name) => registry[name].role === 'reviewer' && installed.includes(name)) ?? null;
}

export function assignAgents({ tasks, registry, ownership, installed, repoFiles }) {
  const byTask = {};
  const reasons = {};
  for (const { id, files: { create, modify, test } } of tasks) {
    const files = [...create, ...modify, ...test];
    const { agent, reason } = assignByOwnership(files, { registry, ownership, installed })
      ?? assignByStack(files, { registry, installed, repoFiles })
      ?? { agent: null, reason: 'no context ownership, no stack signal' };
    byTask[String(id)] = agent;
    reasons[String(id)] = reason;
  }
  return { byTask, reviewer: findReviewer(registry, installed), reasons };
}
