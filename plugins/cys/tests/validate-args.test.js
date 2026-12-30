import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWorkflowArgs } from '../src/validate-args.js';

// Args mínimos válidos; cada test sobreescribe lo que quiere romper.
const BRANCH = { integrationBranch: 'develop', executorPath: 'D:/tools/parallel-plan-executor' };
const validArgs = () => ({ tasks: [{ id: 1 }, { id: 2 }], graph: { 1: [], 2: [1] }, ...BRANCH });

test('acepta args válidos con un DAG consistente', () => {
  const tasks = [{ id: 1, title: 'A' }, { id: 2, title: 'B' }];
  assert.doesNotThrow(() => validateWorkflowArgs({ tasks, graph: { 1: [], 2: [1] }, ...BRANCH }));
});

test('rechaza tasks vacío o ausente', () => {
  assert.throws(() => validateWorkflowArgs({ tasks: [], graph: {}, ...BRANCH }), /non-empty array/);
  assert.throws(() => validateWorkflowArgs({ tasks: undefined, graph: {}, ...BRANCH }), /non-empty array/);
});

test('acepta tasks vacío cuando finishOnly es true — toda la corrida ya se mergeó, solo falta el cierre (final review, hallazgo Important #2)', () => {
  assert.doesNotThrow(() =>
    validateWorkflowArgs({ tasks: [], graph: {}, ...BRANCH, finishOnly: true })
  );
});

test('rechaza finishOnly no-booleano', () => {
  assert.throws(
    () => validateWorkflowArgs({ tasks: [], graph: {}, ...BRANCH, finishOnly: 'yes' }),
    /finishOnly/
  );
});

test('acepta maxConcurrency ausente, Infinity, o un entero positivo', () => {
  const tasks = [{ id: 1, title: 'A' }];
  const graph = { 1: [] };
  assert.doesNotThrow(() => validateWorkflowArgs({ tasks, graph, ...BRANCH }));
  assert.doesNotThrow(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, maxConcurrency: Infinity }));
  assert.doesNotThrow(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, maxConcurrency: 3 }));
});

test('rechaza maxConcurrency inválido', () => {
  const tasks = [{ id: 1, title: 'A' }];
  const graph = { 1: [] };
  assert.throws(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, maxConcurrency: 0 }), /maxConcurrency/);
  assert.throws(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, maxConcurrency: -1 }), /maxConcurrency/);
  assert.throws(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, maxConcurrency: 2.5 }), /maxConcurrency/);
  assert.throws(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, maxConcurrency: 'a lot' }), /maxConcurrency/);
});

test('rechaza un graph ausente', () => {
  assert.throws(() => validateWorkflowArgs({ tasks: [{ id: 1, title: 'A' }], graph: null, ...BRANCH }), /must be an object/);
});

test('rechaza una integrationBranch ausente o vacía: los agentes de merge no deben adivinar', () => {
  const tasks = [{ id: 1, title: 'A' }];
  const graph = { 1: [] };
  assert.throws(() => validateWorkflowArgs({ tasks, graph }), /integrationBranch/);
  assert.throws(() => validateWorkflowArgs({ tasks, graph, integrationBranch: '' }), /integrationBranch/);
  assert.throws(() => validateWorkflowArgs({ tasks, graph, integrationBranch: '   ' }), /integrationBranch/);
  assert.throws(() => validateWorkflowArgs({ tasks, graph, integrationBranch: 42 }), /integrationBranch/);
});

test('rechaza un executorPath ausente o vacío: los prompts invocan bin/ por ruta exacta', () => {
  const base = {
    tasks: [{ id: 1 }],
    graph: { 1: [] },
    integrationBranch: 'feature/x',
  };
  assert.throws(() => validateWorkflowArgs({ ...base }), /executorPath/);
  assert.throws(() => validateWorkflowArgs({ ...base, executorPath: '' }), /executorPath/);
  assert.throws(() => validateWorkflowArgs({ ...base, executorPath: 42 }), /executorPath/);
  assert.doesNotThrow(() =>
    validateWorkflowArgs({ ...base, executorPath: 'D:/tools/parallel-plan-executor' })
  );
});

test('rechaza un grafo que referencia una tarea inexistente', () => {
  const tasks = [{ id: 1, title: 'A' }];
  assert.throws(() => validateWorkflowArgs({ tasks, graph: { 1: [], 2: [] }, ...BRANCH }),
    /task 2.*not present in tasks/i);
});

test('rechaza una dependencia hacia una tarea inexistente', () => {
  const tasks = [{ id: 1, title: 'A' }];
  assert.throws(() => validateWorkflowArgs({ tasks, graph: { 1: [99] }, ...BRANCH }),
    /dependency 99/i);
});

test('rechaza una tarea que falta en el grafo', () => {
  const tasks = [{ id: 1, title: 'A' }, { id: 2, title: 'B' }];
  assert.throws(() => validateWorkflowArgs({ tasks, graph: { 1: [] }, ...BRANCH }),
    /task 2 is missing from the graph/i);
});

test('rechaza ids de tarea duplicados en vez de perder una tarea en silencio', () => {
  const tasks = [{ id: 1, title: 'A' }, { id: 1, title: 'B' }];
  assert.throws(() => validateWorkflowArgs({ tasks, graph: { 1: [] }, ...BRANCH }),
    /duplicate task id 1/i);
});

test('acepta openPr booleano y pr objeto; rechaza formas inválidas', () => {
  const tasks = [{ id: 1, title: 'A' }];
  const graph = { 1: [] };
  assert.doesNotThrow(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, openPr: true, pr: { base: 'develop', closes: 42 } }));
  assert.throws(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, openPr: 'yes' }), /openPr/);
  assert.throws(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, pr: 'develop' }), /args\.pr/);
  assert.throws(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, pr: ['x'] }), /args\.pr/);
});

test('acepta mergeAuthorization string; rechaza formas no-string', () => {
  const tasks = [{ id: 1, title: 'A' }];
  const graph = { 1: [] };
  assert.doesNotThrow(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, mergeAuthorization: 'Autorizo mergear task-1' }));
  assert.throws(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, mergeAuthorization: true }), /mergeAuthorization/);
  assert.throws(() => validateWorkflowArgs({ tasks, graph, ...BRANCH, mergeAuthorization: 42 }), /mergeAuthorization/);
});

test('rechaza un grafo cíclico', () => {
  const tasks = [{ id: 1, title: 'A' }, { id: 2, title: 'B' }];
  assert.throws(() => validateWorkflowArgs({ tasks, graph: { 1: [2], 2: [1] }, ...BRANCH }),
    /Cycle detected/);
});

test('acepta agents ausente, y agents con byTask string-o-null por id del plan y reviewer string-o-null', () => {
  assert.doesNotThrow(() => validateWorkflowArgs(validArgs()));
  assert.doesNotThrow(() => validateWorkflowArgs({ ...validArgs(), agents: { byTask: { 1: 'java-dev', 2: null }, reviewer: 'qa' } }));
  assert.doesNotThrow(() => validateWorkflowArgs({ ...validArgs(), agents: { byTask: {}, reviewer: null } }));
  assert.doesNotThrow(() => validateWorkflowArgs({ ...validArgs(), agents: { byTask: {} } }));
});

test('rechaza agents.byTask con un id que no está en el plan, nombrándolo', () => {
  const withByTask = (byTask) => ({ ...validArgs(), agents: { byTask, reviewer: null } });
  assert.throws(() => validateWorkflowArgs(withByTask({ 9: 'java-dev' })), /agents\.byTask references task 9, which is not present in tasks/);
  // '01' no es la clave con la que se busca la tarea 1: aceptarla la correría genérica.
  assert.throws(() => validateWorkflowArgs(withByTask({ '01': 'java-dev' })), /agents\.byTask references task 01, which is not present in tasks/);
});

test('rechaza agents o agents.byTask que no sean objetos', () => {
  for (const agents of ['qa', null, ['qa']]) {
    assert.throws(() => validateWorkflowArgs({ ...validArgs(), agents }), /args\.agents must be an object/);
  }
  for (const byTask of [undefined, null, 'java-dev', []]) {
    assert.throws(() => validateWorkflowArgs({ ...validArgs(), agents: { byTask, reviewer: null } }), /args\.agents\.byTask must be an object/);
  }
});

test('rechaza valores de agents.byTask y agents.reviewer que no sean string ni null', () => {
  assert.throws(() => validateWorkflowArgs({ ...validArgs(), agents: { byTask: { 1: 7 }, reviewer: null } }), /agents\.byTask\[1\] must be a string or null/);
  assert.throws(() => validateWorkflowArgs({ ...validArgs(), agents: { byTask: {}, reviewer: 3 } }), /agents\.reviewer must be a string or null/);
});

test('rejects a graph that is an array, and a dependency list that is not one', () => {
  assert.throws(() => validateWorkflowArgs({ ...validArgs(), graph: [[], [1]] }), /args\.graph must be an object/);
  for (const deps of ['1', '', 1, null, { 0: 1 }]) {
    assert.throws(
      () => validateWorkflowArgs({ ...validArgs(), graph: { 1: [], 2: deps } }),
      { message: 'args.graph[2] must be an array of task ids' },
      JSON.stringify(deps)
    );
  }
});

test('pr.closes must be an issue number, because it goes into the agents\' prompts', () => {
  const check = (closes) => () => validateWorkflowArgs({ tasks: [{ id: 1, title: 'A' }], graph: { 1: [] }, ...BRANCH, pr: { closes } });
  for (const valid of [42, '42', undefined, null]) assert.doesNotThrow(check(valid), String(valid));
  for (const invalid of ['#42', '42; rm -rf /', '', 0, -1, 1.5, true, [42], {}]) {
    assert.throws(check(invalid), /args\.pr\.closes/, JSON.stringify(invalid));
  }
});
