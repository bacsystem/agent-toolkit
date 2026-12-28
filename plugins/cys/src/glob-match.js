// The longest wildcard goes first: `**/` must not be read as `*` twice.
const TOKEN_RE = /\*\*\/|\*\*|[^]/g;

function normalizePath(filePath) {
  return filePath.replaceAll('\\', '/').replace(/^\.?\//, '');
}

function range(start, end) {
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function advanceWithinSegment(positions, text) {
  const reached = [];
  for (const position of positions) {
    if (position <= reached.at(-1)) continue;
    const slash = text.indexOf('/', position);
    reached.push(...range(position, slash === -1 ? text.length : slash));
  }
  return reached;
}

function advanceAcrossDirectories(positions, text) {
  const reached = new Set(positions);
  for (let slash = text.indexOf('/', positions[0]); slash !== -1; slash = text.indexOf('/', slash + 1)) {
    reached.add(slash + 1);
  }
  return [...reached].sort((a, b) => a - b);
}

function advance(token, positions, text) {
  switch (token) {
    case '**/': return advanceAcrossDirectories(positions, text);
    case '**': return range(positions[0], text.length);
    case '*': return advanceWithinSegment(positions, text);
    case '?': return positions.filter((p) => p < text.length && text[p] !== '/').map((p) => p + 1);
    default: return positions.filter((p) => text[p] === token).map((p) => p + 1);
  }
}

// Keeps every position of the text the pattern read so far can reach, in ascending order. A
// RegExp would backtrack: a pattern with many `*`, from any repo's context file, would hang it.
export function globMatch(pattern, filePath) {
  const relativePath = normalizePath(filePath);
  const text = pattern.includes('/') ? relativePath : relativePath.split('/').at(-1);
  let positions = [0];
  for (const token of pattern.match(TOKEN_RE) ?? []) {
    positions = advance(token, positions, text);
    if (positions.length === 0) return false;
  }
  return positions.at(-1) === text.length;
}
