#!/usr/bin/env node
// SessionStart hook of the cys plugin: hands the assistant a short briefing — the entry rule,
// the five stages and the state of the project the session was opened in. It reads a few
// small files under the cwd, checks which team agents are installed there and in the user's
// home, and never writes, never runs git and never touches the network.
// Whatever fails, it prints something harmless and exits 0: a hook must not break a session.
//
// Design: docs/superpowers/specs/2026-12-27-cys-session-hook-design.md (agent-toolkit repo).

import { closeSync, existsSync, fstatSync, lstatSync, openSync, readFileSync, readdirSync, readSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listInstalledAgents } from '../src/installed-agents.js';

export const STAGES = [
  { stage: '1. Design', skill: 'cys:design', out: 'idea, user story or GitHub issue → approved spec (docs/cys/specs/)' },
  { stage: '2. Plan', skill: 'cys:plan', out: 'spec → parser-ready plan (docs/cys/plans/)' },
  { stage: '3. Run', skill: 'cys:run', out: 'plan → implemented and reviewed branch, in parallel or, for small plans, in this session with cys:light (/cys:run-plan, or /cys:flow from the start)' },
  { stage: '4. Check', skill: 'cys:check', out: 'change → verdicts (spec PASS/FAIL, quality APPROVED/NEEDS_FIXES)' },
  { stage: '5. Ship', skill: 'git-flow', out: 'working tree → commit, version, CHANGELOG, PR (agent-toolkit skill, not part of cys)' },
];

const AGENT_REGISTRY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'agents.json');
const MAX_READ = 64 * 1024;
const CONTEXT_FILES = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md'];
// Everything that comes from the project ends up in the assistant's context, so only plain
// names and paths get through: no control characters, backticks, quotes or line breaks.
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.md$/;
// Specs and plans are dated files; anything else in those folders (a README, an index) is
// not a spec or a plan and must not be reported as one.
const DATED_NAME = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]{0,110}\.md$/;
// A plan older than this is history, not something to run: the line would nag every session.
const RECENT_PLAN_DAYS = 30;

// Regular files only (no symlinks, pipes or devices), read through a bounded buffer so a file
// that grows between stat and read cannot pull more than MAX_READ bytes into the briefing.
function readSmall(file) {
  let fd = null;
  try {
    if (!lstatSync(file).isFile()) return null;
    fd = openSync(file, 'r');
    if (!fstatSync(fd).isFile()) return null;
    const buffer = Buffer.alloc(MAX_READ + 1);
    const n = readSync(fd, buffer, 0, MAX_READ + 1, 0);
    if (n > MAX_READ) return null;
    return buffer.toString('utf8', 0, n);
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function listMd(dir) {
  try {
    return readdirSync(dir)
      .filter((f) => DATED_NAME.test(f))
      .sort();
  } catch {
    return [];
  }
}

// "2026-12-01-login-design.md" → "login"; "2026-12-02-login.md" → "login". The date prefix is
// dropped so a spec and its plan pair up even when written on different days.
function topic(file) {
  return file
    .replace(/\.md$/, '')
    .replace(/^\d{4}-\d{2}-\d{2}-/, '')
    .replace(/-design$/, '');
}

function unfinishedRun(cwd) {
  const raw = readSmall(path.join(cwd, '.cys', 'state.json'));
  if (raw === null) return null;
  let state;
  try {
    state = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!state || typeof state.tasks !== 'object' || state.tasks === null) return null;
  const entries = Object.values(state.tasks);
  const countOf = (status) => entries.filter((t) => t && t.status === status).length;
  const done = countOf('done');
  const failed = countOf('failed');
  const pending = entries.length - done - failed;
  // Only the plan's file name, and only a plain one: planPath is free text from the project.
  const base = typeof state.planPath === 'string' ? path.basename(state.planPath) : '';
  const plan = SAFE_NAME.test(base) ? base : '(unknown plan)';
  return `- Unfinished cys run: plan \`${plan}\`, ${done} tasks done, ${failed} failed, ${pending} pending. It may still be running. /cys:run-plan checks that, then resumes or discards it; ask the user which.`;
}

function openItems(cwd) {
  const raw = readSmall(path.join(cwd, '.cys', 'pending.md'));
  if (raw === null) return null;
  const counts = { bugs: 0, gaps: 0, tasks: 0 };
  let section = null;
  for (const line of raw.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      const name = heading[1].toLowerCase();
      section = name.startsWith('bug') ? 'bugs' : name.startsWith('gap') ? 'gaps' : 'tasks';
      continue;
    }
    if (section && /^\s*-\s+\[ \]\s+\S/.test(line)) counts[section] += 1;
  }
  const total = counts.bugs + counts.gaps + counts.tasks;
  if (total === 0) return null;
  return `- Open items in .cys/pending.md: ${counts.bugs} bugs, ${counts.gaps} gaps, ${counts.tasks} tasks. cys:guide lists them.`;
}

function daysSince(datedName, today) {
  const stamp = Date.parse(datedName.slice(0, 10) + 'T00:00:00Z');
  return Number.isNaN(stamp) ? Infinity : (today.getTime() - stamp) / 86_400_000;
}

function specsAndPlans(cwd, today) {
  const specs = listMd(path.join(cwd, 'docs', 'cys', 'specs'));
  const plans = listMd(path.join(cwd, 'docs', 'cys', 'plans'));
  const lines = [];
  const latestSpec = specs[specs.length - 1];
  if (latestSpec && !plans.some((p) => topic(p) === topic(latestSpec))) {
    lines.push(`- Spec without plan: \`docs/cys/specs/${latestSpec}\` → stage 2 (cys:plan).`);
  }
  const latestPlan = plans[plans.length - 1];
  if (latestPlan && daysSince(latestPlan, today) <= RECENT_PLAN_DAYS) {
    lines.push(`- Latest plan: \`docs/cys/plans/${latestPlan}\` → /cys:run-plan if it is approved and not yet run.`);
  }
  return lines;
}

function contextFile(cwd) {
  if (CONTEXT_FILES.some((f) => existsSync(path.join(cwd, f)))) return null;
  return '- No project context file (CLAUDE.md, AGENTS.md or GEMINI.md). If the `project-context` skill is installed, offer it before any cys stage.';
}

function installedAgents(cwd, home) {
  let names;
  try {
    names = Object.keys(JSON.parse(readFileSync(AGENT_REGISTRY, 'utf8')));
  } catch {
    // An incomplete plugin install loses this line, not the briefing.
    return null;
  }
  const installed = listInstalledAgents([home, cwd]);
  const missing = names.filter((name) => !installed.includes(name)).sort();
  const detail = missing.length > 0 ? ` (missing: ${missing.join(', ')})` : '';
  return `- agents: ${names.length - missing.length}/${names.length} installed${detail}`;
}

export function briefing(cwd, { today = new Date(), home = homedir() } = {}) {
  const state = [];
  try {
    for (const line of [unfinishedRun(cwd), openItems(cwd), ...specsAndPlans(cwd, today), contextFile(cwd)]) {
      if (line) state.push(line);
    }
  } catch {
    // The state section is best effort; the rule and the stages still go out.
  }
  if (state.length === 0) state.push('- No cys state in this repo.');
  // Added after that check: installed agents are not cys state.
  const agents = installedAgents(cwd, home);
  if (agents) state.push(agents);

  return [
    'You have the cys plugin: a design → plan → run → check → ship flow, with a light mode for small plans and a parallel one for large plans.',
    '',
    'If the request is to build, change or plan something in this repo, invoke `cys:guide` before answering,',
    'including before clarifying questions: it picks the stage from what already exists. A one-line fix,',
    'a question or an exploration does not need cys; say so and go on.',
    '',
    'Stages:',
    ...STAGES.map((s) => `- ${s.stage} · \`${s.skill}\` · ${s.out}`),
    '',
    'State of this repo:',
    ...state,
    '',
    'Full index and rules: `cys:guide`.',
  ].join('\n');
}

export function renderJson(text) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });
}

export function main(cwd = process.cwd()) {
  let out = '{}';
  try {
    out = renderJson(briefing(cwd));
  } catch {
    // Never break the session start.
  }
  process.stdout.write(out + '\n');
}

// Run main() only when executed as a script, not when imported by the tests. Both sides are
// resolved through realpath: the hook may be invoked through a symlinked path (or /tmp on
// macOS) and a plain string comparison would silently print nothing.
function invokedDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main();
  process.exit(0);
}
