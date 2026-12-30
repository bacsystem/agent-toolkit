import { closeSync, openSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

const MAX_AGENT_FILE_BYTES = 256 * 1024;
const MAX_FRONTMATTER_BYTES = 16 * 1024;
// The session-start hook runs this in any repo: a link in it may point to a whole disk, and
// thousands of links cost nothing to commit.
const MAX_AGENT_FOLDERS = 200;
const MAX_AGENT_ENTRIES = 5000;
const FRONTMATTER_RE = /^---\r?\n([^]*?)\r?\n---(?:\r?\n|$)/;
// A plain name only: agent files come with the repo, and these names end up in the
// assistant's context and in the commands it writes.
const NAME_RE = /^name:[ \t]*(["']?)([A-Za-z0-9][A-Za-z0-9._-]*)\1[ \t]*$/m;

// Follows symlinks, because the installer creates them, but opens regular files only: opening
// a pipe would block the session-start hook.
function readAgentFile(file) {
  let fd = null;
  try {
    const stats = statSync(file);
    if (!stats.isFile() || stats.size > MAX_AGENT_FILE_BYTES) return '';
    fd = openSync(file, 'r');
    const buffer = Buffer.alloc(Math.min(stats.size, MAX_FRONTMATTER_BYTES));
    const text = buffer.toString('utf8', 0, readSync(fd, buffer, 0, buffer.length, 0));
    // The limit may cut a line, and what is left of it could look like the closing fence.
    return stats.size > buffer.length ? text.slice(0, text.lastIndexOf('\n') + 1) : text;
  } catch {
    return ''; // A broken link or an unreadable file is not an installed agent.
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function listFolder(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch {
    return [];
  }
}

function realFolder(folder) {
  try {
    const real = realpathSync(folder);
    return statSync(real).isDirectory() ? real : null;
  } catch {
    return null; // A broken link, or no such folder.
  }
}

// Claude Code loads agents from subfolders at any depth, linked ones included. Nearest first,
// so that the limits cost first the agents that are deepest.
function listAgentFiles(root) {
  const seen = new Set();
  const files = [];
  const queue = [root];
  let entriesLeft = MAX_AGENT_ENTRIES;
  while (queue.length > 0 && seen.size < MAX_AGENT_FOLDERS && entriesLeft > 0) {
    const folder = realFolder(queue.shift());
    if (folder === null || seen.has(folder)) continue;
    seen.add(folder);
    const entries = listFolder(folder).slice(0, entriesLeft);
    entriesLeft -= entries.length;
    for (const entry of entries) {
      const entryPath = path.join(folder, entry.name);
      if (entry.isDirectory() || entry.isSymbolicLink()) queue.push(entryPath);
      if (entry.name.endsWith('.md')) files.push(entryPath);
    }
  }
  return files;
}

// Claude Code identifies an agent by the `name` in its frontmatter, not by its file name, and
// does not load a file without one.
export function listInstalledAgents(bases) {
  const names = bases
    .flatMap((base) => listAgentFiles(path.join(base, '.claude', 'agents')))
    .map((file) => readAgentFile(file).match(FRONTMATTER_RE)?.[1].match(NAME_RE)?.[2])
    .filter(Boolean);
  return [...new Set(names)].sort();
}
