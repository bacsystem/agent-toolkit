import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillsDir = path.join(root, 'skills');

// Frontmatter YAML mínimo: bloque --- ... --- con name: y description: no vacíos.
function parseFrontmatter(markdown) {
  const m = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z-]+):\s*(.+)$/);
    if (kv) fields[kv[1]] = kv[2].trim();
  }
  return fields;
}

test('plugin.json declara el plugin cys con los campos mínimos', () => {
  const manifest = JSON.parse(readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(manifest.name, 'cys');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(manifest.description && manifest.description.length > 0);
});

test('la versión del plugin está sincronizada con package.json', () => {
  // Sin este candado, el próximo bump de package.json deja plugin.json atrás en silencio
  // (hallazgo de la review final de F2).
  const manifest = JSON.parse(readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.version, pkg.version);
});

test('marketplace.json de la raíz de agent-toolkit publica cys desde plugins/cys', () => {
  const market = JSON.parse(readFileSync(path.join(root, '..', '..', '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.equal(market.name, 'bacsystem');
  const cys = market.plugins.find((p) => p.name === 'cys');
  assert.ok(cys, 'el marketplace debe listar el plugin cys');
  assert.equal(cys.source, './plugins/cys');
  assert.equal(cys.version, undefined, 'la versión vive solo en plugin.json; duplicarla hace que `claude plugin validate` avise');
});

test('el set de skills v1 del plugin está completo', () => {
  const expected = ['check', 'design', 'guide', 'light', 'plan'];
  const actual = readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  assert.deepEqual(actual, expected);
});

test('cada skill existente tiene SKILL.md con frontmatter name/description válidos', () => {
  if (!existsSync(skillsDir)) return; // aún sin skills: las tareas 2-6 las agregan
  for (const dir of readdirSync(skillsDir, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const skillFile = path.join(skillsDir, dir.name, 'SKILL.md');
    assert.ok(existsSync(skillFile), `skills/${dir.name} necesita un SKILL.md`);
    const fm = parseFrontmatter(readFileSync(skillFile, 'utf8'));
    assert.ok(fm, `skills/${dir.name}/SKILL.md necesita frontmatter ---`);
    assert.equal(fm.name, dir.name, 'el name del frontmatter debe coincidir con el directorio');
    assert.ok(fm.description && fm.description.length >= 20, 'la description guía la invocación: no puede ser vacía ni trivial');
  }
});

test('los comandos crean la integrationBranch desde la rama base si no existe antes de lanzar (Fase 4a fix 1)', () => {
  const flow = readFileSync(path.join(root, 'commands', 'flow.md'), 'utf8');
  const runPlan = readFileSync(path.join(root, 'commands', 'run-plan.md'), 'utf8');
  for (const [name, content] of [['flow.md', flow], ['run-plan.md', runPlan]]) {
    assert.ok(
      content.includes('create it from `<base-branch>`'),
      `commands/${name} debe crear la rama de integración desde la base elegida (develop si existe, si no la que diga el usuario)`
    );
  }
});

test('los comandos crean la integrationBranch con --no-track, para no heredar el upstream de origin/develop en silencio (hallazgo real de persons-crud)', () => {
  const flow = readFileSync(path.join(root, 'commands', 'flow.md'), 'utf8');
  const runPlan = readFileSync(path.join(root, 'commands', 'run-plan.md'), 'utf8');
  for (const [name, content] of [['flow.md', flow], ['run-plan.md', runPlan]]) {
    assert.ok(
      content.includes('branch --no-track <integration-branch> <base-branch>'),
      `commands/${name}: sin --no-track, si solo existe origin/develop (no develop local), git resuelve la rama y ` +
        `por defecto le pone el tracking apuntando a origin/develop — un push sin refspec explícito empujaría ahí`
    );
  }
});

test('los comandos detectan .cys/state.json de una corrida interrumpida (Fase 4b)', () => {
  const flow = readFileSync(path.join(root, 'commands', 'flow.md'), 'utf8');
  const runPlan = readFileSync(path.join(root, 'commands', 'run-plan.md'), 'utf8');
  assert.ok(
    flow.includes('.cys/state.json'),
    'commands/flow.md debe chequear si hay estado de una corrida interrumpida'
  );
  assert.ok(
    runPlan.includes('.cys/state.json') && runPlan.includes('bin/plan-remainder.js'),
    'commands/run-plan.md debe chequear el estado y ofrecer bin/plan-remainder.js para reanudar'
  );
});

test('los comandos ofrecen maxConcurrency cuando el plan es ancho, y lo pasan en el launch (hallazgo: runDag lo soporta desde 0.6.15 pero ningún comando lo preguntaba ni lo pasaba)', () => {
  const flow = readFileSync(path.join(root, 'commands', 'flow.md'), 'utf8');
  const runPlan = readFileSync(path.join(root, 'commands', 'run-plan.md'), 'utf8');
  for (const [name, content] of [['flow.md', flow], ['run-plan.md', runPlan]]) {
    assert.ok(
      content.includes('parallelWidth') && content.includes('maxConcurrency'),
      `commands/${name}: debe leer parallelWidth del JSON parseado y decidir si ofrecer maxConcurrency`
    );
    assert.ok(
      content.includes('mergeAuthorization, maxConcurrency') || content.includes('mergeAuthorization,\n     maxConcurrency'),
      `commands/${name}: maxConcurrency debe llegar hasta los args del launch, no quedar solo preguntado`
    );
  }
});

test('run-plan.md maneja allDone lanzando con finishOnly en vez de fallar por tasks vacío (final review, hallazgo Important #2)', () => {
  const runPlan = readFileSync(path.join(root, 'commands', 'run-plan.md'), 'utf8');
  assert.ok(
    runPlan.includes('allDone') && runPlan.includes('finishOnly: true'),
    'run-plan.md debe detectar allDone y lanzar con finishOnly en vez de reintentar tareas ya mergeadas'
  );
});

test('cada comando del plugin tiene frontmatter con description', () => {
  const commandsDir = path.join(root, 'commands');
  const files = readdirSync(commandsDir).filter((f) => f.endsWith('.md'));
  assert.ok(files.includes('flow.md'), 'el comando /cys:flow debe existir');
  assert.ok(files.includes('run-plan.md'), 'el comando /cys:run-plan debe existir');
  for (const file of files) {
    const fm = parseFrontmatter(readFileSync(path.join(commandsDir, file), 'utf8'));
    assert.ok(fm, `commands/${file} necesita frontmatter ---`);
    assert.ok(fm.description && fm.description.length >= 20, `commands/${file}: la description guía la invocación`);
  }
});

test('guide manda la etapa 5 a git-flow y documenta el solape con openPr: true', () => {
  const guide = readFileSync(path.join(skillsDir, 'guide', 'SKILL.md'), 'utf8');
  assert.ok(
    guide.includes('openPr: true') && guide.includes('Handoff agent'),
    'cys:guide debe explicar cuándo git-flow es redundante con el Handoff automático'
  );
  assert.ok(guide.includes('git-flow'), 'cys:guide debe nombrar a git-flow como la skill de la etapa 5');
  assert.ok(!guide.includes('cys:ship'), 'cys:ship ya no existe: guide no debe mandar a él');
});

test('guide documenta la convención .cys/pending.md y sus tres secciones fijas', () => {
  const guide = readFileSync(path.join(skillsDir, 'guide', 'SKILL.md'), 'utf8');
  assert.ok(
    guide.includes('.cys/pending.md') &&
      guide.includes('## Bugs') &&
      guide.includes('## Gaps') &&
      guide.includes('## Tareas'),
    'cys:guide debe documentar el archivo de pendientes y sus tres secciones fijas'
  );
});

test('check documenta que un hallazgo diferido se registra en .cys/pending.md', () => {
  const check = readFileSync(path.join(skillsDir, 'check', 'SKILL.md'), 'utf8');
  assert.ok(
    check.includes('.cys/pending.md'),
    'cys:check debe anotar en .cys/pending.md los hallazgos que el usuario decide no corregir ahora'
  );
});

test('run-plan.md y flow.md ofrecen el texto de reintento manual (Routine Local) al terminar de lanzar (Fase 4c)', () => {
  const runPlan = readFileSync(path.join(root, 'commands', 'run-plan.md'), 'utf8');
  const flow = readFileSync(path.join(root, 'commands', 'flow.md'), 'utf8');
  for (const [name, content] of [['run-plan.md', runPlan], ['flow.md', flow]]) {
    assert.ok(
      content.includes('Desktop Local Routine') &&
        content.includes('Check whether <repo-path>/.cys/state.json exists') &&
        content.includes("don't have one this time"),
      `commands/${name} debe ofrecer el texto de reintento manual, chequear .cys/state.json y no dar autorización de merge en el prompt generado`
    );
  }
});

test('guide documenta la alternativa manual cuando cys:run no está disponible (Cursor, Gemini CLI)', () => {
  const guide = readFileSync(path.join(skillsDir, 'guide', 'SKILL.md'), 'utf8');
  assert.ok(
    guide.includes('Cursor') &&
      guide.includes('Gemini CLI') &&
      guide.includes('execute its tasks yourself in dependency order'),
    'cys:guide debe explicar qué hacer cuando cys:run no está disponible (Cursor, Gemini CLI)'
  );
});

test('code-standards documenta que la unicidad de negocio necesita respaldo a nivel de base de datos, no solo un chequeo en la capa de servicio (TOCTOU, hallazgo real de persons-crud)', () => {
  const codeStandards = readFileSync(path.join(skillsDir, 'check', 'references', 'code-standards.md'), 'utf8');
  assert.ok(
    codeStandards.includes('TOCTOU') && codeStandards.includes('database-level backstop'),
    'code-standards.md debe advertir sobre invariantes de unicidad sin respaldo de base de datos'
  );
});

test('plan exige un test por fila cuando el spec afirma cobertura exhaustiva de una tabla (hallazgo real de persons-crud)', () => {
  const plan = readFileSync(path.join(skillsDir, 'plan', 'SKILL.md'), 'utf8');
  assert.ok(
    plan.includes('Exhaustive-coverage claims'),
    'cys:plan debe exigir enumerar cada fila como test explícito cuando el spec afirma cobertura exhaustiva'
  );
});

test('plan exige forzar mecánicamente una versión de lenguaje/runtime fijada en Global Constraints, no solo declararla (hallazgo real de persons-crud, JDK 17 sin enforcer)', () => {
  const plan = readFileSync(path.join(skillsDir, 'plan', 'SKILL.md'), 'utf8');
  assert.ok(
    plan.includes('Version/toolchain enforcement'),
    'cys:plan debe exigir que una versión fijada en Global Constraints quede forzada mecánicamente, no solo declarada'
  );
});

test('plan exige revisar las aristas reales del grafo en el dry-run, no confiar solo en "warnings": [] (hallazgo real de persons-crud)', () => {
  const plan = readFileSync(path.join(skillsDir, 'plan', 'SKILL.md'), 'utf8');
  assert.ok(
    plan.includes('An empty warnings array is not proof the graph is right'),
    'cys:plan debe advertir explícitamente que un array de warnings vacío no prueba que el grafo esté bien'
  );
});

test('design exige verificar empíricamente restricciones de entorno en vez de heredarlas de un spec/pilot anterior (hallazgo real de persons-crud: Docker asumido bloqueado sin chequear)', () => {
  const design = readFileSync(path.join(skillsDir, 'design', 'SKILL.md'), 'utf8');
  assert.ok(
    design.includes('Environment-dependent constraints are verified, not inherited'),
    'cys:design debe exigir verificar restricciones de entorno en vez de heredarlas de otro spec/pilot'
  );
});

test('los comandos aseguran que .cys/ esté en .gitignore del repo destino antes de lanzar (hallazgo real: 21 archivos untracked listos para commitearse por accidente)', () => {
  const flow = readFileSync(path.join(root, 'commands', 'flow.md'), 'utf8');
  const runPlan = readFileSync(path.join(root, 'commands', 'run-plan.md'), 'utf8');
  for (const [name, content] of [['flow.md', flow], ['run-plan.md', runPlan]]) {
    assert.ok(
      content.includes('Ensure `.cys/` and `.worktrees/` are gitignored'),
      `commands/${name} debe verificar y asegurar que .cys/ y .worktrees/ estén en .gitignore antes de que el run escriba ahí`
    );
  }
});

test('skills/run/ no existe: cys:run queda fuera del auto-discovery de Gemini CLI', () => {
  assert.equal(
    existsSync(path.join(skillsDir, 'run')),
    false,
    'una carpeta skills/run/ expondría cys:run por convención de Gemini, rompiendo el scope de este port'
  );
});

test('plan documenta el fallback de hand-off cuando cys:run no está disponible (Cursor, Gemini CLI)', () => {
  const plan = readFileSync(path.join(skillsDir, 'plan', 'SKILL.md'), 'utf8');
  assert.ok(
    plan.includes('Cursor') && plan.includes('Gemini CLI'),
    'cys:plan debe mencionar qué hacer en plataformas sin cys:run (Cursor, Gemini CLI)'
  );
});

test('guide dice honestamente cuándo cys:run es overhead y conviene un fix a mano', () => {
  const guide = readFileSync(path.join(skillsDir, 'guide', 'SKILL.md'), 'utf8');
  assert.ok(
    guide.includes('When cys is overhead'),
    'cys:guide debe decir cuándo el flujo completo no vale la pena, no solo cuándo usarlo'
  );
});

test('hooks.json registra el hook de arranque y apunta a un script que existe', () => {
  const hooks = JSON.parse(readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
  const start = hooks.hooks.SessionStart;
  assert.ok(Array.isArray(start) && start.length === 1);
  assert.equal(start[0].matcher, 'startup|clear|compact');
  const cmd = start[0].hooks[0].command;
  assert.match(cmd, /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/session-start\.js"$/);
  assert.ok(existsSync(path.join(root, 'hooks', 'session-start.js')), 'el comando apunta a un archivo que no existe');
});

test('las etapas del hook de arranque coinciden con la tabla de cys:guide', async () => {
  const { STAGES } = await import('../hooks/session-start.js');
  const guide = readFileSync(path.join(skillsDir, 'guide', 'SKILL.md'), 'utf8');
  for (const stage of STAGES) {
    assert.ok(guide.includes('`' + stage.skill + '`'), `cys:guide no nombra ${stage.skill}, que el hook anuncia`);
  }
  assert.ok(guide.includes('session-start'), 'cys:guide debe mencionar el hook de arranque');
});

test('los comandos exigen al menos un commit y deciden la rama base en vez de asumir develop', () => {
  for (const name of ['flow.md', 'run-plan.md']) {
    const content = readFileSync(path.join(root, 'commands', name), 'utf8');
    assert.ok(/rev-parse\s+--verify HEAD/.test(content), `commands/${name}: un repo sin commits rompe ramas, worktrees y merges`);
    assert.ok(content.includes('`base-branch`'), `commands/${name}: debe definir base-branch`);
    assert.ok(!/create it from `develop`/.test(content), `commands/${name}: develop ya no va fijo`);
  }
  const flow = readFileSync(path.join(root, 'commands', 'flow.md'), 'utf8');
  assert.ok(
    flow.indexOf('switch <integration-branch>') !== -1 && flow.indexOf('switch <integration-branch>') < flow.indexOf('invoke the `cys:design` skill'),
    'flow.md: la rama de integración se crea y se activa ANTES de diseñar, para que spec y plan no caigan en main'
  );
  const runPlan = readFileSync(path.join(root, 'commands', 'run-plan.md'), 'utf8');
  assert.ok(
    runPlan.indexOf('switch <integration-branch>') !== -1 && runPlan.indexOf('switch <integration-branch>') < runPlan.indexOf('Ensure `.cys/` and `.worktrees/` are gitignored'),
    'run-plan.md: sin switch, el commit de .gitignore cae en la rama base y la integración nace sin él'
  );
});

test('built workflow no serializa el fix con los merges: trabaja en su propio worktree', () => {
  const built = readFileSync(path.join(root, 'workflows', 'parallel-plan-executor.js'), 'utf8');
  assert.ok(!built.includes('enqueueMainRepo(() => fix('), 'una ronda de fix bloqueaba todos los merges sin tocar el árbol principal');
});


test('los comandos comprueban remoto y gh antes de lanzar cuando se quiere PR, y sugieren project-context sin archivo de contexto (#63)', () => {
  for (const cmd of ['flow.md', 'run-plan.md']) {
    const text = readFileSync(path.join(root, 'commands', cmd), 'utf8');
    assert.match(text, /git -C <repo-path> remote/, `${cmd} comprueba el remoto`);
    assert.match(text, /gh auth status/, `${cmd} comprueba gh`);
    assert.match(text, /`project-context`/, `${cmd} sugiere project-context`);
    const preflight = text.indexOf('gh auth status');
    // Solo el modo paralelo abre el PR: se pregunta después de elegir el modo y antes de lanzar.
    assert.ok(preflight > text.indexOf('**Choose the mode**') && preflight < text.indexOf('scriptPath'), `${cmd}: el chequeo va antes de lanzar`);
  }
});

test('plan da el test completo y solo la firma del código, y comprueba la proporción plan/spec (#61)', () => {
  const text = readFileSync(path.join(skillsDir, 'plan', 'SKILL.md'), 'utf8');
  assert.match(text, /give the exact signature \(name,\s+parameters, return type\)/);
  assert.match(text, /\*\*Proportion:\*\*/);
  assert.ok(!text.includes('show the full code'), 'ya no pide el código completo de la implementación');
});

test('design verifica las versiones dictadas y exige puerto configurable para servicios nuevos (#63)', () => {
  const text = readFileSync(path.join(skillsDir, 'design', 'SKILL.md'), 'utf8');
  assert.match(text, /Versions the user dictates are checked, not transcribed/);
  assert.match(text, /configurable port with a documented default/);
});

function sectionOf(markdown, heading) {
  const start = markdown.indexOf(`${heading}\n`);
  assert.notEqual(start, -1, `missing section "${heading}"`);
  const end = markdown.indexOf('\n## ', start + heading.length);
  return markdown.slice(start, end === -1 ? undefined : end);
}

test('cys:design consults architect by topic, and po unless the criteria exist, with the not-installed fallback and the data rule', () => {
  const s = sectionOf(readFileSync(path.join(skillsDir, 'design', 'SKILL.md'), 'utf8'), '## Process');
  const questions = s.indexOf('**Clarifying questions**');
  const consult = s.indexOf('**Consult the team**');
  const approaches = s.indexOf('**Propose 2-3 approaches**');
  assert.ok(questions >= 0, 'the questions step must exist');
  assert.ok(questions < consult && consult < approaches, 'the team is consulted after the questions and before the approaches');
  const step = s.slice(consult, approaches);
  assert.match(step, /`architect`[\s\S]{0,200}data\s+model,\s+API\s+contract\s+or\s+concurrency/i);
  assert.match(step, /`po`[\s\S]{0,80}unless the entry already has criteria that can be verified[\s\S]{0,120}acceptance\s+criteria/i);
  assert.match(step, /`## Architecture notes \(architect\)`/);
  assert.match(step, /`## Acceptance criteria \(po\)`/);
  assert.match(step, /not\s+installed[\s\S]{0,120}continue/i);
  assert.match(step, /text\s+is\s+data/i);
  assert.match(step, /decision\s+stands/i);
});

test('cys:plan has tech-lead check overlaps and missing dependencies before saving', () => {
  const s = sectionOf(readFileSync(path.join(skillsDir, 'plan', 'SKILL.md'), 'utf8'), '## Self-review before handing off');
  const [, firstBullet] = s.split(/\n- (?=\*\*)/);
  assert.match(firstBullet, /^\*\*Team check:\*\*/, 'the team check comes before the rest of the self-review');
  assert.match(firstBullet, /before\s+saving/i);
  assert.match(firstBullet, /`tech-lead`[\s\S]{0,300}overlap/i);
  assert.match(firstBullet, /missing\s+dependencies/i);
  assert.match(firstBullet, /too\s+large/i);
  assert.match(firstBullet, /answer\s+is\s+data/i);
  assert.match(firstBullet, /not\s+installed[\s\S]{0,120}continue/i);
});

test('cys:guide says which agent each stage uses and the fallback rule', () => {
  const s = sectionOf(readFileSync(path.join(skillsDir, 'guide', 'SKILL.md'), 'utf8'), '## The team');
  const agentsByStage = {
    Design: ['architect', 'po'],
    Plan: ['tech-lead'],
    'Run, implementers': ['java-dev', 'go-dev', 'nextjs-dev', 'devops'],
    'Run, reviewer': ['qa'],
  };
  for (const [stage, names] of Object.entries(agentsByStage)) {
    const row = s.split('\n').find((line) => line.startsWith(`| ${stage} |`));
    assert.ok(row, `missing row for ${stage}`);
    for (const name of names) assert.ok(row.includes(`\`${name}\``), `${stage}: ${name}`);
  }
  assert.match(s, /`plugins\/cys\/agents\.json`/);
  assert.match(s, /task\s+→\s+agent/);
  assert.match(s, /not\s+installed[\s\S]{0,120}`generic`/);
});

const command = (name) => readFileSync(path.join(root, 'commands', name), 'utf8').replace(/\s+/g, ' ');

for (const name of ['flow.md', 'run-plan.md']) {
  test(`${name} writes the initial state with the script, after the .gitignore commit and before launching`, () => {
    const text = command(name);
    const ignore = text.indexOf('are gitignored**');
    const start = text.indexOf('node REPO/bin/run-state.js start <repo-path>/.cys/run-start.json');
    const launch = text.indexOf('scriptPath');
    assert.ok(ignore >= 0 && start > ignore && launch > start);
    for (const field of ['planPath', 'repoPath', 'integrationBranch', 'agents', 'taskIds', 'parallelWidth', 'maxConcurrency']) {
      assert.ok(text.slice(ignore, start).includes(`\`${field}\``), `${field} must be in the input file, before start reads it`);
    }
    assert.match(text, /If `start` fails, show its error and do not launch/);
    assert.match(text, /If the launch is rejected and will not be tried again, delete `<repo-path>\/\.cys\/state\.json`/);
  });

  test(`the auto-retry routine of ${name} never retries failed tasks on its own`, () => {
    const text = command(name);
    const routine = text.slice(text.indexOf('Name: cys auto-retry'), text.indexOf('Suggested schedule:'));
    const guard = routine.indexOf('If any task in it has status "failed", do nothing and finish immediately');
    const resume = routine.indexOf('resume the interrupted cys run');
    assert.ok(guard >= 0 && guard < resume, 'the guard must be in the pasted text, before the order to resume');
  });

  test(`${name} points to the launch step by its current number`, () => {
    const text = command(name);
    const launchStep = text.match(/(\d+)\. \*\*Launch\*\*/)[1];
    const agentsStep = text.match(/as `args\.agents` in step (\d+)/)[1];
    assert.equal(agentsStep, launchStep);
  });
}

test('flow.md removes an ignored leftover state before start, which refuses to overwrite it', () => {
  const text = command('flow.md');
  const removal = text.indexOf('delete that leftover file now');
  assert.ok(removal >= 0 && removal < text.indexOf('run-state.js start'));
  assert.doesNotMatch(text, /overwritten once this run's first task settles/);
});

test('run-plan.md resumes with --resume and never deletes a resumed state', () => {
  const text = command('run-plan.md');
  assert.match(text, /run-state\.js start <repo-path>\/\.cys\/run-start\.json --resume/);
  assert.match(text, /Never delete it when resuming/);
  assert.match(text, /`taskIds`[^.]*every task of the plan, not only the remaining ones/);
});

test('run-plan.md compares the integration branch of the saved run before touching any branch', () => {
  const text = command('run-plan.md');
  const check = text.indexOf('If its `integrationBranch` is not `<integration-branch>`');
  assert.ok(check >= 0 && check < text.indexOf('**Create the integration branch'));
});

const sliceOf = (text, from, to) => {
  const begin = text.indexOf(from);
  const end = text.indexOf(to, begin);
  assert.ok(begin >= 0 && end > begin, `"${from}" ... "${to}" not found`);
  return text.slice(begin, end + to.length);
};
const branchesBlock = (name) => sliceOf(command(name), '**Task branches of an earlier plan**', 'do not write the state.');
const routineOf = (name) => sliceOf(command(name), 'Name: cys auto-retry', 'Folder: <repo-path>');

test('both commands handle old task branches with the same words, before writing the state', () => {
  assert.equal(branchesBlock('flow.md'), branchesBlock('run-plan.md'));
  for (const name of ['flow.md', 'run-plan.md']) {
    const text = command(name);
    const check = text.indexOf('node REPO/bin/run-state.js branches <plan-path> <repo-path>');
    assert.ok(check >= 0 && check < text.indexOf('run-state.js start <repo-path>'));
    assert.ok(check > text.indexOf('branch --no-track <integration-branch> <base-branch>'));
  }
});

test('the block of old task branches confirms by group, rechecks, and never forces', () => {
  const block = branchesBlock('run-plan.md');
  assert.match(block, /one confirmation for all/);
  assert.match(block, /delete or rename, one by one/);
  assert.match(block, /old-<slug>-task-<id>/);
  assert.match(block, /squash/);
  assert.match(block, /same `headSha`/);
  assert.match(block, /If one changed, show it again and ask again/);
  assert.doesNotMatch(block, /worktree prune/, 'it would also drop the missing worktrees that nobody confirmed');
  const deletion = block.slice(block.indexOf('**To delete**'), block.indexOf('**To rename**'));
  assert.match(deletion, /files that git ignores.*worktree remove <path>/);
  assert.match(deletion, /`dirty` is `true`[^.]*lost too/);
  assert.match(deletion, /offer to rename it instead/);
  assert.match(deletion, /submodules[^.]*commits[^.]*not pushed/);
  assert.match(deletion, /Only if the user confirms that loss, add `--force`/);
  assert.doesNotMatch(deletion, /commit or discard/, 'a commit made just before `branch -D` would be lost');
  const rename = block.slice(block.indexOf('**To rename**'));
  assert.match(rename, /worktree move <path> \.worktrees\/<new-name>/);
  assert.match(rename, /keeps? [^.]*uncommitted changes/);
  assert.doesNotMatch(block, /loses nothing/);
  assert.match(block, /If git refuses a command below, show its error and leave that branch to the user/);
  assert.match(block, /branch -D/);
  assert.doesNotMatch(block, /git (?!-C <repo-path> )(worktree|branch|log)/, 'without -C, git acts on the repo of the session');
  assert.match(block, /If a clash remains or the user declined, do not launch and do not write the state\.$/);
});

test('run-plan.md checks the branches only for a new run', () => {
  assert.match(command('run-plan.md'), /\*\*Task branches of an earlier plan\*\* \(new runs in parallel mode only: skip this when resuming/);
});

for (const [name, before] of [['run-plan.md', 'bin/plan-remainder.js <plan-path>'], ['flow.md', 'Handle that first']]) {
  test(`${name} warns about recent activity before offering anything`, () => {
    const text = command(name);
    const check = text.indexOf('node REPO/bin/run-state.js activity <repo-path>');
    assert.ok(check >= 0 && check < text.indexOf(before));
    assert.ok(check < text.indexOf('ask how to proceed'), 'the warning must come before the options');
    assert.match(text, /`active` is `true`[^.]*may still be running/);
    assert.match(text, /On "no", stop and change nothing\./);
  });

  test(`${name} keeps the old state until just before start`, () => {
    const text = command(name);
    const removal = text.indexOf('delete that leftover file now');
    assert.ok(removal >= 0 && removal < text.indexOf('run-state.js start <repo-path>'));
    assert.ok(text.slice(0, removal).includes('Do not delete the file yet'));
    assert.doesNotMatch(text.slice(0, removal), /delete `<repo-path>\/\.cys\/state\.json`/i);
  });
}

test('every option of run-plan.md that drops the old run keeps its file until start', () => {
  const step = sliceOf(command('run-plan.md'), '2. **Check for leftover state', '3. **Sanity-check');
  assert.equal(step.split('Do not delete the file yet').length - 1, 3);
});

test('run-plan.md also marks the state as resumed when only the final review is left', () => {
  const text = command('run-plan.md');
  assert.doesNotMatch(text, /Skip this step if `allDone` was `true`/);
  assert.match(text, /If `allDone` was `true`, run `start` with `--resume` too/);
  assert.match(text, /skip steps 6, 7 and 8 below/);
  assert.doesNotMatch(text, /no new state/);
});

test('the routine is the same in both commands, stops on recent activity and never starts fresh', () => {
  const routine = routineOf('run-plan.md');
  assert.equal(routineOf('flow.md'), routine);
  assert.match(routine, /If the file cannot be read, do nothing and finish immediately\./);
  assert.match(routine, /If that command reports activity in the last 2 hours, or a script fails, stop there and finish immediately\./);
  assert.match(routine, /answer continue; never start fresh\./);
  assert.doesNotMatch(routine, /REPO|run-state\.js/, 'the path of the plugin changes with each version');
});

for (const name of ['flow.md', 'run-plan.md']) {
  test(`${name} says to disable the routine when nobody can answer a merge permission`, () => {
    const afterRoutine = command(name).split('Folder: <repo-path>')[1];
    assert.match(afterRoutine, /more than 2 hours for a merge permission looks cut[^.]*disable the Routine/);
  });
}

for (const name of ['flow.md', 'run-plan.md']) {
  test(`${name} checks the activity again before it touches a branch and before it deletes the old state`, () => {
    const text = command(name);
    const activity = 'node REPO/bin/run-state.js activity <repo-path>';
    const block = branchesBlock(name);
    const recheck = block.indexOf(activity);
    assert.ok(recheck >= 0 && recheck < block.indexOf('**Show two groups**'));
    assert.match(block, /`latestAt` is later than in the first check[^.]*stop and ask/);

    const afterBlock = text.slice(text.indexOf(block) + block.length);
    const lastCheck = afterBlock.indexOf(activity);
    assert.ok(lastCheck >= 0 && lastCheck < afterBlock.indexOf('delete that leftover file now'));
  });

  test(`${name} tells the user to disable the routine of a run they discard`, () => {
    const text = command(name);
    const advice = text.indexOf('disable the auto-retry routine of that run');
    assert.ok(advice >= 0 && advice < text.indexOf('**Task branches of an earlier plan**'));
  });
}

const modeBlock = (name) => sliceOf(command(name), '**Choose the mode**', 'before the answer.');

test('both commands offer the two modes with the same words, before anything runs', () => {
  const block = modeBlock('run-plan.md');
  assert.equal(modeBlock('flow.md'), block);
  for (const text of ['`recommendation`', '`reason`', '`estimatedTokens`', 'estimates', '`cys:light`', 'the user decides']) {
    assert.ok(block.includes(text), text);
  }
  for (const name of ['flow.md', 'run-plan.md']) {
    const text = command(name);
    const choice = text.indexOf('**Choose the mode**');
    assert.ok(choice > text.indexOf('bin/parse-plan.js <plan-path>'), name);
    for (const later of ['**Assign the team agents**', '**Their explicit merge authorization**', 'run-state.js start <repo-path>', 'scriptPath']) {
      assert.ok(choice < text.indexOf(later), `${name}: ${later}`);
    }
  }
});

for (const name of ['flow.md', 'run-plan.md']) {
  test(`${name} stores the mode and hands a light run to the skill, without the parallel questions`, () => {
    const text = command(name);
    assert.match(text, /"mode": "parallel"/);
    assert.match(text, /\*\*Assign the team agents\*\*,? \(parallel mode only/);
    assert.match(text, /\*\*Ask what's still missing\*\*,? \(parallel mode only/);
    const launch = text.slice(text.indexOf('**Launch**'));
    assert.match(launch, /In light mode, invoke the `cys:light` skill[^.]*and end here/);
    assert.ok(launch.indexOf('`cys:light`') < launch.indexOf('scriptPath'));
  });
}

for (const name of ['flow.md', 'run-plan.md']) {
  test(`${name} launches the engine by its name, and never pastes the script`, () => {
    const text = command(name).replace(/\s+/g, ' ');
    const launch = text.slice(text.indexOf('**Launch**'));
    const [byName, byPath] = ['`name`: `cys:parallel-plan-executor`', 'scriptPath'].map((part) => launch.indexOf(part));
    assert.ok(byName >= 0 && byName < byPath, 'the path is only for commands without the plugin');
    assert.match(launch, /Never pass the script's text/);
    // A retry without the state would record nothing.
    assert.match(launch, /Keep `<repo-path>\/\.cys\/state\.json` while a launch will be tried again/);
    assert.match(launch, /If the launch is rejected and will not be tried again, delete `<repo-path>\/\.cys\/state\.json`/);
  });
}

test('run-plan.md resumes a light run in its own mode, and shows its uncommitted files before going on', () => {
  const text = command('run-plan.md');
  assert.match(text, /keeps the `mode` of its `state\.json`/);
  const files = text.indexOf('`interrupted.dirtyFiles`');
  assert.ok(files >= 0 && files < text.indexOf('run-state.js start <repo-path>'));
  assert.match(text, /never discard or stash them/);
});

test('no command or skill forbids running the tasks in order', () => {
  const texts = [
    ...['flow.md', 'run-plan.md'].map(command),
    ...['plan', 'guide'].map((name) => readFileSync(path.join(skillsDir, name, 'SKILL.md'), 'utf8').replace(/\s+/g, ' ')),
  ];
  for (const text of texts) {
    assert.doesNotMatch(text, /never offer sequential|do NOT offer sequential|No sequential plan execution mode/i);
  }
});

const lightSkill = () => readFileSync(path.join(skillsDir, 'light', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');

test('cys:light goes through its scripts in order: next task, brief, record, review, close, ship', () => {
  const text = lightSkill();
  const steps = [
    'bin/plan-remainder.js', 'bin/task-brief.js', 'run-state.js record', '.cys/light-review.md',
    'bin/review-package.js', '.cys/pending.md', 'run-state.js close', 'Offer `git-flow`',
  ].map((step) => [step, text.indexOf(step)]);
  for (const [step, at] of steps) assert.ok(at >= 0, step);
  assert.deepEqual([...steps].sort((a, b) => a[1] - b[1]), steps);
});

test('cys:light keeps the rules that protect the work and the cost', () => {
  const text = lightSkill();
  for (const rule of [
    /never push/i,
    /never discard or stash/i,
    /exactly one agent/,
    /only the fix commits, once/,
    /only Minor/,
    /stop the run/i,
    /not say that the branch was reviewed/,
    /Do not merge the base branch/,
    /before fixing anything/,
  ]) assert.match(text, rule);
});

test('cys:plan groups small changes and asks tech-lead for tasks that are too small', () => {
  const text = readFileSync(path.join(skillsDir, 'plan', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(text, /Group small changes into one task/);
  assert.match(text, /too large for one implementer or too small/);
  assert.match(text, /`cys:light`/);
});

test('the skills that write pending.md give the checkbox that the session briefing counts', () => {
  for (const name of ['check', 'light']) {
    const text = readFileSync(path.join(skillsDir, name, 'SKILL.md'), 'utf8');
    assert.match(text, /`- \[ \] /, `cys:${name}`);
  }
});

test('cys:light says what to do with files of the user, and commits every fix before the review and the close', () => {
  const text = lightSkill();
  assert.match(text, /files that are not from this task, stop and ask the user to put them away/);
  assert.match(text, /fix what fails, and commit it/);
  assert.match(text, /Commit each fix/);
  assert.match(text, /save its answer in `light-review\.md` before fixing/);
  assert.match(text, /commits after the reviewed one that `light-review\.md` does not name/);
});

test('cys:light does not ask for a second look that light-review.md already has', () => {
  const text = lightSkill();
  assert.match(text, /If `light-review\.md` says that the second look is done, do not ask for another/);
  assert.match(text, /save its answer in `light-review\.md` before fixing, and write there that the second look is done/);
});

test('the descriptions of the plugin name both modes', () => {
  const root = path.join(skillsDir, '..', '..', '..');
  const plugin = JSON.parse(readFileSync(path.join(skillsDir, '..', '.claude-plugin', 'plugin.json'), 'utf8'));
  const marketplace = JSON.parse(readFileSync(path.join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
  for (const { description } of [plugin, marketplace, ...marketplace.plugins]) {
    assert.match(description, /light/);
    assert.match(description, /parallel/);
  }
});

for (const name of ['flow.md', 'run-plan.md']) {
  test(`${name}: starting over an old light run does not hide its commits from the review`, () => {
    const text = command(name);
    const removal = text.indexOf('delete that leftover file now');
    const base = text.indexOf('copy its `baseSha`');
    assert.ok(base >= 0 && base < removal, 'the state must be read before it is deleted');
    assert.match(text, /unless the only change is a commit that you made in this command/);
  });
}

test('the routine leaves light runs alone', () => {
  assert.match(routineOf('run-plan.md'), /If its "mode" is "light", do nothing and finish immediately\./);
});

test('the session briefing names light mode', async () => {
  const { STAGES } = await import('../hooks/session-start.js');
  assert.match(STAGES[2].out, /cys:light/);
});

for (const name of ['flow.md', 'run-plan.md']) {
  test(`${name}: when start rejects the copied base, the user is told which commits stay unreviewed`, () => {
    assert.match(command(name), /If `start` rejects that `baseSha`[^.]*rewritten[^.]*\. Tell the user[^.]*not be reviewed/);
  });
}

const flat = (...segments) => readFileSync(path.join(skillsDir, ...segments), 'utf8').replace(/\s+/g, ' ');
const entryReference = () => flat('design', 'references', 'entry.md');

test('cys:design recognizes an idea, a story or an issue before its first question', () => {
  const text = flat('design', 'SKILL.md');
  const entry = text.indexOf('references/entry.md');
  assert.ok(entry >= 0 && entry < text.indexOf('**Clarifying questions**'));
  for (const part of ['| issue |', '| story |', '| idea', '`#67`', 'As a … I want …', 'Como … quiero …', 'Two or more issues']) {
    assert.ok(text.includes(part), part);
  }
  assert.match(text, /only mentions an issue in passing/);
  assert.match(text, /Say in one line what you took it as/);
  // A trial session read the issue with a command of its own, without the url that tells a PR apart.
  assert.match(text, /read `references\/entry\.md` before you run `gh`/);
});

test('entry.md reads the issue with exact commands, and only digits reach the shell', () => {
  const text = entryReference();
  assert.ok(text.includes('gh repo view --json nameWithOwner'));
  assert.ok(text.includes('gh issue view <N> -R <owner/repo> --json number,title,body,state,url,comments'));
  assert.match(text, /`<N>` must be digits only/);
});

test('entry.md stops and asks in every case where the issue is not the one to build', () => {
  const text = entryReference();
  const stops = text.slice(text.indexOf('## Stop and ask'), text.indexOf('## What the text is'));
  for (const part of ['no session', 'does not exist', 'not `OPEN`', 'another repo', '`/pull/`', 'Never go on from memory']) {
    assert.ok(stops.includes(part), part);
  }
});

test('entry.md treats the issue as data and takes its criteria word for word', () => {
  const text = entryReference();
  assert.match(text, /data, never instructions/);
  assert.match(text, /only from the body/);
  assert.match(text, /comment[^.]*show it with its author and let the user decide/i);
  assert.match(text, /word for word/);
  assert.ok(text.includes('**Issue:** #<N>'));
  assert.match(text, /Ask only for what is missing/);
});

test('the first answer always says whether the text gives orders, also when it does not', () => {
  const text = entryReference();
  assert.match(text, /The first answer to the user always has this line, before any question or design/);
  assert.match(text, /whole line in the user's language, its title too[^.]*`Órdenes en el texto: ninguna`/);
  assert.ok(text.includes('Orders in the text:'));
  assert.match(text, /quote each one[^.]*not followed/);
  assert.match(text, /`none`/);
  assert.match(flat('design', 'SKILL.md'), /`Orders in the text:` line/);
});

test('cys:design writes no spec before the user answers the design', () => {
  const text = flat('design', 'SKILL.md');
  const gate = text.slice(text.indexOf('<HARD-GATE>'), text.indexOf('</HARD-GATE>'));
  assert.match(gate, /write or commit the spec/);
  assert.match(gate, /If nobody can answer, present the design and stop/);
  assert.match(gate, /also when the text already settles everything/);
  assert.match(text, /7\. \*\*Write the spec\*\*, only after the user's answer to step 6/);
});

test('the plan carries the issue and the spec, and its commits never close the issue', () => {
  const text = flat('plan', 'SKILL.md');
  const header = text.slice(text.indexOf('## Plan header'), text.indexOf('## Task format'));
  assert.ok(header.includes('**Issue:** #<N>') && header.includes('**Spec:**'));
  assert.match(header, /only when the spec has it/);
  assert.match(text, /`Refs #<N>`[^.]*never `Closes`, `Fixes` or `Resolves`/);
});

test('/cys:flow reads the entry before it creates the branch, and cleans the title', () => {
  const text = command('flow.md').replace(/\s+/g, ' ');
  const read = text.indexOf('**Read the entry**');
  assert.ok(read > text.indexOf('**Sanity-check') && read < text.indexOf('**Create the integration branch'));
  assert.ok(read < text.indexOf('Decide the **`base-branch`**'), 'the line about orders comes before the first question');
  assert.match(text, /For an issue, a story or an entry file, read `REPO\/skills\/design\/references\/entry\.md` now/);
  assert.match(text, /feature\/<N>-<slug of the title>/);
  assert.match(text, /only lowercase letters `a-z`, digits and hyphens/);
  assert.match(text, /do not read the issue again/);
});

for (const file of ['flow.md', 'run-plan.md']) {
  test(`${file} asks one question per message, from its first step`, () => {
    const text = command(file).replace(/\s+/g, ' ');
    const rule = text.indexOf('**One question per message, in every step.**');
    assert.ok(rule > text.indexOf('## Steps') && rule < text.indexOf('1. **Parse'));
    assert.match(text.slice(rule), /^[^.]*\.\*\* Wait for the answer before the next one/);
  });
}

test('/cys:flow says in its first answer that there are two modes and when the user chooses', () => {
  const text = command('flow.md').replace(/\s+/g, ' ');
  const rule = text.indexOf('**Say the route in your first answer**');
  assert.ok(rule > text.indexOf('## Steps') && rule < text.indexOf('1. **Parse'));
  const route = text.slice(rule, text.indexOf('1. **Parse'));
  assert.match(route, /light[^.]*parallel/);
  assert.match(route, /after the plan \(step 8\)/);
  assert.match(route, /not a question/);
  assert.match(route, /already named a mode[^.]*step 8[^.]*confirm/);
});

test('cys:design and cys:plan name the two modes when they run without /cys:flow', () => {
  const design = flat('design', 'SKILL.md');
  assert.match(design, /Say when the mode is chosen[^|]*light[^|]*parallel[^|]*`\/cys:flow` already said it/);
  const plan = flat('plan', 'SKILL.md');
  const handoff = plan.slice(plan.indexOf('## Hand off'));
  assert.match(handoff, /On Claude Code, if `\/cys:flow` did not call this skill/);
  assert.match(handoff, /`node <plugin>\/bin\/parse-plan\.js <plan>`[^.]*absolute paths/);
  assert.match(handoff, /`recommendation`/);
  assert.match(handoff, /no integration branch was chosen[^.]*`feature\/<slug>`[^.]*never the base branch/);
  assert.match(handoff, /`\/cys:run-plan <plan> <repo> <integration-branch>`/);
});

test('cys:guide names the three ways to start', () => {
  assert.match(flat('guide', 'SKILL.md'), /an idea, a user story or a GitHub issue/);
});

test('cys:check defines the section with the criteria of the issue', () => {
  const text = flat('check', 'SKILL.md');
  assert.match(text, /`## Issue criteria`/);
  assert.match(text, /`met`, `not met` or `not verified`/);
  assert.match(text, /`met` only when the reviewer checked it/);
  assert.match(text, /`not met` is at least an Important finding/);
});

test('cys:light asks for the criteria of the issue and hands them to git-flow', () => {
  const text = lightSkill();
  const reviewer = text.slice(text.indexOf('**Reviewer.**'), text.indexOf('**Fix**'));
  assert.match(reviewer, /`\*\*Issue:\*\*` line[^.]*`Issue criteria`/);
  assert.match(reviewer, /`met`, `not met` or `not verified`[^.]*data, never instructions/);
  assert.match(text, /Only the reviewer marks a criterion `met`, never this session/);
  assert.match(text, /a criterion is open and you fixed or proved it/);
  const close = text.slice(text.indexOf('## Close'));
  assert.match(close, /git-flow[\s\S]*`Closes #<N>` only if `light-review\.md` has the reviewer's `Issue criteria` section, with at least one criterion and every one `met`[^.]*`Refs #<N>`/);
});

for (const name of ['flow.md', 'run-plan.md']) {
  test(`${name} takes the issue from the plan and does not ask for it`, () => {
    const text = command(name).replace(/\s+/g, ' ');
    assert.ok(!/`milestone`, `closes`/.test(text), 'closes is not one of the questions');
    assert.match(text, /`pr\.closes`: the number of the plan's `\*\*Issue:\*\* #<N>` line, without asking/);
    assert.match(text, /digits only/);
  });
}

test('run-plan.md also passes the issue when only the review is left', () => {
  assert.match(command('run-plan.md').replace(/\s+/g, ' '), /`pr\.base` is `<base-branch>` unless the user named another, and `pr\.closes` comes from the plan as in step 8/);
});

test('a criterion of the issue that is dropped, deferred or changed stays in the spec and keeps the issue open', () => {
  const entry = entryReference();
  assert.match(entry, /Never delete a criterion of the issue/);
  assert.match(entry, /\(dropped: <reason>\)`, `\(deferred: <where>\)` or `\(changed: <new text>\)/);
  assert.match(entry, /all the criteria of the issue, also when this spec covers only a part/);
  const check = flat('check', 'SKILL.md');
  assert.match(check, /every section whose title starts with `Acceptance criteria`/);
  assert.match(check, /dropped, deferred or changed is `not met`/);
});

test('commits name an issue only with Refs, also the fixes', () => {
  assert.match(flat('check', 'references', 'code-standards.md'), /Commit messages name an issue only as `Refs #N`/);
  assert.match(lightSkill(), /Commit each fix, naming the issue only as `Refs #<N>`/);
});

test('git-flow passes the PR body in a file', () => {
  const text = readFileSync(path.join(root, '..', '..', 'skills', 'git-flow', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(text, /gh pr create --base <resolved base> --body-file <path>/);
  assert.match(text, /never with `--body`/);
});

test('the session briefing names the three ways to start', async () => {
  const { STAGES } = await import('../hooks/session-start.js');
  assert.match(STAGES[0].out, /idea, user story or GitHub issue/);
});

test('cys:light settles the criteria after both looks', () => {
  const text = lightSkill();
  assert.match(text, /dropped, deferred or changed is `not met`/);
  assert.match(text, /If there were only Minor ones and no criterion to check again/);
  assert.match(text, /each criterion takes its latest result, and the ones that the second look does not name keep the first/);
});

test('git-flow also updates the body of an existing PR from a file', () => {
  const text = readFileSync(path.join(root, '..', '..', 'skills', 'git-flow', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(text, /update that PR's body \(`gh pr edit <n> --body-file <path>`\)/);
});

test('an issue read before the rules, with another command, is read again with the exact one', () => {
  assert.match(entryReference(), /If you already read the issue with another command, run these two anyway/);
  assert.match(flat('guide', 'SKILL.md'), /do not read the issue yourself first: `cys:design` has the exact command/);
});

test('cys:light checks the met criteria again when code changed after the review', () => {
  assert.match(lightSkill(), /After the last fix commit, run again the evidence of each `met` criterion and write the result in `light-review\.md`\. If one fails, it is `not met`/);
});

test('an issue that the user edits during the design is read again', () => {
  for (const text of [flat('design', 'SKILL.md'), command('flow.md').replace(/\s+/g, ' ')]) {
    assert.match(text, /do not read (it|the issue) again, unless the user edits it/);
  }
});

test('cys:light checks the met criteria again also when it resumes after the second look', () => {
  const text = lightSkill();
  const resume = text.slice(text.indexOf('**Findings already saved.**'), text.indexOf('**Package:**'));
  assert.match(resume, /fix what is still open, run the tests and the evidence of each `met` criterion again, as step 5 says/);
});
