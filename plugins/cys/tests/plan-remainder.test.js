import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, '..', 'bin', 'plan-remainder.js');

const PLAN = [
  '# Some Plan',
  '',
  '---',
  '',
  '### Task 1: First',
  '',
  '**Files:**',
  '- Create: `src/a.js`',
  '',
  '**Interfaces:**',
  '- Produces: `alpha()`',
  '',
  '---',
  '',
  '### Task 2: Second',
  '',
  '**Files:**',
  '- Create: `src/b.js`',
  '',
  '**Interfaces:**',
  '- Consumes: `alpha()`',
  '- Produces: `beta()`',
  '',
  '---',
  '',
  '### Task 3: Third',
  '',
  '**Files:**',
  '- Create: `src/c.js`',
  '',
  '**Interfaces:**',
  '- Consumes: `beta()`',
  '',
].join('\n');

function makeFixtures() {
  const dir = mkdtempSync(path.join(tmpdir(), 'plan-remainder-'));
  const planPath = path.join(dir, 'plan.md');
  writeFileSync(planPath, PLAN);
  return { dir, planPath };
}

function writeState(dir, planPath, tasks) {
  const statePath = path.join(dir, 'state.json');
  writeFileSync(statePath, JSON.stringify({ planPath, tasks }));
  return statePath;
}

test('descarta las tareas done y las dependencias ya satisfechas', () => {
  const { dir, planPath } = makeFixtures();
  const statePath = writeState(dir, planPath, {
    1: { status: 'done' },
    2: { status: 'failed' },
    3: { status: 'pending' },
  });

  const stdout = execFileSync('node', [cli, planPath, statePath], { encoding: 'utf8' });
  const result = JSON.parse(stdout);

  assert.deepEqual(result.tasks.map((t) => t.id), [2, 3]);
  assert.deepEqual(result.graph, { 2: [], 3: [2] });
});

test('si ninguna tarea está done, devuelve el plan completo sin cambios', () => {
  const { dir, planPath } = makeFixtures();
  const statePath = writeState(dir, planPath, {
    1: { status: 'pending' },
    2: { status: 'pending' },
    3: { status: 'pending' },
  });

  const stdout = execFileSync('node', [cli, planPath, statePath], { encoding: 'utf8' });
  const result = JSON.parse(stdout);

  assert.deepEqual(result.tasks.map((t) => t.id), [1, 2, 3]);
  assert.deepEqual(result.graph, { 1: [], 2: [1], 3: [2] });
});

test('si todas las tareas están done, devuelve listas vacías', () => {
  const { dir, planPath } = makeFixtures();
  const statePath = writeState(dir, planPath, {
    1: { status: 'done' },
    2: { status: 'done' },
    3: { status: 'done' },
  });

  const stdout = execFileSync('node', [cli, planPath, statePath], { encoding: 'utf8' });
  const result = JSON.parse(stdout);

  assert.deepEqual(result.tasks, []);
  assert.deepEqual(result.graph, {});
});

test('falla ruidosamente si el planPath de state.json no coincide', () => {
  const { dir, planPath } = makeFixtures();
  const statePath = writeState(dir, '/otro/plan.md', {});

  assert.throws(() =>
    execFileSync('node', [cli, planPath, statePath], { encoding: 'utf8', stdio: 'pipe' })
  );
});

test('el mismo plan con una forma de ruta distinta (relativa vs absoluta) no cuenta como "plan distinto" (final review, hallazgo Important #1)', () => {
  const { dir, planPath } = makeFixtures();
  // state.json guarda una ruta relativa con "./" adelante; el argumento del CLI es la
  // ruta absoluta — ambas apuntan al mismo archivo real.
  const relativePlanPath = './' + path.relative(dir, planPath).split(path.sep).join('/');
  const statePath = path.join(dir, 'state.json');
  writeFileSync(
    statePath,
    JSON.stringify({ planPath: relativePlanPath, tasks: { 1: { status: 'done' } } })
  );

  const originalCwd = process.cwd();
  process.chdir(dir);
  try {
    const stdout = execFileSync('node', [cli, planPath, statePath], { encoding: 'utf8' });
    const result = JSON.parse(stdout);
    assert.deepEqual(result.tasks.map((t) => t.id), [2, 3]);
  } finally {
    process.chdir(originalCwd);
  }
});

test('el mismo plan visto a través de un directorio symlinkeado no cuenta como "plan distinto" (reportado por un usuario instalando en Mac, donde /var -> /private/var)', (t) => {
  const { dir, planPath } = makeFixtures();
  const linkDir = path.join(tmpdir(), `plan-remainder-link-${process.pid}-${Date.now()}`);
  try {
    symlinkSync(dir, linkDir, 'junction');
  } catch {
    t.skip('el entorno no permite crear symlinks de directorio (falta de permisos)');
    return;
  }
  try {
    // state.json guarda la ruta vista a través del symlink; el argumento del CLI usa la
    // ruta real (no symlinkeada) — mismo archivo en disco, dos strings distintos, igual
    // que process.cwd() (canonicalizado por el SO) vs un argumento sin canonicalizar.
    const statePath = writeState(dir, path.join(linkDir, 'plan.md'), { 1: { status: 'done' } });

    const stdout = execFileSync('node', [cli, planPath, statePath], { encoding: 'utf8' });
    const result = JSON.parse(stdout);
    assert.deepEqual(result.tasks.map((t) => t.id), [2, 3]);
  } finally {
    // Solo se borra el enlace: borrarlo como directorio lanza EISDIR en Node 23–24.13.0 y
    // 25.0–25.3. El directorio real lo limpia makeFixtures.
    unlinkSync(linkDir);
  }
});

test('si todas las tareas ya estaban done, la salida marca allDone para que el comando ofrezca terminar solo el cierre (final review, hallazgo Important #2)', () => {
  const { dir, planPath } = makeFixtures();
  const statePath = writeState(dir, planPath, {
    1: { status: 'done' },
    2: { status: 'done' },
    3: { status: 'done' },
  });

  const stdout = execFileSync('node', [cli, planPath, statePath], { encoding: 'utf8' });
  const result = JSON.parse(stdout);

  assert.equal(result.allDone, true);
});

test('allDone es false mientras quede algo pendiente o fallido', () => {
  const { dir, planPath } = makeFixtures();
  const statePath = writeState(dir, planPath, {
    1: { status: 'done' },
    2: { status: 'failed' },
    3: { status: 'pending' },
  });

  const stdout = execFileSync('node', [cli, planPath, statePath], { encoding: 'utf8' });
  const result = JSON.parse(stdout);

  assert.equal(result.allDone, false);
});

test('el JSON incluye parallelWidth del grafo remanente, para que los comandos decidan si vale la pena ofrecer maxConcurrency al resumir', () => {
  const { dir, planPath } = makeFixtures();
  const statePath = writeState(dir, planPath, {
    1: { status: 'done' },
    2: { status: 'failed' },
    3: { status: 'pending' },
  });

  const stdout = execFileSync('node', [cli, planPath, statePath], { encoding: 'utf8' });
  const result = JSON.parse(stdout);

  // Remanente: { 2: [], 3: [2] } — 2 no tiene dependencias pendientes, 3 depende de 2:
  // ancho máximo 1 (nunca corren al mismo tiempo).
  assert.equal(result.parallelWidth, 1);
});

test('falla ruidosamente sin args', () => {
  assert.throws(() => execFileSync('node', [cli], { encoding: 'utf8', stdio: 'pipe' }));
});

function makeRun() {
  const { dir, planPath } = makeFixtures();
  const git = (...args) => execFileSync('git', [
    '-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args,
  ], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feat/x');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  mkdirSync(path.join(dir, '.cys'));
  const statePath = path.join(dir, '.cys', 'state.json');
  const save = (extra = {}) => writeFileSync(statePath, JSON.stringify({
    planPath, repoPath: dir, integrationBranch: 'feat/x', baseSha: git('rev-parse', 'HEAD'),
    tasks: { 1: { status: 'pending' }, 2: { status: 'pending' }, 3: { status: 'pending' } }, ...extra,
  }));
  const work = (id) => {
    git('switch', '-q', '-c', `task-${id}`);
    git('commit', '-q', '--allow-empty', '-m', `work ${id}`);
    git('switch', '-q', 'feat/x');
  };
  const merge = (id) => git('merge', '-q', '--no-ff', '-m', `Merge branch 'task-${id}'`, `task-${id}`);
  const remainder = () => spawnSync('node', [cli, planPath, statePath], { encoding: 'utf8' });
  const idsLeft = () => JSON.parse(remainder().stdout).tasks.map((t) => t.id);
  return { dir, planPath, statePath, git, save, work, merge, remainder, idsLeft, readState: () => JSON.parse(readFileSync(statePath, 'utf8')) };
}

for (const status of ['pending', 'failed']) {
  test(`a ${status} task that git shows as merged is recovered, recorded and not repeated`, () => {
    const run = makeRun();
    run.save({ tasks: { 1: { status }, 2: { status: 'pending' }, 3: { status: 'pending' } } });
    run.work(1);
    run.merge(1);
    assert.deepEqual(run.idsLeft(), [2, 3]);
    assert.deepEqual(run.readState().tasks[1], { status: 'done', branch: 'task-1', headSha: run.git('rev-parse', 'task-1') });
    assert.deepEqual(run.idsLeft(), [2, 3], 'a second resume gives the same answer');
    assert.equal(
      readFileSync(path.join(run.dir, '.cys', 'progress.md'), 'utf8'),
      'Task 1: recovered on resume, merged but not recorded\n'
    );
  });
}

test('an old task-1 merged before baseSha, by another plan, is still pending', () => {
  const run = makeRun();
  run.work(1);
  run.merge(1);
  run.save();
  assert.deepEqual(run.idsLeft(), [1, 2, 3]);
});

test('an unmerged branch, an empty branch and a missing branch stay pending', () => {
  const run = makeRun();
  run.save();
  run.work(1);
  run.git('branch', 'task-2');
  assert.deepEqual(run.idsLeft(), [1, 2, 3]);
});

test('an empty branch created from an advanced integration tip is not taken as merged', () => {
  const run = makeRun();
  run.save();
  run.work(1);
  run.merge(1);
  run.git('branch', 'task-2');
  assert.deepEqual(run.idsLeft(), [2, 3]);
});

test('when every task was merged but not recorded, allDone is true', () => {
  const run = makeRun();
  run.save();
  for (const id of [1, 2, 3]) {
    run.work(id);
    run.merge(id);
  }
  assert.equal(JSON.parse(run.remainder().stdout).allDone, true);
});

test('a git error or a baseSha outside the integration branch stops with an error', () => {
  const run = makeRun();
  run.git('switch', '-q', '--orphan', 'elsewhere');
  run.git('commit', '-q', '--allow-empty', '-m', 'unrelated');
  const unrelated = run.git('rev-parse', 'HEAD');
  run.git('switch', '-q', 'feat/x');
  const cases = [
    [{ baseSha: unrelated }, /not merged into feat\/x/],
    [{ baseSha: '--all' }, /baseSha must be a full commit hash, got "--all"/],
    [{ integrationBranch: 'gone' }, /gone/],
    [{ repoPath: '/does/not/exist' }, /\/does\/not\/exist/],
  ];
  for (const [extra, message] of cases) {
    run.save(extra);
    const before = run.readState();
    const { status, stdout, stderr } = run.remainder();
    assert.equal(status, 1, JSON.stringify(extra));
    assert.equal(stdout, '');
    assert.match(stderr, message);
    assert.doesNotMatch(stderr, /\n\s+at /, 'one message, not a stack trace');
    assert.deepEqual(run.readState(), before);
  }
  assert.equal(existsSync(path.join(run.dir, '.cys', 'progress.md')), false);
});

test('a state without baseSha, from 0.7.8 or earlier, resumes from the file alone', () => {
  const run = makeRun();
  run.save({ baseSha: undefined });
  run.work(1);
  run.merge(1);
  assert.deepEqual(run.idsLeft(), [1, 2, 3]);
});

test('a task that is already done keeps its record', () => {
  const run = makeRun();
  const done = { status: 'done', branch: 'task-1', headSha: 'abc1234', concerns: 'slow query' };
  run.save({ tasks: { 1: done, 2: { status: 'pending' }, 3: { status: 'pending' } } });
  for (const id of [1, 2]) {
    run.work(id);
    run.merge(id);
  }
  assert.deepEqual(run.idsLeft(), [3]);
  assert.deepEqual(run.readState().tasks[1], done);
});

test('a branch with commits added after its merge stays pending', () => {
  const run = makeRun();
  run.save();
  run.work(1);
  run.merge(1);
  run.git('switch', '-q', 'task-1');
  run.git('commit', '-q', '--allow-empty', '-m', 'not merged yet');
  run.git('switch', '-q', 'feat/x');
  assert.deepEqual(run.idsLeft(), [1, 2, 3]);
});

test('the recovered state is written to the path given, and refreshes updatedAt', () => {
  const run = makeRun();
  run.save({ updatedAt: 'stale' });
  run.work(1);
  run.merge(1);
  const otherPath = path.join(run.dir, 'other-state.json');
  renameSync(run.statePath, otherPath);
  execFileSync('node', [cli, run.planPath, otherPath], { encoding: 'utf8' });
  const state = JSON.parse(readFileSync(otherPath, 'utf8'));
  assert.equal(state.tasks[1].status, 'done');
  assert.match(state.updatedAt, /^\d{2}:\d{2}:\d{2}$/);
  assert.equal(existsSync(run.statePath), false);
});

test('a merged branch nested under the name of a task is not that task', () => {
  const run = makeRun();
  run.save();
  run.work('1/wip');
  run.merge('1/wip');
  assert.deepEqual(run.idsLeft(), [1, 2, 3]);
});

test('a task merged only inside the branch of another task is not taken as merged', () => {
  const run = makeRun();
  run.save();
  run.work(1);
  run.work(2);
  run.git('switch', '-q', 'task-2');
  run.merge(1);
  run.git('switch', '-q', 'feat/x');
  run.merge(2);
  assert.deepEqual(run.idsLeft(), [1, 3]);
});

test('a plan that lost its tasks stops before anything is recorded', () => {
  const run = makeRun();
  run.save();
  run.work(1);
  run.merge(1); // merged but not recorded: a normal resume would write the state and the ledger
  writeFileSync(run.planPath, '# Some Plan\n');
  const before = readFileSync(run.statePath, 'utf8');
  const { status, stdout, stderr } = run.remainder();
  assert.equal(status, 1);
  assert.equal(stdout, '');
  assert.equal(stderr, `no "### Task N:" blocks found in ${run.planPath}\n`);
  assert.equal(readFileSync(run.statePath, 'utf8'), before);
  assert.equal(existsSync(path.join(run.dir, '.cys', 'progress.md')), false);
});

// Task 1 is done, and its commit is the checkpoint.
function makeLightRun(extra = {}) {
  const run = makeRun();
  writeFileSync(path.join(run.dir, '.git', 'info', 'exclude'), '.cys/\nplan.md\nstate.json\n');
  const checkpointSha = run.git('rev-parse', 'HEAD');
  run.save({
    mode: 'light', checkpointSha,
    tasks: { 1: { status: 'done', headSha: checkpointSha }, 2: { status: 'pending' }, 3: { status: 'pending' } }, ...extra,
  });
  return { ...run, checkpointSha, json: () => JSON.parse(run.remainder().stdout) };
}

test('light: nothing after the checkpoint leaves both lists empty', () => {
  assert.deepEqual(makeLightRun().json().interrupted, { nextTaskId: 2, commits: [], dirtyFiles: [] });
});

test('light: commits after the checkpoint are listed, and the task stays pending', () => {
  const run = makeLightRun();
  run.git('commit', '-q', '--allow-empty', '-m', 'half of task 2');
  const { interrupted, tasks } = run.json();
  assert.deepEqual(interrupted.commits, [`${run.git('rev-parse', '--short', 'HEAD')} half of task 2`]);
  assert.deepEqual(tasks.map((t) => t.id), [2, 3]);
});

test('light: staged, modified, deleted and untracked files are listed with their exact names', () => {
  const run = makeLightRun();
  for (const name of [' first.js', 'gone.js']) writeFileSync(path.join(run.dir, name), 'x');
  run.git('add', '--', ' first.js', 'gone.js');
  run.git('commit', '-q', '-m', 'files');
  run.save({ mode: 'light', checkpointSha: run.git('rev-parse', 'HEAD') });
  writeFileSync(path.join(run.dir, ' first.js'), 'y');
  unlinkSync(path.join(run.dir, 'gone.js'));
  writeFileSync(path.join(run.dir, 'staged.js'), 'x');
  run.git('add', 'staged.js');
  mkdirSync(path.join(run.dir, 'dir'));
  writeFileSync(path.join(run.dir, 'dir', 'ñew.js'), 'x');
  assert.deepEqual(run.json().interrupted.dirtyFiles.sort(), [' first.js', 'dir/ñew.js', 'gone.js', 'staged.js']);
});

test('light: with every task done, the commits after the checkpoint are those of the review', () => {
  const done = { status: 'done' };
  const run = makeLightRun({ tasks: { 1: done, 2: done, 3: done } });
  run.git('commit', '-q', '--allow-empty', '-m', 'fix');
  const { allDone, interrupted } = run.json();
  assert.equal(allDone, true);
  assert.equal(interrupted.nextTaskId, null);
  assert.equal(interrupted.commits.length, 1);
});

test('light: the next task is one whose dependencies are done, not the lowest number', () => {
  const run = makeLightRun({ tasks: { 1: { status: 'pending' }, 2: { status: 'pending' } } });
  writeFileSync(run.planPath, [
    '### Task 1: Uses beta', '', '**Files:**', '- Create: `src/a.js`', '', '**Interfaces:**', '- Consumes: `beta()`', '',
    '### Task 2: Makes beta', '', '**Files:**', '- Create: `src/b.js`', '', '**Interfaces:**', '- Produces: `beta()`', '',
  ].join('\n'));
  assert.equal(run.json().interrupted.nextTaskId, 2);
});

test('light: a merged task branch of another run is not recovered, and parallel has no interrupted', () => {
  const run = makeLightRun();
  run.work(2);
  run.merge(2);
  assert.deepEqual(run.json().tasks.map((t) => t.id), [2, 3]);
  run.save();
  assert.equal('interrupted' in run.json(), false);
});

test('light: a bad checkpoint or a rewritten branch stops with an error', () => {
  const run = makeLightRun();
  run.git('commit', '-q', '--amend', '--allow-empty', '-m', 'rewritten');
  assert.match(run.remainder().stderr, /no longer contains/);
  for (const checkpointSha of ['--all', undefined]) {
    run.save({ mode: 'light', checkpointSha });
    const { status, stderr } = run.remainder();
    assert.equal(status, 1);
    assert.match(stderr, /checkpointSha must be a full commit hash/);
  }
});

test('light: a copied repo reports its own files, not those of the original', () => {
  const run = makeLightRun();
  const copy = path.join(mkdtempSync(path.join(tmpdir(), 'copy-')), 'repo');
  cpSync(run.dir, copy, { recursive: true });
  writeFileSync(path.join(run.dir, 'original.js'), 'x');
  writeFileSync(path.join(copy, 'copied.js'), 'x');
  const { stdout } = spawnSync('node', [cli, run.planPath, path.join(copy, '.cys', 'state.json')], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(stdout).interrupted.dirtyFiles, ['copied.js']);
});
