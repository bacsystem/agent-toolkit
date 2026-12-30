import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { assignAgents, parseOwnership, resolveRole } from '../src/agent-assigner.js';

const pluginRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = JSON.parse(readFileSync(path.join(pluginRoot, 'agents.json'), 'utf8'));
const ALL_AGENTS = Object.keys(registry);
const JAVA_REPO = ['pom.xml', 'src/main/java/com/acme/App.java', 'src/test/java/com/acme/AppTest.java', 'Dockerfile', '.github/workflows/ci.yml'];
const NEXT_REPO = ['next.config.mjs', 'app/page.tsx'];

function makeTask(id, files) {
  return { id, title: `T${id}`, files: { create: [], modify: [], test: [], ...files }, interfaces: { consumes: [], produces: [] } };
}

function ownershipOf(...rows) {
  return parseOwnership(`## Propiedad de archivos por rol\n${rows.map((row) => `- ${row}`).join('\n')}`);
}

function assignOne(files, { ownership = new Map(), installed = ALL_AGENTS, repoFiles = JAVA_REPO, agentRegistry = registry } = {}) {
  const tasks = [makeTask(1, Array.isArray(files) ? { create: files } : files)];
  const { byTask, reasons } = assignAgents({ tasks, registry: agentRegistry, ownership, installed, repoFiles });
  return { agent: byTask['1'], reason: reasons['1'] };
}

test('parseOwnership reads bullets with → or : and strips backticks', () => {
  const ownership = ownershipOf('`backend-dev` → `src/main/java`, src/test/java', 'devops: Dockerfile, .github/workflows/**');
  assert.deepEqual([...ownership], [
    ['backend-dev', ['src/main/java', 'src/test/java']],
    ['devops', ['Dockerfile', '.github/workflows/**']],
  ]);
});

test('parseOwnership reads a table without its header and separator rows', () => {
  const ownership = parseOwnership('## File ownership by role\n| Role | Paths |\n|---|:---:|\n| frontend-dev | app/**, components/** |\n| devops | `infra/**` |\n');
  assert.deepEqual([...ownership], [
    ['frontend-dev', ['app/**', 'components/**']],
    ['devops', ['infra/**']],
  ]);
});

test('parseOwnership keeps subsections and stops at the next heading of the same or higher level', () => {
  const nested = '### FILE OWNERSHIP\n#### Backend\n- backend-dev: api\n### Branches\n- main: protected';
  assert.deepEqual([...parseOwnership(nested).keys()], ['backend-dev']);
  const higher = '### File ownership\n- devops: infra\n# Branches\n- main: protected';
  assert.deepEqual([...parseOwnership(higher).keys()], ['devops']);
});

test('parseOwnership adds up the paths of a role listed twice', () => {
  assert.deepEqual(ownershipOf('devops: infra', 'devops: k8s').get('devops'), ['infra', 'k8s']);
});

test('parseOwnership reads a file with CRLF line endings', () => {
  assert.deepEqual([...parseOwnership('## File ownership\r\n- devops: infra\r\n')], [['devops', ['infra']]]);
});

test('parseOwnership reads bold role names and the -> arrow', () => {
  const ownership = ownershipOf('**backend-dev**: src/main/java', '**frontend-dev:** web/**', '**`devops`** -> infra/**', '__go-dev__ → cmd', '*qa*: e2e', '*po:* docs');
  assert.deepEqual([...ownership], [
    ['backend-dev', ['src/main/java']],
    ['frontend-dev', ['web/**']],
    ['devops', ['infra/**']],
    ['go-dev', ['cmd']],
    ['qa', ['e2e']],
    ['po', ['docs']],
  ]);
  const table = parseOwnership('## File ownership\n| Role | Paths |\n|---|---|\n| **devops** | **/k8s/** |\n');
  assert.deepEqual([...table], [['devops', ['**/k8s/**']]]);
});

test('parseOwnership keeps underscores and asterisks that are not the bold of the whole role', () => {
  assert.deepEqual([...ownershipOf('python__dev: tools', '**python__ops**: infra').keys()], ['python__dev', 'python__ops']);
});

test('parseOwnership drops notes in parentheses and splits on "y" and "and", but keeps route groups', () => {
  assert.deepEqual([...ownershipOf(
    'devops → `api/` (infra, no code), k8s',
    'backend-dev (Java): `src/main` y `src/test`',
    'go-dev: cmd and internal',
    'frontend-dev → app/(auth)/**',
  )], [
    ['devops', ['api/', 'k8s']],
    ['backend-dev', ['src/main', 'src/test']],
    ['go-dev', ['cmd', 'internal']],
    ['frontend-dev', ['app/(auth)/**']],
  ]);
});

test('parseOwnership keeps a path in backticks whole, except for commas', () => {
  assert.deepEqual([...ownershipOf(
    'devops: `ops/research and development/` and `ops (legacy)/` (old, see `docs/x`), `a, b`',
  )], [['devops', ['ops/research and development/', 'ops (legacy)/', 'a', 'b']]]);
});

test('parseOwnership returns an empty Map when no heading names the section', () => {
  assert.equal(parseOwnership('# Project\nfile ownership is not defined\n- devops: infra').size, 0);
});

test('resolveRole maps an alias to its installed agent', () => {
  assert.equal(resolveRole('backend-dev-2', registry, ALL_AGENTS), 'java-dev');
  assert.equal(resolveRole('frontend-dev', registry, ALL_AGENTS), 'nextjs-dev');
});

test('resolveRole prefers the exact registry key over an alias of another agent', () => {
  const overlapping = { first: { role: 'developer', aliases: ['second*'] }, second: { role: 'developer' } };
  assert.equal(resolveRole('second', overlapping, ['first', 'second']), 'second');
});

test('resolveRole keeps a role outside the registry when it is an installed agent', () => {
  assert.equal(resolveRole('python-dev', registry, [...ALL_AGENTS, 'python-dev']), 'python-dev');
});

test('resolveRole returns null when the resolved agent is not installed', () => {
  assert.equal(resolveRole('python-dev', registry, ALL_AGENTS), null);
  assert.equal(resolveRole('backend-dev', registry, ['qa']), null);
});

test('context ownership goes to the role owning most files, even against the stack signals', () => {
  const ownership = ownershipOf('frontend-dev-2 → src/main/java', 'devops → Dockerfile');
  const { agent, reason } = assignOne(['src/main/java/A.java', 'src/main/java/B.java', 'Dockerfile'], { ownership });
  assert.equal(agent, 'nextjs-dev');
  assert.equal(reason, 'context file: frontend-dev-2 owns 2/3 files');
});

test('created, modified and test files all count for ownership', () => {
  const ownership = ownershipOf('devops → infra', 'frontend-dev → web');
  const { agent, reason } = assignOne({ create: ['infra/a'], modify: ['web/b'], test: ['web/c'] }, { ownership });
  assert.equal(agent, 'nextjs-dev');
  assert.match(reason, /owns 2\/3 files/);
});

test('an owned path covers itself and its contents, with or without a trailing slash, but not a sibling prefix', () => {
  const repoFiles = [];
  for (const ownedPath of ['services/api', 'services/api/', './services/api', 'services/api/**']) {
    const ownership = ownershipOf(`devops → ${ownedPath}`);
    assert.equal(assignOne(['services/api/x.txt'], { ownership, repoFiles }).agent, 'devops', ownedPath);
    assert.equal(assignOne(['services/api-docs/x.txt'], { ownership, repoFiles }).agent, null, ownedPath);
  }
  assert.equal(assignOne(['services/api'], { ownership: ownershipOf('devops → services/api'), repoFiles }).agent, 'devops');
});

test('an ownership tie goes to the developer and the reason says so', () => {
  const ownership = ownershipOf('devops → Dockerfile', 'frontend-dev → web');
  const { agent, reason } = assignOne(['Dockerfile', 'web/a.txt'], { ownership });
  assert.equal(agent, 'nextjs-dev');
  assert.match(reason, / \(tie → developer\)$/);
});

test('an ownership tie between equal roles is alphabetical, whatever their order in the file', () => {
  const ownership = ownershipOf('go-dev → b', 'backend-dev → a');
  const { agent, reason } = assignOne(['a/x', 'b/x'], { ownership });
  assert.equal(agent, 'java-dev');
  assert.match(reason, / \(tie → alphabetical\)$/);
});

test('an ownership tie with a role that does not implement goes to the one that does', () => {
  const ownership = ownershipOf('architect → adr', 'devops → infra');
  const { agent, reason } = assignOne(['adr/x', 'infra/x'], { ownership });
  assert.equal(agent, 'devops');
  assert.match(reason, / \(tie → implementer\)$/);
});

test('an owner that does not implement leaves the task to the stack, and the reason says so', () => {
  for (const role of ['qa', 'architect', 'po', 'tech-lead', 'security-reviewer']) {
    const { agent, reason } = assignOne(['src/test/java/ATest.java'], { ownership: ownershipOf(`${role} → src/test/java`) });
    assert.equal(agent, 'java-dev', role);
    assert.equal(reason, `context file: ${role} owns 1/1 files but does not implement; stack: java-dev signals match 1/1 files`);
  }
});

test('an owner that does not implement, on files without a stack, gives generic', () => {
  const { agent, reason } = assignOne(['docs/guide.md'], { ownership: ownershipOf('po → docs') });
  assert.equal(agent, null);
  assert.equal(reason, 'context file: po owns 1/1 files but does not implement; no stack signal');
});

test('security-reviewer audits the whole system: it never takes the per-task review from qa', () => {
  const reviewerWith = (installed) => assignAgents({ tasks: [], registry, ownership: new Map(), installed, repoFiles: [] }).reviewer;
  assert.equal(reviewerWith(['security-reviewer', 'qa']), 'qa');
  assert.equal(reviewerWith(['security-reviewer']), null);
});

test('an owner that does not implement and is not installed is still not an implementer', () => {
  const { agent, reason } = assignOne(['src/main/java/A.java'], { ownership: ownershipOf('qa → src'), installed: ['java-dev'] });
  assert.equal(agent, 'java-dev');
  assert.match(reason, /qa owns 1\/1 files but does not implement/);
});

test('an owner that is not installed gives null and does not fall through to the stack', () => {
  const ownership = ownershipOf('python-dev → src/main/java');
  const { agent, reason } = assignOne(['src/main/java/A.java'], { ownership });
  assert.equal(agent, null);
  assert.equal(reason, 'context file: python-dev owns 1/1 files → not installed');
});

test('ownership that covers none of the files falls through to the stack', () => {
  const { agent, reason } = assignOne(['src/main/java/A.java'], { ownership: ownershipOf('devops → infra') });
  assert.equal(agent, 'java-dev');
  assert.match(reason, /^stack: /);
});

test('without context, stack signals pick java, go, next and devops', () => {
  const cases = [
    [['src/main/java/A.java'], 'java-dev'],
    [['internal/x/y.go'], 'go-dev'],
    [['app/login/page.tsx'], 'nextjs-dev'],
    [['Dockerfile', '.github/workflows/ci.yml'], 'devops'],
  ];
  for (const [files, expected] of cases) {
    const { agent, reason } = assignOne(files, { repoFiles: [] });
    assert.equal(agent, expected, files.join(','));
    assert.match(reason, /^stack: /);
  }
});

test('the agent with most signal hits wins, even over a developer', () => {
  const { agent, reason } = assignOne(['src/main/java/A.java', 'Dockerfile', 'k8s/app.yml']);
  assert.equal(agent, 'devops');
  assert.doesNotMatch(reason, /tie/);
});

test('a code file without signals goes to the developer of the repo tree', () => {
  for (const file of ['tests/login.test.js', 'src/messages.properties']) {
    assert.equal(assignOne([file], { repoFiles: JAVA_REPO }).agent, 'java-dev', file);
    assert.equal(assignOne([file], { repoFiles: NEXT_REPO }).agent, 'nextjs-dev', file);
  }
});

test('in a repo with several stacks, the task files decide wherever the module lives', () => {
  const mixedRepo = ['backend/pom.xml', 'web/next.config.mjs', 'tools/go.mod', 'api/Dockerfile'];
  const cases = [
    [['backend/src/main/java/com/acme/A.java'], 'java-dev'],
    [['api/src/main/java/A.java', 'api/src/main/java/B.java', 'api/src/test/java/ATest.java', 'api/Dockerfile'], 'java-dev'],
    [['web/app/login/page.tsx', 'web/components/Button.tsx'], 'nextjs-dev'],
    [['components/Button.tsx'], 'nextjs-dev'],
    [['deploy/k8s/app.yml'], 'devops'],
  ];
  for (const [files, expected] of cases) {
    const { agent, reason } = assignOne(files, { repoFiles: mixedRepo });
    assert.equal(agent, expected, files.join(','));
    assert.doesNotMatch(reason, /tie/);
  }
});

test('a code file without signals in a repo with several stacks is generic, not the first alphabetically', () => {
  const { agent, reason } = assignOne(['tests/login.test.js'], { repoFiles: ['backend/pom.xml', 'web/next.config.mjs'] });
  assert.equal(agent, null);
  assert.equal(reason, 'no signal in the task files, and the repo tree fits several: java-dev, nextjs-dev');
});

test('a .tsx file goes to nextjs-dev only when the repo or the task shows Next.js', () => {
  const viteRepo = ['vite.config.ts', 'src/main.tsx'];
  assert.equal(assignOne(['src/App.tsx'], { repoFiles: viteRepo }).agent, null);
  assert.equal(assignOne(['src/App.tsx'], { repoFiles: NEXT_REPO }).agent, 'nextjs-dev');
  assert.equal(assignOne(['web/app/layout.tsx'], { repoFiles: [] }).agent, 'nextjs-dev');
  const { agent, reason } = assignOne(['next.config.mjs', 'components/A.tsx', 'components/B.tsx', 'Dockerfile'], { repoFiles: [] });
  assert.equal(agent, 'nextjs-dev', 'a plan that creates the project');
  assert.match(reason, /3\/4 files/);
});

test('a docs-only task never takes the developer of the repo tree', () => {
  const { agent, reason } = assignOne(['README.md', 'docs/guide.md']);
  assert.equal(agent, null);
  assert.equal(reason, 'no context ownership, no stack signal');
});

test('documentation inside a code folder is not code', () => {
  for (const file of ['src/README.md', 'app/docs/guide.adoc', 'lib/notes.rst']) {
    assert.equal(assignOne([file]).agent, null, file);
  }
  assert.equal(assignOne(['src/README.md', 'src/messages.properties']).agent, 'java-dev', 'one code file is enough');
});

test('the repo tree never brings in devops', () => {
  assert.equal(assignOne(['tools/report.py'], { repoFiles: ['Dockerfile'] }).agent, null);
});

test('a stack tie between developer and devops goes to the developer and says so', () => {
  const { agent, reason } = assignOne(['app/page.tsx', 'Dockerfile'], { repoFiles: [] });
  assert.equal(agent, 'nextjs-dev');
  assert.match(reason, / \(tie → developer\)$/);
});

test('a stack tie between developers goes to the one present in the repo tree, then alphabetical', () => {
  const files = ['main.go', 'app/page.tsx'];
  const inTree = assignOne(files, { repoFiles: NEXT_REPO });
  assert.equal(inTree.agent, 'nextjs-dev');
  assert.match(inTree.reason, / \(tie → repo tree\)$/);
  assert.equal(assignOne(files, { repoFiles: [] }).agent, 'go-dev');
  const reversedRegistry = Object.fromEntries(Object.entries(registry).reverse());
  assert.equal(assignOne(files, { repoFiles: [], agentRegistry: reversedRegistry }).agent, 'go-dev');
});

test('a stack agent that is not installed gives null and names the agent', () => {
  const { agent, reason } = assignOne(['src/main/java/A.java'], { installed: ['qa'] });
  assert.equal(agent, null);
  assert.equal(reason, 'java-dev not installed (stack)');
});

test('reviewer is the installed registry agent with role reviewer, or null', () => {
  const reviewerWith = (installed) => assignAgents({ tasks: [], registry, ownership: new Map(), installed, repoFiles: [] }).reviewer;
  assert.equal(reviewerWith(ALL_AGENTS), 'qa');
  assert.equal(reviewerWith(['java-dev']), null);
});

test('byTask and reasons hold every task under its string id, including tasks without files', () => {
  const tasks = [makeTask(3, { create: ['x.md'] }), makeTask(12, {})];
  const { byTask, reasons } = assignAgents({ tasks, registry, ownership: new Map(), installed: [], repoFiles: JAVA_REPO });
  assert.deepEqual(byTask, { 3: null, 12: null });
  assert.deepEqual(Object.keys(reasons), ['3', '12']);
});

test('roles that share an agent add up their files against another agent', () => {
  const files = ['a/1', 'a/2', 'b/1', 'b/2', 'infra/1', 'infra/2', 'infra/3'];
  const ownership = ownershipOf('devops → infra', 'backend-dev-2 → b', 'backend-dev → a');
  assert.deepEqual(assignOne(files, { ownership }), {
    agent: 'java-dev',
    reason: 'context file: backend-dev, backend-dev-2 own 4/7 files',
  });
  assert.deepEqual(assignOne(files, { ownership, installed: ['devops'] }), {
    agent: null,
    reason: 'context file: backend-dev, backend-dev-2 own 4/7 files → not installed',
  });
});

test('a file that two roles of one agent own counts once, and a role without files is not named', () => {
  const ownership = ownershipOf('backend-dev → a', 'backend-dev-2 → a', 'backend-dev-3 → c', 'devops → infra');
  const { agent, reason } = assignOne(['a/1', 'infra/1', 'infra/2'], { ownership });
  assert.equal(agent, 'devops');
  assert.equal(reason, 'context file: devops owns 2/3 files');
  assert.equal(assignOne(['a/1'], { ownership }).reason, 'context file: backend-dev, backend-dev-2 own 1/1 files');
});

test('roles outside the registry are not added up', () => {
  const ownership = ownershipOf('python-dev → a', 'python-dev-2 → b', 'devops → infra');
  assert.equal(assignOne(['a/1', 'b/1', 'infra/1', 'infra/2'], { ownership }).agent, 'devops');
});
