#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { closeRun, recordTask, startRun } from '../src/run-state.js';

const USAGE = `Usage: node bin/run-state.js start <input.json> [--resume]
       node bin/run-state.js record <repo-path> <record.json> [--merged-at HH:MM:SS]
       node bin/run-state.js close <repo-path>`;

const COMMANDS = {
  start: {
    argCount: 1,
    options: { resume: { type: 'boolean' } },
    run: ([inputPath], { resume }) => startRun(readJson(inputPath), { resume }),
  },
  record: {
    argCount: 2,
    options: { 'merged-at': { type: 'string' } },
    run: ([repoPath, recordPath], options) => recordTask(repoPath, readJson(recordPath), { mergedAt: options['merged-at'] }),
  },
  close: {
    argCount: 1,
    options: {},
    run: ([repoPath]) => closeRun(repoPath),
  },
};

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read ${filePath}: ${error.message}`);
  }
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
