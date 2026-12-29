import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parsePlan } from '../src/plan-parser.js';
import { buildGraph, buildGraphWithDiagnostics, assertAcyclic, computeParallelWidth } from '../src/graph-builder.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('infers dependencies from Produces/Consumes symbols', () => {
  const plan = readFileSync(path.join(here, 'fixtures/sample-plan.md'), 'utf8');
  const tasks = parsePlan(plan);
  const graph = buildGraph(tasks);

  assert.deepEqual(graph[1], []);
  assert.deepEqual(graph[2], []);
  assert.deepEqual(graph[3], [1, 2]);
});

test('infers a dependency from overlapping Files even without a matching symbol', () => {
  const tasks = [
    { id: 1, title: 'A', files: { create: ['src/shared.js'], modify: [], test: [] }, interfaces: { consumes: [], produces: [] } },
    { id: 2, title: 'B', files: { create: [], modify: ['src/shared.js'], test: [] }, interfaces: { consumes: [], produces: [] } },
  ];
  const graph = buildGraph(tasks);
  assert.deepEqual(graph[2], [1]);
});

test('serializa en cadena las tareas que tocan el mismo archivo', () => {
  const tasks = [
    { id: 1, title: 'A', files: { create: ['src/shared.js'], modify: [], test: [] }, interfaces: { consumes: [], produces: [] } },
    { id: 2, title: 'B', files: { create: [], modify: ['src/shared.js'], test: [] }, interfaces: { consumes: [], produces: [] } },
    { id: 3, title: 'C', files: { create: [], modify: ['src/shared.js'], test: [] }, interfaces: { consumes: [], produces: [] } },
  ];
  const graph = buildGraph(tasks);
  assert.deepEqual(graph[1], []);
  assert.deepEqual(graph[2], [1]);
  assert.deepEqual(graph[3], [2], 'la tarea 3 debe depender del ÚLTIMO que tocó el archivo, no del primero');
});

test('advierte cuando una tarea consume un símbolo que nadie produce', () => {
  const tasks = [{
    id: 1, title: 'A',
    files: { create: [], modify: [], test: [] },
    interfaces: { consumes: ['noExiste'], produces: [] },
  }];
  const { warnings } = buildGraphWithDiagnostics(tasks);
  assert.match(warnings.join('\n'), /task 1.*noExiste.*no task produces it/i);
});

test('no advierte cuando el símbolo consumido sí tiene productor', () => {
  const tasks = [
    { id: 1, title: 'A', files: { create: [], modify: [], test: [] }, interfaces: { consumes: [], produces: ['foo'] } },
    { id: 2, title: 'B', files: { create: [], modify: [], test: [] }, interfaces: { consumes: ['foo'], produces: [] } },
  ];
  const { warnings } = buildGraphWithDiagnostics(tasks);
  assert.equal(warnings.filter((w) => /produces it/i.test(w)).length, 0);
});

test('assertAcyclic maneja una cadena lineal larga sin fallar (guarda de regresión, no reproduce un desborde real hoy: ni 8M de tareas encadenadas revienta la pila recursiva en este entorno — igual se adopta la versión iterativa como defensa en profundidad para entornos con stack más chico)', () => {
  const LENGTH = 50000;
  const graph = {};
  graph[0] = [];
  for (let i = 1; i < LENGTH; i++) graph[i] = [i - 1];

  assert.doesNotThrow(() => assertAcyclic(graph));
});

test('throws on a cyclic dependency', () => {
  const tasks = [
    { id: 1, title: 'A', files: { create: [], modify: [], test: [] }, interfaces: { consumes: ['b'], produces: ['a'] } },
    { id: 2, title: 'B', files: { create: [], modify: [], test: [] }, interfaces: { consumes: ['a'], produces: ['b'] } },
  ];
  assert.throws(() => buildGraph(tasks), /Cycle detected/);
});

test('assertAcyclic detecta un ciclo en un grafo ya construido', () => {
  assert.throws(() => assertAcyclic({ 1: [2], 2: [1] }), /Cycle detected/);
});

test('assertAcyclic acepta un DAG válido', () => {
  assert.doesNotThrow(() => assertAcyclic({ 1: [], 2: [1], 3: [1, 2] }));
});

test('reporta un símbolo declarado por dos productores', () => {
  const tasks = [
    { id: 1, title: 'A', files: { create: [], modify: [], test: [] }, interfaces: { consumes: [], produces: ['createWidget'] } },
    { id: 2, title: 'B', files: { create: [], modify: [], test: [] }, interfaces: { consumes: [], produces: ['createWidget'] } },
  ];
  const { graph, warnings } = buildGraphWithDiagnostics(tasks);
  assert.match(warnings.join('\n'), /createWidget .* tasks 1, 2/);
  assert.deepEqual(graph[1], [], 'el primer productor sigue ganando: el grafo no cambia');
  assert.deepEqual(graph[2], []);
});

test('no emite warnings cuando cada símbolo tiene un solo productor', () => {
  const tasks = [
    { id: 1, title: 'A', files: { create: [], modify: [], test: [] }, interfaces: { consumes: [], produces: ['createWidget'] } },
    { id: 2, title: 'B', files: { create: [], modify: [], test: [] }, interfaces: { consumes: ['createWidget'], produces: [] } },
  ];
  const { warnings } = buildGraphWithDiagnostics(tasks);
  assert.deepEqual(warnings, []);
});

test('buildGraph rechaza ids duplicados en vez de colapsarlos en silencio', () => {
  const dup = [
    { id: 1, title: 'A', files: { create: [], modify: [], test: [] }, interfaces: { consumes: [], produces: [] } },
    { id: 1, title: 'B', files: { create: [], modify: [], test: [] }, interfaces: { consumes: [], produces: [] } },
  ];
  assert.throws(() => buildGraph(dup), /[Dd]uplicate task id 1/);
});

test('builds a real graph from a business-core plan excerpt', () => {
  const excerpt = readFileSync(path.join(here, 'fixtures/business-core-excerpt.md'), 'utf8');
  const tasks = parsePlan(excerpt);
  const graph = buildGraph(tasks);
  assert.equal(Object.keys(graph).length, tasks.length);
});

test('computeParallelWidth: tres tareas independientes da ancho 3', () => {
  assert.equal(computeParallelWidth({ 1: [], 2: [], 3: [] }), 3);
});

test('computeParallelWidth: una cadena lineal da ancho 1', () => {
  assert.equal(computeParallelWidth({ 1: [], 2: [1], 3: [2] }), 1);
});

test('computeParallelWidth: un diamante (2 base + 1 dependiente) da ancho 2', () => {
  assert.equal(computeParallelWidth({ 1: [], 2: [], 3: [1, 2] }), 2);
});

test('computeParallelWidth: grafo vacío da ancho 0', () => {
  assert.equal(computeParallelWidth({}), 0);
});

test('computeParallelWidth finds the widest set even when it crosses layers', () => {
  // The largest layer has 3 tasks; 7, 8, 2 (or 3) and one of 4-6 are independent.
  assert.equal(computeParallelWidth({ 1: [], 2: [1], 3: [2], 4: [], 5: [4], 6: [5], 7: [], 8: [1] }), 4);
  assert.equal(computeParallelWidth({ 1: [] }), 1);
});

test('computeParallelWidth handles a chain of 3000 tasks in both directions', () => {
  const ids = Array.from({ length: 3000 }, (_, i) => i + 1);
  assert.equal(computeParallelWidth(Object.fromEntries(ids.map((id) => [id, id > 1 ? [id - 1] : []]))), 1);
  assert.equal(computeParallelWidth(Object.fromEntries(ids.map((id) => [id, id < 3000 ? [id + 1] : []]))), 1);
});

test('computeParallelWidth equals brute force on random graphs', () => {
  let seed = 20261229;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let round = 0; round < 200; round++) {
    const size = 1 + Math.floor(random() * 8);
    const density = random();
    const graph = {};
    for (let id = 1; id <= size; id++) {
      graph[id] = Array.from({ length: id - 1 }, (_, i) => i + 1).filter(() => random() < density);
    }
    const reaches = (from, to) => graph[from].some((dep) => dep === to || reaches(dep, to));
    let widest = 0;
    for (let mask = 0; mask < 2 ** size; mask++) {
      const chosen = Object.keys(graph).map(Number).filter((id) => mask & (1 << (id - 1)));
      if (chosen.every((a) => chosen.every((b) => a === b || !reaches(a, b)))) widest = Math.max(widest, chosen.length);
    }
    assert.equal(computeParallelWidth(graph), widest, JSON.stringify(graph));
  }
});

test('assertAcyclic checks a chain of 12000 tasks with little memory', () => {
  const moduleUrl = new URL('../src/graph-builder.js', import.meta.url).href;
  const script = `
    import { assertAcyclic } from ${JSON.stringify(moduleUrl)};
    const graph = {};
    for (let id = 1; id <= 12000; id++) graph[id] = id < 12000 ? [id + 1] : [];
    assertAcyclic(graph);`;
  const { status, stderr } = spawnSync('node', ['--max-old-space-size=200', '--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(status, 0, stderr.slice(0, 500));
});

test('the cycle error still shows the whole path', () => {
  assert.throws(() => assertAcyclic({ 1: [2], 2: [3], 3: [2] }), {
    message: 'Cycle detected in plan dependency graph: 1 -> 2 -> 3 -> 2',
  });
});

test('computeParallelWidth counts chains whose tasks are spread over more than 32 ids', () => {
  const chains = 7;
  const size = 105;
  const graph = {};
  for (let id = 1; id <= size; id++) graph[id] = id + chains <= size ? [id + chains] : [];
  assert.equal(computeParallelWidth(graph), chains);
});

test('computeParallelWidth ignores a dependency that is not in the graph', () => {
  assert.equal(computeParallelWidth({ 1: [9], 2: [9], 3: [1, 9] }), 2);
});

test('computeParallelWidth counts indirect dependencies: two pairs joined by one task give 2', () => {
  assert.equal(computeParallelWidth({ 1: [], 2: [], 3: [1, 2], 4: [3], 5: [3] }), 2);
});

test('computeParallelWidth moves earlier matches along a whole augmenting path', () => {
  assert.equal(computeParallelWidth({ 1: [], 2: [], 3: [], 4: [2], 5: [], 6: [1, 3, 4], 7: [2, 4], 8: [4] }), 5);
});
