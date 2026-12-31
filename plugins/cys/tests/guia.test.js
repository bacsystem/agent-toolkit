import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const guide = readFileSync(new URL('../GUIA.md', import.meta.url), 'utf8');
const section = (title) => {
  const start = guide.indexOf(`\n## ${title}`);
  assert.ok(start >= 0, title);
  const end = guide.indexOf('\n## ', start + 4);
  return guide.slice(start, end < 0 ? undefined : end);
};
const SECTIONS = [
  'Qué es cys', 'Empieza desde cero', 'Tres formas de empezar', 'Qué te va a preguntar',
  'Qué carpetas aparecen', 'Sigue con la segunda historia', 'Corrige algo', 'Si algo falla', 'Palabras nuevas',
];

test('the guide has its nine parts, in order', () => {
  const found = [...guide.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(found, SECTIONS);
});

test('the guide tells one example from start to end', () => {
  for (const title of SECTIONS.slice(1, 7)) assert.match(section(title), /bodega|venta/i, title);
});

test('the guide explains what a beginner asked in the reading trial', () => {
  const start = section('Empieza desde cero');
  for (const part of ['Terminal', '`cd`', '`mkdir`', '`/exit`', 'Node es']) assert.ok(start.includes(part), part);
  assert.match(section('Qué te va a preguntar'), /tokens/);
  assert.match(guide, /¿cómo lo abro y lo pruebo\?/);
  assert.match(guide, /sube este proyecto a GitHub/);
});

test('the guide says what the first use needs', () => {
  assert.match(section('Empieza desde cero'), /te ofrecerá prepararla\. Responde «sí»/);
  assert.match(section('Empieza desde cero'), /Contesta en español/);
  assert.match(section('Tres formas de empezar'), /`gh auth login`/);
  const questions = section('Qué te va a preguntar');
  assert.match(questions, /¿Añadimos otra historia/);
  assert.match(questions, /¿Está bien este archivo/);
  assert.match(questions, /Un «sí» no basta/);
  assert.match(section('Si algo falla'), /Git no sabe quién eres/);
  assert.match(section('Si algo falla'), /puede seguir vivo/);
});

// A resumed run skips finished tasks by their number, without looking at their text.
test('the guide says how to change a task that is already finished', () => {
  const text = section('Corrige algo').replace(/\s+/g, ' ');
  assert.match(text, /tarea ya terminada[^.]*no se repite/);
  assert.match(text, /añade una tarea nueva al final/);
  assert.match(text, /no cambies los números/);
});

test('the glossary has at most 8 words', () => {
  const rows = section('Palabras nuevas').split('\n').filter((l) => l.startsWith('| ')).length - 1;
  assert.ok(rows >= 1 && rows <= 8, String(rows));
});

test('the guide shows the three folders, the plain command and the command of the second story', () => {
  for (const part of ['docs/cys/ideas/', 'docs/cys/stories/', 'docs/cys/issues/']) {
    assert.ok(section('Qué carpetas aparecen').includes(part), part);
  }
  assert.match(section('Empieza desde cero'), /^\s*\/cys:flow\s*$/m);
  assert.match(section('Sigue con la segunda historia'), /\/cys:flow docs\/cys\/stories\/02-/);
  assert.match(section('Si algo falla'), /\/cys:run-plan/);
});
