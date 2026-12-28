#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { assignAgents, parseOwnership } from '../src/agent-assigner.js';
import { parsePlan } from '../src/plan-parser.js';

const CONTEXT_FILES = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md'];
const SKIPPED_DIRS = new Set(['.git', 'node_modules', '.worktrees']);
const GIT_MAX_BUFFER = 256 * 1024 * 1024;
const INSTALL_HINT = 'Install missing agents with: scripts/instalar-agentes.sh --claude (agent-toolkit), then start a new session.';

const AGENT_FILE_RE = /^(?!README\.md$)([A-Za-z0-9][A-Za-z0-9._-]*)\.md$/;

const cliArgs = process.argv.slice(2);
if (cliArgs.length !== 2) {
  console.error('Usage: node bin/assign-agents.js <path-to-plan.md> <repo-path>');
  process.exit(1);
}
const [planPath, repoPath] = cliArgs;

// The names are read here, never taken as an argument: file names in a repo are not trusted,
// and one like `$(cmd).md` would run if somebody built a shell command with it.
function listInstalledAgents(repo) {
  const names = [homedir(), repo].flatMap((base) => {
    const folder = path.join(base, '.claude', 'agents');
    if (!existsSync(folder)) return [];
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => entry.name.match(AGENT_FILE_RE)?.[1])
      .filter(Boolean);
  });
  return [...new Set(names)].toSorted();
}

function readContext(repo) {
  const contextPath = CONTEXT_FILES.map((name) => path.join(repo, name)).find((file) => existsSync(file));
  return contextPath ? readFileSync(contextPath, 'utf8') : '';
}

function walkFiles(repo, relativeDir = '') {
  return readdirSync(path.join(repo, relativeDir), { withFileTypes: true }).flatMap((entry) => {
    const relativePath = path.posix.join(relativeDir, entry.name);
    if (!entry.isDirectory()) return [relativePath];
    return SKIPPED_DIRS.has(entry.name) ? [] : walkFiles(repo, relativePath);
  });
}

function listRepoFiles(repo) {
  try {
    return execFileSync('git', ['-C', repo, 'ls-files', '-z'], {
      encoding: 'utf8',
      maxBuffer: GIT_MAX_BUFFER,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).split('\0').filter(Boolean);
  } catch {
    // Not a git repo, or no git at all: the folder tree gives the same signals, and it
    // fails with its own error when the path does not exist.
    return walkFiles(repo);
  }
}

// Reasons quote role names from the context file. A pipe would split the table cell, and a
// brace would move the start of the JSON, which the reader finds at the first one.
function tableCell(text) {
  return text.replaceAll('{', '(').replaceAll('}', ')').replaceAll('|', '\\|');
}

const installed = listInstalledAgents(repoPath);
const { byTask, reviewer, reasons } = assignAgents({
  tasks: parsePlan(readFileSync(planPath, 'utf8')),
  registry: JSON.parse(readFileSync(new URL('../agents.json', import.meta.url), 'utf8')),
  ownership: parseOwnership(readContext(repoPath)),
  installed,
  repoFiles: listRepoFiles(repoPath),
});

console.log(`Installed agents: ${installed.join(', ') || 'none'}\n`);
console.log('| Task | Agent | Reason |');
console.log('| --- | --- | --- |');
for (const [id, agent] of Object.entries(byTask)) {
  console.log(`| ${id} | ${tableCell(agent ?? 'generic')} | ${tableCell(reasons[id])} |`);
}
if (Object.values(reasons).some((reason) => reason.includes('not installed'))) {
  console.log(`\n${INSTALL_HINT}`);
}
console.log(`\n${JSON.stringify({ byTask, reviewer })}`);
