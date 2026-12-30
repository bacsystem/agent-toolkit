import { globMatch } from './glob-match.js';

const HEADING_RE = /^(#+)\s+(.*)$/;
const OWNERSHIP_TITLE_RE = /propiedad de archivos|file ownership/i;
const BULLET_ROW_RE = /^\s*[-*]\s+(.+?)(?:→|->|:)(.+)$/;
const TABLE_ROW_RE = /^\s*\|([^|]+)\|([^|]+)\|/;
const TABLE_SEPARATOR_RE = /^\s*\|[\s:|-]+$/;

// Registry roles that write code; the others design, plan or review.
const IMPLEMENTER_ROLES = new Set(['developer', 'devops']);

const CODE_FILE_PATTERNS = [
  '*.java', '*.kt', '*.go', '*.ts', '*.tsx', '*.js', '*.mjs', '*.cjs', '*.py', '*.sql', '*.rs', '*.cs',
  'src/**', 'app/**', 'internal/**', 'cmd/**', 'lib/**', 'pkg/**',
];

const DOC_FILE_PATTERNS = ['*.md', '*.mdx', '*.adoc', '*.rst'];

function extractOwnershipLines(contextText) {
  const lines = contextText.split(/\r?\n/);
  const start = lines.findIndex((line) => OWNERSHIP_TITLE_RE.test(line.match(HEADING_RE)?.[2] ?? ''));
  if (start === -1) return [];
  const sectionLevel = lines[start].match(HEADING_RE)[1].length;
  const section = lines.slice(start + 1);
  const end = section.findIndex((line) => (line.match(HEADING_RE)?.[1].length ?? Infinity) <= sectionLevel);
  return end === -1 ? section : section.slice(0, end);
}

// `api/ (infra)` is a path with a note; `app/(auth)/**`, without the space, is all path.
function dropNotes(text) {
  return text.replace(/\s\([^)]*\)/g, '');
}

function parseRole(text) {
  // Only the marks around the name: `python__dev` keeps its underscores.
  return dropNotes(text).trim().replace(/^(?:\*|__|`)+|(?:\*|__|`)+$/g, '').trim();
}

// What an ownership cell holds besides plain paths. Backticks come first: inside them only a
// comma separates, so `research and development/` and `ops (legacy)/` stay whole.
const QUOTED_NOTE_OR_SEPARATOR_RE = /(`[^`]*`)|(\s\([^)]*\))|,|\s(?:y|and)\s/g;

function parsePaths(text) {
  // In `**role:** path` the bold closes after the colon; a glob like `**/x` has no space there.
  return text.replace(/^(?:\*{1,2}|__)(?=\s)/, '')
    .replace(QUOTED_NOTE_OR_SEPARATOR_RE, (match, quoted, note) => quoted ?? (note ? '' : ','))
    .replaceAll('`', '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

export function parseOwnership(contextText) {
  const ownership = new Map();
  const lines = extractOwnershipLines(contextText);
  lines.forEach((line, index) => {
    const isTableHeader = TABLE_SEPARATOR_RE.test(lines[index + 1] ?? '');
    if (TABLE_SEPARATOR_RE.test(line) || isTableHeader) return;
    const row = line.match(TABLE_ROW_RE) ?? line.match(BULLET_ROW_RE);
    if (!row) return;
    const role = parseRole(row[1]);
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

// In order; the first criterion that tells two candidates apart decides.
const TIE_BREAKERS = [
  ['developer', (a, b) => Number(b.isDeveloper) - Number(a.isDeveloper)],
  ['implementer', (a, b) => Number(b.implements) - Number(a.implements)],
  ['repo tree', (a, b) => Number(b.inRepoTree) - Number(a.inRepoTree)],
  ['alphabetical', (a, b) => (a.name < b.name ? -1 : 1)],
];

function findTieBreaker(a, b) {
  return TIE_BREAKERS.find(([, compare]) => compare(a, b) !== 0);
}

function compareCandidates(a, b) {
  return b.hits - a.hits || findTieBreaker(a, b)[1](a, b);
}

function pickWinner(candidates) {
  if (candidates.length === 0) return null;
  const [winner, runnerUp] = candidates.toSorted(compareCandidates);
  const tieNote = runnerUp?.hits === winner.hits ? ` (tie → ${findTieBreaker(winner, runnerUp)[0]})` : '';
  return { ...winner, tieNote };
}

function canImplement(role, registry) {
  const entry = registry[findAgentType(role, registry)];
  return !entry || IMPLEMENTER_ROLES.has(entry.role);
}

// `backend-dev` and `backend-dev-2` are two instances of one agent: apart, they could lose
// their own files to another agent that owns fewer.
function groupOwnersByAgent(files, { registry, ownership }) {
  const groups = new Map();
  for (const [role, ownedPaths] of ownership) {
    const ownedFiles = files.filter((file) => ownsFile(ownedPaths, file));
    if (ownedFiles.length === 0) continue;
    const agentType = findAgentType(role, registry);
    const group = groups.get(agentType) ?? { roles: [], files: new Set() };
    group.roles.push(role);
    ownedFiles.forEach((file) => group.files.add(file));
    groups.set(agentType, group);
  }
  return [...groups.values()];
}

function assignByOwnership(files, { registry, ownership, installed, repoFiles }) {
  const candidates = groupOwnersByAgent(files, { registry, ownership }).map((group) => {
    const roles = group.roles.toSorted();
    const agent = resolveRole(roles[0], registry, installed);
    return {
      name: roles.join(', '),
      verb: roles.length === 1 ? 'owns' : 'own',
      agent,
      hits: group.files.size,
      isDeveloper: registry[agent]?.role === 'developer',
      implements: canImplement(roles[0], registry),
      inRepoTree: false,
    };
  });
  const winner = pickWinner(candidates);
  if (!winner) return null;
  const owner = `context file: ${winner.name} ${winner.verb} ${winner.hits}/${files.length} files`;
  if (!winner.implements) {
    const { agent, reason } = assignByStack(files, { registry, installed, repoFiles })
      ?? { agent: null, reason: 'no stack signal' };
    return { agent, reason: `${owner} but does not implement; ${reason}` };
  }
  const notInstalled = winner.agent === null ? ' → not installed' : '';
  return { agent: winner.agent, reason: `${owner}${notInstalled}${winner.tieNote}` };
}

// Companion signals are too common to identify a stack (any React project has `.tsx` files):
// they count only when the repo or the task itself shows one of the agent's own signals.
function findActiveSignals({ signals, companionSignals = [] }, files) {
  return files.some((file) => matchesAny(signals, file)) ? [...signals, ...companionSignals] : signals;
}

function assignByStack(files, { registry, installed, repoFiles }) {
  const hasCode = files.some((file) => matchesAny(CODE_FILE_PATTERNS, file) && !matchesAny(DOC_FILE_PATTERNS, file));
  const candidates = Object.entries(registry)
    .filter(([, { signals }]) => signals)
    .map(([name, entry]) => {
      const activeSignals = findActiveSignals(entry, [...files, ...repoFiles]);
      return {
        name,
        hits: files.filter((file) => matchesAny(activeSignals, file)).length,
        isDeveloper: entry.role === 'developer',
        implements: true,
        inRepoTree: repoFiles.some((file) => matchesAny(entry.signals, file)),
      };
    })
    .filter(({ hits, isDeveloper, inRepoTree }) => hits > 0 || (hasCode && isDeveloper && inRepoTree));
  const winner = pickWinner(candidates);
  if (!winner) return null;
  if (winner.hits === 0 && candidates.length > 1) {
    const names = candidates.map(({ name }) => name).toSorted().join(', ');
    return { agent: null, reason: `no signal in the task files, and the repo tree fits several: ${names}` };
  }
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
    const { agent, reason } = assignByOwnership(files, { registry, ownership, installed, repoFiles })
      ?? assignByStack(files, { registry, installed, repoFiles })
      ?? { agent: null, reason: 'no context ownership, no stack signal' };
    byTask[String(id)] = agent;
    reasons[String(id)] = reason;
  }
  return { byTask, reviewer: findReviewer(registry, installed), reasons };
}
