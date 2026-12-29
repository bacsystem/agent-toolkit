import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parsePlan, parsePlanWithDiagnostics, extractTaskBlock } from '../src/plan-parser.js';
import { buildGraph } from '../src/graph-builder.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const samplePlan = readFileSync(path.join(here, 'fixtures/sample-plan.md'), 'utf8');

test('parses task id, title, files, and interfaces', () => {
  const tasks = parsePlan(samplePlan);
  assert.equal(tasks.length, 3);

  assert.deepEqual(tasks[0], {
    id: 1,
    title: 'Widget core',
    files: { create: ['src/widget.js'], modify: [], test: ['tests/widget.test.js'] },
    interfaces: { consumes: [], produces: ['createWidget'] },
  });

  assert.deepEqual(tasks[2].files, {
    create: ['src/bridge.js'],
    modify: ['src/widget.js'],
    test: ['tests/bridge.test.js'],
  });
  assert.deepEqual(tasks[2].interfaces.consumes.sort(), ['createGadget', 'createWidget']);
});

test('strips line-range suffixes from Modify paths', () => {
  const text = [
    '### Task 1: X',
    '',
    '**Files:**',
    '- Modify: `src/existing.py:123-145`',
    '',
    '**Interfaces:**',
    '- Consumes:',
    '- Produces:',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const [task] = parsePlan(text);
  assert.deepEqual(task.files.modify, ['src/existing.py']);
});

test('handles a real excerpt from the business-core plan without throwing', () => {
  const excerpt = readFileSync(path.join(here, 'fixtures/business-core-excerpt.md'), 'utf8');
  const tasks = parsePlan(excerpt);
  assert.ok(tasks.length >= 1);
  assert.ok(tasks[0].title.length > 0);
});

test('solo extrae símbolos entre backticks, ignorando las palabras de prosa', () => {
  const text = [
    '### Task 1: X',
    '',
    '**Interfaces:**',
    '- Consumes: the `loadConfig()` helper and the widget utilities from task 3',
    '- Produces: the `makeA()` factory used by every later task that needs widgets',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const [task] = parsePlan(text);
  assert.deepEqual(task.interfaces.consumes, ['loadConfig']);
  assert.deepEqual(task.interfaces.produces, ['makeA']);
});

test('trata "Consumes: None" y "Produces: None" como interfaces vacías', () => {
  const text = [
    '### Task 1: X',
    '',
    '**Interfaces:**',
    '- Consumes: None',
    '- Produces: None (pure scaffolding)',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const [task] = parsePlan(text);
  assert.deepEqual(task.interfaces, { consumes: [], produces: [] });
});

test('rechaza un plan con ids de tarea duplicados en vez de perder una tarea en silencio', () => {
  const text = [
    '### Task 1: A',
    '',
    '- [ ] **Step 1: x**',
    '',
    '### Task 1: B',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  assert.throws(() => parsePlan(text), /[Dd]uplicate task id 1/);
});

test('preserva rutas con dos puntos (drive de Windows) al quitar rangos de líneas', () => {
  const text = [
    '### Task 1: X',
    '',
    '**Files:**',
    '- Modify: `C:/legacy/app.py:10-20`',
    '- Modify: `src/utils.py:88`',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const [task] = parsePlan(text);
  assert.deepEqual(task.files.modify, ['C:/legacy/app.py', 'src/utils.py']);
});

test('una sección termina también en un header bold de varias palabras', () => {
  const text = [
    '### Task 1: X',
    '',
    '**Files:**',
    '- Create: `a.js`',
    '',
    '**Extra Notes:**',
    '- Modify: `b.js` is mentioned here as prose, not as a Files entry',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const [task] = parsePlan(text);
  assert.deepEqual(task.files.create, ['a.js']);
  assert.deepEqual(task.files.modify, []);
});

test('una ruta entre backticks cuenta como UN símbolo, no como fragmentos', () => {
  const text = [
    '### Task 1: A',
    '',
    '**Interfaces:**',
    '- Produces: `src/widgets/factory.js` module',
    '',
    '- [ ] **Step 1: x**',
    '',
    '### Task 2: B',
    '',
    '**Interfaces:**',
    '- Consumes: `src/utils/helpers.js`',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const tasks = parsePlan(text);
  assert.deepEqual(tasks[0].interfaces.produces, ['src/widgets/factory.js']);
  assert.deepEqual(tasks[1].interfaces.consumes, ['src/utils/helpers.js'],
    'fragmentar la ruta convertiría "src" en un símbolo compartido por medio plan');
});

test('quita también rangos de líneas múltiples (":10-20,40-55")', () => {
  const text = [
    '### Task 1: X',
    '',
    '**Files:**',
    '- Modify: `src/app.py:10-20,40-55`',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const [task] = parsePlan(text);
  assert.deepEqual(task.files.modify, ['src/app.py']);
});

test('una anotación bold con texto detrás NO termina la sección; un header solo en su línea sí', () => {
  const text = [
    '### Task 1: X',
    '',
    '**Files:**',
    '- Create: `a.js`',
    '',
    '**Watch Out:** do not touch generated files',
    '- Modify: `b.js`',
    '',
    '**Non-Goals:**',
    '- Modify: `c.js` mentioned as prose only',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const [task] = parsePlan(text);
  assert.deepEqual(task.files.create, ['a.js']);
  assert.deepEqual(task.files.modify, ['b.js'],
    'la anotación inline no debe cortar la sección (b.js se perdía en silencio)');
});

test('una tarea sin sección **Interfaces:** genera un warning (hallazgo de revisión externa 2026-07-22: un typo en el header — p. ej. **Interface:** — borraba todas las dependencias por símbolo de la tarea sin un solo aviso, el único caso del parser que callaba)', () => {
  const text = [
    '### Task 1: Producer fine',
    '',
    '**Files:**',
    '- Create: `a.js`',
    '',
    '**Interfaces:**',
    '- Produces: `foo`',
    '',
    '- [ ] **Step 1: x**',
    '',
    '### Task 2: Section missing entirely',
    '',
    '**Files:**',
    '- Create: `b.js`',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const { tasks, warnings } = parsePlanWithDiagnostics(text);
  assert.deepEqual(tasks[1].interfaces, { consumes: [], produces: [] });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Task 2/);
  assert.match(
    warnings[0],
    /no .*Interfaces:.*section/i,
    'la ausencia total de la sección debe avisar — es el caso más destructivo y era el único silencioso'
  );
});

test('una tarea sin sección **Files:** genera un warning (mismo mecanismo que el fix de **Interfaces:** en 0.6.22: extractSection aplanaba ausente y vacío a "", así que un typo como **File:** borraba la serialización por archivos de la tarea sin aviso)', () => {
  const text = [
    '### Task 1: Header typo',
    '**File:**',
    '- Create: `a.js`',
    '**Interfaces:**',
    '- Consumes: None',
    '- Produces: None',
  ].join('\n');

  const { tasks, warnings } = parsePlanWithDiagnostics(text);

  assert.deepEqual(tasks[0].files, { create: [], modify: [], test: [] });
  assert.match(
    warnings.join('\n'),
    /Task 1.*no .*Files:.*section/i,
    'la ausencia de **Files:** debe avisar — sin ella la tarea es invisible para la serialización por archivos'
  );
});

test('una tarea CON sección **Files:** correcta no gana warnings nuevos (regresión)', () => {
  const text = [
    '### Task 1: Fine',
    '**Files:**',
    '- Create: `a.js`',
    '**Interfaces:**',
    '- Consumes: None',
    '- Produces: None',
  ].join('\n');

  const { warnings } = parsePlanWithDiagnostics(text);
  assert.equal(warnings.filter((w) => /Files/.test(w)).length, 0);
});

test('el plan de ejemplo hello-parallel no gana warnings nuevos (regresión: es un plan bien formado)', () => {
  const examplePlan = readFileSync(
    path.join(here, '../examples/hello-parallel/plan.md'),
    'utf8'
  );
  const { warnings } = parsePlanWithDiagnostics(examplePlan);
  assert.deepEqual(warnings, []);
});

test('warns cuando una línea Consumes/Produces con contenido no tiene ningún backtick', () => {
  const text = [
    '### Task 1: A',
    '',
    '**Files:**',
    '- Create: `a.js`',
    '',
    '**Interfaces:**',
    '- Produces: makeWidget() factory',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const { tasks, warnings } = parsePlanWithDiagnostics(text);
  assert.deepEqual(tasks[0].interfaces.produces, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Task 1/);
  assert.match(warnings[0], /no backtick/);
});

test('un símbolo de 1 carácter se descarta con un warning que dice la causa REAL (hallazgo de revisión externa 2026-07-22: el warning genérico "no backtick-quoted symbols" mentía — la línea sí los tenía)', () => {
  const text = [
    '### Task 1: Uses short symbol',
    '',
    '**Files:**',
    '- Create: `a.js`',
    '',
    '**Interfaces:**',
    '- Consumes: `x`',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const { tasks, warnings } = parsePlanWithDiagnostics(text);
  assert.deepEqual(tasks[0].interfaces.consumes, [], 'el filtro se mantiene: 1 char no es símbolo');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Task 1/);
  assert.match(
    warnings[0],
    /single-character/i,
    'el warning debe nombrar la causa real (símbolo de 1 carácter descartado), no "no backtick-quoted symbols"'
  );
  assert.match(warnings[0], /`x`/, 'debe citar el símbolo descartado para que sea encontrable');
});

test('no warnea por "None" ni por líneas correctamente backtickeadas', () => {
  const text = [
    '### Task 1: A',
    '',
    '**Files:**',
    '- Create: `a.js`',
    '',
    '**Interfaces:**',
    '- Consumes: None',
    '- Produces: None (pure scaffolding)',
    '',
    '- [ ] **Step 1: x**',
    '',
    '### Task 2: B',
    '',
    '**Files:**',
    '- Create: `b.js`',
    '',
    '**Interfaces:**',
    '- Consumes: `makeA()`',
    '- Produces: `makeB()`',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const { warnings } = parsePlanWithDiagnostics(text);
  assert.deepEqual(warnings, []);
});

// Bug real encontrado escribiendo un plan a mano: anidar los símbolos como sub-bullets
// en vez de dejarlos en la misma línea dejaba "- Consumes:"/"- Produces:" con el valor
// vacío — indistinguible del "None" intencional — y el grafo salía completamente vacío
// sin un solo warning. Ver docs/cys/specs (o el reporte del usuario) para la evidencia.
test('warns cuando Consumes/Produces queda vacío después de los dos puntos, con hint de nested-list si sigue un sub-bullet', () => {
  const text = [
    '### Task 1: A',
    '',
    '**Files:**',
    '- Create: `a.js`',
    '',
    '**Interfaces:**',
    '- Consumes:',
    '  - `some.Symbol`',
    '- Produces: `makeB()`',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const { tasks, warnings } = parsePlanWithDiagnostics(text);
  assert.deepEqual(tasks[0].interfaces.consumes, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Task 1/);
  assert.match(warnings[0], /no value after the colon/);
  assert.match(warnings[0], /nested list/);
});

test('warns (sin el hint de nested-list) cuando queda vacío sin un sub-bullet siguiente', () => {
  const text = [
    '### Task 1: A',
    '',
    '**Files:**',
    '- Create: `a.js`',
    '',
    '**Interfaces:**',
    '- Consumes:',
    '- Produces: `makeB()`',
    '',
    '- [ ] **Step 1: x**',
  ].join('\n');
  const { warnings } = parsePlanWithDiagnostics(text);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /no value after the colon/);
  assert.doesNotMatch(warnings[0], /nested list/);
});

test('parses a plan with CRLF line endings identically to LF', () => {
  // Normalize the on-disk fixture to LF first (git checkout settings such as
  // core.autocrlf can already have converted it) before forcing it to CRLF,
  // so this test faithfully represents a Windows CRLF checkout regardless of
  // how the fixture itself was checked out.
  const lfPlan = samplePlan.replace(/\r\n/g, '\n');
  const crlfPlan = lfPlan.replace(/\n/g, '\r\n');
  const lfTasks = parsePlan(lfPlan);
  const crlfTasks = parsePlan(crlfPlan);

  assert.equal(crlfTasks.length, 3);
  assert.deepEqual(crlfTasks, lfTasks);
});

const taskLines = (id, file, extra = []) => [
  `### Task ${id}: T${id}`, '', '**Files:**', `- Create: \`${file}\``, '',
  '**Interfaces:**', '- Consumes: None', '- Produces: None', '', ...extra, '',
];
const idsOf = (lines) => parsePlan(lines.join('\n')).map((t) => t.id);
const EXAMPLE = '### Task 9: Example';

for (const [name, open, inner, close] of [
  ['backticks', '```markdown', [], '```'],
  ['tildes', '~~~', [], '~~~'],
  ['a longer outer fence', '````markdown', ['```js', 'x', '```'], '````'],
  ['3 spaces of indent', '   ```', [], '   ```'],
  ['a closing fence longer than the opening one', '```', [], '`````'],
  ['spaces and tabs after the closing fence', '```', [], '``` \t'],
]) {
  test(`a task header inside a code block is ignored, with a warning that gives its line: ${name}`, () => {
    const lines = [...taskLines(1, 'a.js', [open, ...inner, EXAMPLE, close]), ...taskLines(2, 'b.js')];
    for (const eol of ['\n', '\r\n']) {
      const { tasks, warnings } = parsePlanWithDiagnostics(lines.join(eol));
      assert.deepEqual(tasks.map((t) => t.id), [1, 2]);
      assert.deepEqual(warnings, [
        `line ${lines.indexOf(EXAMPLE) + 1}: "${EXAMPLE}" is inside a code block and was ignored`,
      ]);
    }
  });
}

test('lines that only look like a fence do not open a code block', () => {
  for (const line of ['    ```', '``', '```js `x`', '~~']) {
    const { tasks, warnings } = parsePlanWithDiagnostics([...taskLines(1, 'a.js', [line]), ...taskLines(2, 'b.js')].join('\n'));
    assert.deepEqual(tasks.map((t) => t.id), [1, 2], line);
    assert.deepEqual(warnings, [], line); // an unclosed block loses no task: only its warning gives it away
  }
});

test('a shorter fence, another character, 4 spaces of indent or a fence with text does not close the block', () => {
  for (const line of ['```', '~~~~', '    ````', '````js']) {
    const lines = [...taskLines(1, 'a.js', ['````', line, EXAMPLE, '````']), ...taskLines(2, 'b.js')];
    assert.deepEqual(idsOf(lines), [1, 2], line);
  }
});

test('an unclosed fence loses no task: it warns and the scan goes on after its line', () => {
  const lines = [
    ...taskLines(1, 'a.js', ['````js']),
    ...taskLines(2, 'b.js', ['```', EXAMPLE, '```']),
  ];
  const { tasks, warnings } = parsePlanWithDiagnostics(lines.join('\n'));
  assert.deepEqual(tasks.map((t) => t.id), [1, 2]);
  assert.deepEqual(warnings, [
    `line ${lines.indexOf('````js') + 1}: code block is never closed; the lines after it are read as normal text`,
    `line ${lines.indexOf(EXAMPLE) + 1}: "${EXAMPLE}" is inside a code block and was ignored`,
  ]);
});

test('the Files and Interfaces sections are not read from a code block', () => {
  const [task] = parsePlan([
    '### Task 1: T1', '', '```markdown', '**Files:**', '- Create: `example.js`', '',
    '**Interfaces:**', '- Produces: `example()`', '```', '',
    '**Files:**', '- Create: `real.js`', '', '**Interfaces:**', '- Produces: `real()`', '',
  ].join('\n'));
  assert.deepEqual(task.files.create, ['real.js']);
  assert.deepEqual(task.interfaces.produces, ['real']);
});

test('the brief keeps the code block whole and ends at the next real task', () => {
  const lines = [...taskLines(1, 'a.js', ['```markdown', EXAMPLE, '```', 'After the example.']), '---', '', ...taskLines(2, 'b.js')];
  const block = extractTaskBlock(lines.join('\n'), 1);
  assert.ok(block.includes(`\`\`\`markdown\n${EXAMPLE}\n\`\`\`\nAfter the example.`));
  assert.ok(!block.includes('### Task 2'));
  assert.equal(extractTaskBlock(lines.join('\n'), 9), null);
});

test('two tasks with one id fail with both lines and the likely cause', () => {
  const lines = [...taskLines(1, 'a.js'), ...taskLines(2, 'b.js'), ...taskLines(2, 'c.js')];
  const first = lines.indexOf('### Task 2: T2') + 1;
  const second = lines.lastIndexOf('### Task 2: T2') + 1;
  assert.throws(() => parsePlan(lines.join('\n')), {
    message: `Duplicate task id 2 (lines ${first} and ${second}) — if one is an example, ` +
      'its code block may be closed too early: use a longer outer fence',
  });
});

test('the two old plans of this repo: one parses, the badly nested one gives both lines', () => {
  const read = (name) => readFileSync(path.join(here, '../../../docs/cys/plans', name), 'utf8');
  const { tasks, warnings } = parsePlanWithDiagnostics(read('2026-07-04-parallel-plan-executor.md'));
  assert.deepEqual(tasks.map((t) => t.id), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(warnings.filter((w) => w.includes('is inside a code block and was ignored')).length, 3);
  assert.throws(() => parsePlan(read('2026-07-19-onboarding.md')), /Duplicate task id 2 \(lines 110 and 335\)/);
});

test('the spellings of one path are one file, and one symbol', () => {
  const plan = (create, produces) => [
    '### Task 1: T1', '', '**Files:**', `- Modify: \`${create}\``, '', '**Interfaces:**', `- Produces: \`${produces}\``, '',
  ].join('\n');
  for (const spelling of ['src/a.js', './src/a.js', 'src/./a.js', '././src/a.js', './src/a.js:12-20']) {
    assert.deepEqual(parsePlan(plan(spelling, 'x1'))[0].files.modify, ['src/a.js'], spelling);
  }
  for (const spelling of ['src/a.js', './src/a.js', 'src/./a.js']) {
    assert.deepEqual(parsePlan(plan('b.js', spelling))[0].interfaces.produces, ['src/a.js'], spelling);
  }
  for (const root of ['./', '././']) {
    assert.deepEqual(parsePlan(plan('b.js', root))[0].interfaces.produces, ['./'], root);
  }
  for (const untouched of ['https://example.com/x', '../a.js', 'src/../a.js', 'src//a.js']) {
    assert.deepEqual(parsePlan(plan('b.js', untouched))[0].interfaces.produces, [untouched]);
  }
});

test('two tasks that spell one file in two ways are serialized, and a hidden cycle shows up', () => {
  const plan = (firstConsumes) => [
    '### Task 1: T1', '', '**Files:**', '- Create: `./a.js`', '', '**Interfaces:**', `- Consumes: ${firstConsumes}`, '',
    '### Task 2: T2', '', '**Files:**', '- Modify: `a.js`', '', '**Interfaces:**', '- Consumes: None', '- Produces: `two()`', '',
  ].join('\n');
  assert.deepEqual(buildGraph(parsePlan(plan('None'))), { 1: [], 2: [1] });
  assert.throws(() => buildGraph(parsePlan(plan('`two()`'))), /Cycle detected/);
});
