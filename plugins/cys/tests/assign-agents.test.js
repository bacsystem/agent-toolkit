import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parsePlan } from '../src/plan-parser.js';
import { validateWorkflowArgs } from '../src/validate-args.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'bin', 'assign-agents.js');

const PLAN = `# P

### Task 1: Entity

**Files:**
- Create: \`src/main/java/Card.java\`
- Test: \`src/test/java/CardTest.java\`

### Task 2: CI

**Files:**
- Modify: \`.github/workflows/ci.yml\`

### Task 3: Docs

**Files:**
- Modify: \`README.md\`
`;

// Its only file hits no stack signal: the agent can only come from the repo tree.
const REPO_TREE_PLAN = `# P

### Task 1: Script

**Files:**
- Create: \`lib/tool.py\`
`;

function repo(t, { files = {}, plan = PLAN } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'assign-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [file, content] of Object.entries({ ...files, 'plan.md': plan })) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

function agentFile(name) {
  return `---\nname: ${name}\ndescription: x\n---\nPrompt\n`;
}

function installAgents(base, fileNames) {
  const folder = path.join(base, '.claude', 'agents');
  mkdirSync(folder, { recursive: true });
  for (const fileName of fileNames) writeFileSync(path.join(folder, fileName), agentFile(path.basename(fileName, '.md')));
}

// A HOME of its own per run: the CLI must never read the real ~/.claude here.
function run(dir, homeAgents) {
  const home = mkdtempSync(path.join(tmpdir(), 'assign-home-'));
  try {
    installAgents(home, homeAgents.map((name) => `${name}.md`));
    return execFileSync(process.execPath, [cli, path.join(dir, 'plan.md'), dir], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

// The same slice the commands do: nothing before the JSON may contain a brace.
function agentsFrom(out) {
  return JSON.parse(out.slice(out.indexOf('{')));
}

function ownershipSection(...rows) {
  return ['# Demo', '', '## Propiedad de archivos por rol', ...rows, ''].join('\n');
}

test('prints a table with one row per task and the JSON for args.agents', (t) => {
  const out = run(repo(t), ['java-dev', 'devops', 'qa']);
  assert.match(out, /^\| Task \| Agent \| Reason \|$/m);
  assert.match(out, /^\| 1 \| java-dev \| stack: .*\|$/m);
  assert.match(out, /^\| 2 \| devops \| stack: .*\|$/m);
  assert.match(out, /^\| 3 \| generic \| .*\|$/m);
  assert.doesNotMatch(out, /instalar-agentes/);
  assert.deepEqual(agentsFrom(out), { byTask: { 1: 'java-dev', 2: 'devops', 3: null }, reviewer: 'qa' });
});

test('the context file ownership overrides the stack and the row says so', (t) => {
  const context = ownershipSection('- go-dev → src', '- devops → .github');
  const out = run(repo(t, { files: { 'CLAUDE.md': context } }), ['java-dev', 'go-dev', 'devops']);
  assert.match(out, /^\| 1 \| go-dev \| context file: go-dev owns 2\/2 files \|$/m);
  assert.deepEqual(agentsFrom(out), { byTask: { 1: 'go-dev', 2: 'devops', 3: null }, reviewer: null });
});

test('reads only the first context file that exists: CLAUDE.md, AGENTS.md, GEMINI.md', (t) => {
  const files = {
    'CLAUDE.md': ownershipSection('- java-dev → README.md'),
    'AGENTS.md': ownershipSection('- go-dev → README.md'),
    'GEMINI.md': ownershipSection('- devops → README.md'),
  };
  const dir = repo(t, { files });
  const docsOwner = () => agentsFrom(run(dir, ['java-dev', 'go-dev', 'devops'])).byTask[3];

  assert.equal(docsOwner(), 'java-dev');
  rmSync(path.join(dir, 'CLAUDE.md'));
  assert.equal(docsOwner(), 'go-dev');
  rmSync(path.join(dir, 'AGENTS.md'));
  assert.equal(docsOwner(), 'devops');
});

test('a missing agent prints the install hint and the JSON is accepted by validateWorkflowArgs', (t) => {
  const out = run(repo(t), ['qa']);
  assert.match(out, /^\| 1 \| generic \| java-dev not installed \(stack\) \|$/m);
  assert.match(out, /\n\nInstall missing agents with: scripts\/instalar-agentes\.sh --claude \(agent-toolkit\), then start a new session\.$/m);
  const agents = agentsFrom(out);
  const tasks = parsePlan(PLAN);
  assert.doesNotThrow(() => validateWorkflowArgs({ tasks, graph: { 1: [], 2: [], 3: [] }, integrationBranch: 'feature/x', executorPath: '/x', agents }));
});

test('installed agents come from the home and the repo folders, without duplicates; neither folder is required', (t) => {
  const dir = repo(t);
  const none = run(dir, []);
  assert.match(none, /^Installed agents: none$/m);
  assert.deepEqual(agentsFrom(none), { byTask: { 1: null, 2: null, 3: null }, reviewer: null });

  installAgents(dir, ['java-dev.md', 'qa.md']);
  const both = run(dir, ['devops', 'qa']);
  assert.match(both, /^Installed agents: devops, java-dev, qa$/m);
  assert.deepEqual(agentsFrom(both), { byTask: { 1: 'java-dev', 2: 'devops', 3: null }, reviewer: 'qa' });
});

test('a declared name that is not a plain agent name is ignored, whatever the file is called', (t) => {
  const dir = repo(t);
  installAgents(dir, ['$(id).md', '`id`.md', 'a;b.md', '-x.md', '{x}.md', 'two words.md', 'notes.txt', 'go-dev.md']);
  mkdirSync(path.join(dir, '.claude', 'agents', 'folder.md'));
  assert.match(run(dir, []), /^Installed agents: go-dev$/m);
});

test('an agent is known by the name it declares, not by its file name', (t) => {
  const dir = repo(t, { files: {
    'CLAUDE.md': ownershipSection('- python-dev → README.md'),
    '.claude/agents/backend.md': agentFile('python-dev'),
  } });
  const out = run(dir, []);
  assert.match(out, /^Installed agents: python-dev$/m);
  assert.equal(agentsFrom(out).byTask[3], 'python-dev');
});

test('a role with pipes or braces breaks neither the table nor the JSON slice', (t) => {
  const context = ownershipSection('- {ops} | infra → README.md');
  const out = run(repo(t, { files: { 'CLAUDE.md': context } }), ['java-dev', 'devops']);
  assert.match(out, /^\| 3 \| generic \| context file: \(ops\) \\\| infra owns 1\/1 files → not installed \|$/m);
  assert.equal(agentsFrom(out).byTask[3], null);
});

test('in a git repo the stack comes from the tracked files only', (t) => {
  const dir = repo(t, { files: { 'pom.xml': '', 'go.mod': '' }, plan: REPO_TREE_PLAN });
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'add', 'pom.xml']);
  assert.equal(agentsFrom(run(dir, ['java-dev', 'go-dev'])).byTask[1], 'java-dev');
});

test('outside git the stack comes from the folder tree, without dependencies or worktrees', (t) => {
  const files = { 'node_modules/x/go.mod': '', '.worktrees/x/go.mod': '', '.git/go.mod': '' };
  const dir = repo(t, { files, plan: REPO_TREE_PLAN });
  assert.equal(agentsFrom(run(dir, ['java-dev', 'go-dev'])).byTask[1], null);
  mkdirSync(path.join(dir, 'services', 'api'), { recursive: true });
  writeFileSync(path.join(dir, 'services', 'api', 'pom.xml'), '');
  assert.equal(agentsFrom(run(dir, ['java-dev', 'go-dev'])).byTask[1], 'java-dev');
});

test('exits 1 with usage unless it gets exactly a plan and a repo', (t) => {
  const dir = repo(t);
  const plan = path.join(dir, 'plan.md');
  for (const args of [[], [plan], [plan, dir, '--installed', 'qa']]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1, `args: ${args.length}`);
    assert.match(result.stderr, /^Usage: node bin\/assign-agents\.js <path-to-plan\.md> <repo-path>$/m);
  }
});
