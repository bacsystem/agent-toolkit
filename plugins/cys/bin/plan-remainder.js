#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parsePlanWithDiagnostics } from '../src/plan-parser.js';
import { buildGraphWithDiagnostics, computeParallelWidth } from '../src/graph-builder.js';
import { interruptedWork, isLight } from '../src/light-run.js';
import { findMergedTasks } from '../src/recover-merged.js';
import { appendLedgerLines, localTime, writeStateFile } from '../src/run-state.js';

const [, , planPath, stateJsonPath] = process.argv;
if (!planPath || !stateJsonPath) {
  console.error('Usage: node bin/plan-remainder.js <path-to-plan.md> <path-to-state.json>');
  process.exit(1);
}

const planText = readFileSync(planPath, 'utf8');
const { tasks, warnings: parseWarnings } = parsePlanWithDiagnostics(planText);
const { graph, warnings: graphWarnings } = buildGraphWithDiagnostics(tasks);
const warnings = [...parseWarnings, ...graphWarnings];
// Warnings a stderr: stdout es el JSON que se pipea y debe quedar limpio.
for (const warning of warnings) {
  console.error(`WARNING: ${warning}`);
}
// Before the recovery below, which writes state.json and progress.md.
if (tasks.length === 0) {
  console.error(`no "### Task N:" blocks found in ${planPath}`);
  process.exit(1);
}

let state = JSON.parse(readFileSync(stateJsonPath, 'utf8'));
// Comparación por ruta resuelta, no por string literal: un comando que compara "a ojo"
// (LLM) puede juzgar dos formas de la misma ruta como equivalentes (relativa vs
// absoluta, "./" adelante, separadores de Windows) y volver a invocar con un token
// distinto al que quedó guardado en state.json. Final review, hallazgo Important #1.
// realpathSync (no solo resolve): en macOS /var es symlink de /private/var, así que
// process.cwd() en el hijo devuelve la forma canonicalizada mientras que el argumento
// de la CLI puede llegar sin canonicalizar — mismo archivo real, string distinto.
// resolve() no resuelve symlinks; realpathSync sí. Reportado por un usuario real
// instalando en Mac.
const resolvedPlanPath = realpathSync(resolve(planPath));
let statePlanMatches;
try {
  statePlanMatches = realpathSync(resolve(state.planPath)) === resolvedPlanPath;
} catch {
  statePlanMatches = false; // state.planPath ya no existe — no es "el mismo plan"
}
if (!statePlanMatches) {
  console.error(`state.json is for a different plan ("${state.planPath}"), not "${planPath}"`);
  process.exit(1);
}

function recordMergedTasks(savedState) {
  const merged = findMergedTasks(savedState);
  if (merged.length === 0) return savedState;
  const entries = merged.map(({ id, headSha }) => [id, { status: 'done', branch: `task-${id}`, headSha }]);
  const recovered = {
    ...savedState,
    updatedAt: localTime(),
    tasks: { ...savedState.tasks, ...Object.fromEntries(entries) },
  };
  // Ledger first: a cut between the two writes can repeat a line, but never lose one.
  appendLedgerLines(savedState.repoPath, merged.map(({ id }) => `Task ${id}: recovered on resume, merged but not recorded`));
  writeStateFile(stateJsonPath, recovered);
  return recovered;
}

try {
  // A light run has no task branches: one with that name belongs to another run.
  if (!isLight(state)) state = recordMergedTasks(state);
} catch (error) {
  console.error(`cannot recover merged tasks: ${error.message}`);
  process.exit(1);
}

// Solo "done" sale del remanente: una tarea failed/pending todavía necesita
// que el scheduler la vuelva a intentar (o decida de nuevo si corresponde saltearla).
const doneIds = new Set(
  Object.entries(state.tasks ?? {})
    .filter(([, entry]) => entry.status === 'done')
    .map(([id]) => Number(id))
);

const remainingTasks = tasks.filter((t) => !doneIds.has(t.id));
const remainingGraph = {};
for (const task of remainingTasks) {
  remainingGraph[task.id] = (graph[task.id] ?? []).filter((depId) => !doneIds.has(depId));
}

// An empty remainder means "everything is merged, only the closing is left": a plan
// without tasks already stopped above. The caller gets that as an explicit flag
// instead of having to infer it from an empty list.
const allDone = remainingTasks.length === 0;

const remainder = { tasks: remainingTasks, graph: remainingGraph, warnings, allDone, parallelWidth: computeParallelWidth(remainingGraph) };
if (isLight(state)) {
  try {
    remainder.interrupted = interruptedWork(dirname(dirname(resolve(stateJsonPath))), state, remainingGraph);
  } catch (error) {
    console.error(`cannot tell where the light run was interrupted: ${error.message}`);
    process.exit(1);
  }
}
console.log(JSON.stringify(remainder, null, 2));
