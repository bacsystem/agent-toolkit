import { closeSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const MAX_AGENT_FILE_BYTES = 256 * 1024;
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
    const buffer = Buffer.alloc(stats.size);
    return buffer.toString('utf8', 0, readSync(fd, buffer, 0, stats.size, 0));
  } catch {
    return ''; // A broken link or an unreadable file is not an installed agent.
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function listFolder(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

// Claude Code identifies an agent by the `name` in its frontmatter, not by its file name, and
// does not load a file without one.
export function listInstalledAgents(bases) {
  const names = bases.flatMap((base) => {
    const folder = path.join(base, '.claude', 'agents');
    return listFolder(folder)
      .filter((fileName) => fileName.endsWith('.md'))
      .map((fileName) => readAgentFile(path.join(folder, fileName)).match(FRONTMATTER_RE)?.[1].match(NAME_RE)?.[2])
      .filter(Boolean);
  });
  return [...new Set(names)].sort();
}
