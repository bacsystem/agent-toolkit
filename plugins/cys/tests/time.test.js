import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, formatSeconds, hhmmssToSeconds, spanSeconds, wallClockWindow } from '../src/time.js';

test('convierte HH:MM:SS a segundos', () => {
  assert.equal(hhmmssToSeconds('01:02:03'), 3723);
});

test('formatea una duración normal', () => {
  assert.equal(formatDuration('10:00:00', '10:03:05'), '3m05s');
});

test('cruza la medianoche sin dar duración negativa', () => {
  assert.equal(formatDuration('23:59:50', '00:00:10'), '0m20s');
});

test('devuelve "duration unknown" si falta algún extremo', () => {
  assert.equal(formatDuration(undefined, '10:00:00'), 'duration unknown');
  assert.equal(formatDuration('10:00:00', ''), 'duration unknown');
});

test('devuelve "duration unknown" ante timestamps malformados en vez de NaNmNaNs', () => {
  assert.equal(formatDuration('garbage', '10:00:00'), 'duration unknown');
  assert.equal(formatDuration('10:00:00', '10:00'), 'duration unknown');
  assert.equal(formatDuration('10:00:00', 'about noon'), 'duration unknown');
});

test('acepta componentes sin cero a la izquierda (salida real de agentes)', () => {
  assert.equal(formatDuration('10:5:30', '10:6:0'), '0m30s');
});

test('rechaza componentes fuera de rango en vez de calcular basura', () => {
  assert.equal(formatDuration('10:75:00', '11:00:00'), 'duration unknown');
  assert.equal(formatDuration('25:00:00', '26:00:00'), 'duration unknown');
  assert.equal(formatDuration('10:00:00', '10:00:99'), 'duration unknown');
});

const span = ([startedAt, finishedAt]) => ({ startedAt, finishedAt });

for (const [name, spans, expected] of [
  ['one task across midnight', [['23:50:00', '00:10:00']], 1200],
  ['two tasks, one on each side of midnight', [['00:05:00', '00:10:00'], ['23:50:00', '23:55:00']], 1200],
  ['one long task is not cut to its complement', [['08:00:00', '22:00:00']], 50400],
  ['equal start and end', [['10:00:00', '10:00:00']], 0],
  ['the pause between two tasks counts', [['10:00:00', '10:05:00'], ['10:20:00', '10:30:00']], 1800],
  ['overlapping and nested tasks count once', [['10:00:00', '11:00:00'], ['10:10:00', '10:20:00'], ['10:50:00', '11:10:00']], 4200],
  ['an invalid time leaves its task out', [['10:00:00', '10:05:00'], ['garbage', '23:00:00'], ['03:00:00', undefined]], 300],
  ['tasks that cover the whole day', [['08:00:00', '20:00:00'], ['19:00:00', '09:00:00']], 86400],
  ['a task across midnight covers the gaps of the next morning', [['20:00:00', '09:00:00'], ['01:00:00', '02:00:00'], ['12:00:00', '13:00:00'], ['22:00:00', '23:00:00']], 61200],
  ['no valid task', [['garbage', '10:00:00']], null],
  ['no tasks', [], null],
]) {
  test(`wallClockWindow: ${name}`, () => {
    assert.equal(wallClockWindow(spans.map(span)), expected);
  });
}

test('spanSeconds crosses midnight and gives null for an invalid time', () => {
  assert.equal(spanSeconds('23:59:50', '00:00:10'), 20);
  assert.equal(spanSeconds('10:00:00', '10:00:00'), 0);
  assert.equal(spanSeconds('garbage', '10:00:00'), null);
  assert.equal(spanSeconds('10:00:00', undefined), null);
});

test('formatSeconds gives minutes and two-digit seconds', () => {
  assert.equal(formatSeconds(65), '1m05s');
  assert.equal(formatSeconds(0), '0m00s');
});
