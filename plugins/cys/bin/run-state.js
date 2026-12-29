#!/usr/bin/env node
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isLight } from '../src/light-run.js';
import { parsePlanWithDiagnostics } from '../src/plan-parser.js';
import { findTaskBranches, lastActivity, NO_ACTIVITY } from '../src/preflight.js';
import { closeRun, readState, recordTask, startRun, statePathOf } from '../src/run-state.js';

const USAGE = `Usage: node bin/run-state.js start <input.json> [--resume]
       node bin/run-state.js record <repo-path> <record.json> [--merged-at HH:MM:SS]
       node bin/run-state.js close <repo-path>
       node bin/run-state.js branches <plan-path> <repo-path>
       node bin/run-state.js activity <repo-path>`;

const COMMANDS = {
  start: {
    argCount: 1,
    options: { resume: { type: 'boolean' } },
    run: ([inputPath], { resume }) => startRun(readJson(inputPath), { resume }),
  },
  record: {
    argCount: 2,
    options: { 'merged-at': { type: 'string' } },
    run: ([repoPath, recordPath], options) => {
      const result = recordTask(repoPath, readJson(recordPath), { mergedAt: options['merged-at'] });
      // Some file-writing tools refuse to overwrite a file nobody read, and a retry writes this one again.
      rmSync(recordPath, { force: true });
      return result;
    },
  },
  close: {
    argCount: 1,
    options: {},
    run: ([repoPath]) => closeRun(repoPath),
  },
  branches: {
    argCount: 2,
    options: {},
    run: ([planPath, repoPath]) => ({ clashes: findTaskBranches(repoPath, readTaskIds(planPath)) }),
  },
  activity: {
    argCount: 1,
    options: {},
    run: ([repoPath]) => {
      if (!existsSync(statePathOf(repoPath))) return NO_ACTIVITY;
      const state = readState(repoPath);
      return lastActivity(repoPath, Object.keys(state.tasks), { lightBranch: isLight(state) ? state.integrationBranch : null });
    },
  },
};

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read ${filePath}: ${error.message}`);
  }
}

function readTaskIds(planPath) {
  const { tasks } = parsePlanWithDiagnostics(readFileSync(planPath, 'utf8'));
  if (tasks.length === 0) throw new Error(`no "### Task N:" blocks found in ${planPath}`);
  return tasks.map(({ id }) => id);
}

function parseCommand([name, ...args]) {
  if (!Object.hasOwn(COMMANDS, name ?? '')) throw new Error(USAGE);
  const command = COMMANDS[name];
  let parsed;
  try {
    parsed = parseArgs({ args, options: command.options, allowPositionals: true });
  } catch (error) {
    throw new Error(`${error.message}\n${USAGE}`);
  }
  if (parsed.positionals.length !== command.argCount) throw new Error(USAGE);
  return () => command.run(parsed.positionals, parsed.values);
}

try {
  console.log(JSON.stringify(parseCommand(process.argv.slice(2))()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
