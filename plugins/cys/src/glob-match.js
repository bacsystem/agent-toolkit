const REGEX_BY_WILDCARD = {
  '**/': '(?:.*/)?',
  '**': '.*',
  '*': '[^/]*',
  '?': '[^/]',
};

// The wildcards go first, longest to shortest: `**/` must not be read as `*` twice.
const WILDCARD_OR_METACHARACTER = /\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g;

function globToRegExp(pattern) {
  const source = pattern.replace(
    WILDCARD_OR_METACHARACTER,
    (token) => REGEX_BY_WILDCARD[token] ?? `\\${token}`,
  );
  return new RegExp(`^${source}$`);
}

function normalizePath(filePath) {
  return filePath.replaceAll('\\', '/').replace(/^\.?\//, '');
}

export function globMatch(pattern, filePath) {
  const relativePath = normalizePath(filePath);
  const candidate = pattern.includes('/') ? relativePath : relativePath.split('/').at(-1);
  return globToRegExp(pattern).test(candidate);
}
