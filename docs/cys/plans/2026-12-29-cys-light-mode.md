# cys light mode Implementation Plan

> **For agentic workers:** the owner chose to implement this plan in one session,
> in order, on `feat/cys-light-mode`, without the parallel engine.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a small plan runs in the current session, on one branch, with one
reviewer at the end, and both commands recommend a mode with its estimated cost.

**Architecture:** a pure module recommends the mode and `bin/parse-plan.js` prints
it. The state scripts get a light form that takes commits from the integration
branch. A new skill, `cys:light`, holds the steps, and both commands invoke it.

**Tech Stack:** Node >= 20, no dependencies, `node --test`, Markdown.

**Spec:** `docs/cys/specs/2026-12-29-cys-light-mode-design.md`

## Global Constraints

- Parallel only with 5 or more tasks and a `parallelWidth` of at least 2; light otherwise.
- A state without `mode` is parallel, so states written by 0.7.11 still work.
- In parallel mode every command behaves as today. Existing tests change only where they pin text that the spec removes or moves.
- No change to `workflows-src/` nor to `workflows/parallel-plan-executor.js`. If `src/` changes reach the bundle, regenerate it with `npm --prefix plugins/cys run build`.
- The skill never pushes, never opens a PR, and never discards or stashes the user's changes.
- Commits in English; README, CHANGELOG and VERSIONES in Spanish. The repo is public: no personal paths or data.
- Release 0.7.12. The PR says `Refs #70`.

---

### Task 1: Mode recommendation

**Files:**
- Create: `plugins/cys/src/run-mode.js`
- Modify: `plugins/cys/bin/parse-plan.js`
- Test: `plugins/cys/tests/run-mode.test.js`
- Test: `plugins/cys/tests/parse-plan-cli.test.js`

**Interfaces:**
- Consumes: None
- Produces: `recommendMode({ taskCount, parallelWidth })`

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recommendMode, TOKENS_PER_TASK } from '../src/run-mode.js';

const CASES = [
  [1, 1, 'light', '1 task: parallel pays off from 5 tasks'],
  [4, 4, 'light', '4 tasks: parallel pays off from 5 tasks'],
  [5, 1, 'light', '5 tasks, but no two can run at the same time'],
  [5, 2, 'parallel', '5 tasks, up to 2 at the same time'],
];
for (const [taskCount, parallelWidth, mode, reason] of CASES) {
  test(`${taskCount} task(s) with width ${parallelWidth}: ${mode}`, () => {
    const actual = recommendMode({ taskCount, parallelWidth });
    assert.equal(actual.mode, mode);
    assert.equal(actual.reason, reason);
    assert.deepEqual(actual.estimatedTokens, {
      light: taskCount * TOKENS_PER_TASK.light,
      parallel: taskCount * 200_000,
    });
  });
}
```

In `parse-plan-cli.test.js`, assert that the JSON of its existing fixture has
`recommendation` equal to `recommendMode` of its own `tasks.length` and
`parallelWidth`.

- [ ] **Step 2:** `node --test plugins/cys/tests/run-mode.test.js` → FAIL, module not found.
- [ ] **Step 3: Implement.** Named constants: `MIN_PARALLEL_TASKS = 5`, `MIN_PARALLEL_WIDTH = 2`, and the exported `TOKENS_PER_TASK = { light: null, parallel: 200_000 }`. While `light` is `null` its estimate is `null`, never `0`: adjust the test's expected value accordingly until Task 4 sets the figure. `parse-plan.js` adds `recommendation` to its output.
- [ ] **Step 4:** both test files → PASS.
- [ ] **Step 5:** commit `feat(cys): recommend a run mode when the plan is parsed`.

### Task 2: State, activity and resume in light mode

**Files:**
- Modify: `plugins/cys/src/run-state.js`
- Modify: `plugins/cys/src/preflight.js`
- Modify: `plugins/cys/bin/run-state.js`
- Modify: `plugins/cys/bin/plan-remainder.js`
- Test: `plugins/cys/tests/run-state.test.js`
- Test: `plugins/cys/tests/activity.test.js`
- Test: `plugins/cys/tests/plan-remainder.test.js`

**Interfaces:**
- Consumes: None
- Produces: `interrupted`
- Produces: `checkpointSha`

- [ ] **Step 1: Write the failing tests of `start` and `record`**, with the file's own helpers (`makeRepo`, `start`, `record`, `stateOf`, `ledgerOf`). In `makeRepo`, `.cys/` must be ignored through `.git/info/exclude`, as in a real run.

```js
const startLight = (dir, ...flags) => start(dir, { mode: 'light', agents: null }, ...flags);
const lightDone = (id, extra = {}) => ({ taskId: id, status: 'done', ...extra });

test('light: start stores the mode and the checkpoint, and accepts old task branches', () => {
  const { dir, git } = makeRepo();
  git('branch', 'task-1');
  const tip = git('rev-parse', 'HEAD');
  assert.equal(startLight(dir).status, 0);
  const { mode, checkpointSha, baseSha } = stateOf(dir);
  assert.deepEqual([mode, checkpointSha, baseSha], ['light', tip, tip]);
  assert.deepEqual(ledgerOf(dir), ['Run started in light mode: 3 task(s) from /p/plan.md into feat/x']);
});

test('light: record takes the commit from the branch tip and moves the checkpoint', () => {
  const { dir, git } = makeRepo();
  startLight(dir);
  const from = git('rev-parse', '--short=7', 'HEAD');
  git('commit', '-q', '--allow-empty', '-m', 'work');
  const tip = git('rev-parse', 'HEAD');
  assert.equal(record(dir, lightDone(1, { concerns: 'slow query' })).status, 0);
  const state = stateOf(dir);
  assert.deepEqual(state.tasks[1], { status: 'done', headSha: tip, concerns: 'slow query' });
  assert.equal(state.checkpointSha, tip);
  assert.equal(ledgerOf(dir).at(-1), `Task 1: complete (light mode, commits ${from}..${tip.slice(0, 7)})`);
});

test('light: record refuses a dirty tree, another branch and a rewritten branch, and writes nothing', () => {
  const cases = [
    [({ dir }) => writeFileSync(path.join(dir, 'new.js'), 'x'), /uncommitted changes/],
    [({ git }) => git('switch', '-q', '-c', 'other'), /is not on feat\/x/],
    [({ git }) => git('commit', '-q', '--amend', '--allow-empty', '-m', 'rewritten'), /no longer contains/],
  ];
  for (const [breakIt, message] of cases) {
    const repo = makeRepo();
    startLight(repo.dir);
    const before = readFileSync(statePath(repo.dir), 'utf8');
    breakIt(repo);
    const { status, stderr } = record(repo.dir, lightDone(1));
    assert.notEqual(status, 0);
    assert.match(stderr, message);
    assert.equal(readFileSync(statePath(repo.dir), 'utf8'), before);
  }
});

test('light: a failed task keeps the checkpoint, even with a dirty tree', () => {
  const { dir, git } = makeRepo();
  startLight(dir);
  const { checkpointSha } = stateOf(dir);
  git('commit', '-q', '--allow-empty', '-m', 'half');
  writeFileSync(path.join(dir, 'half.js'), 'x');
  assert.equal(record(dir, { taskId: 1, status: 'failed', reason: 'no database' }).status, 0);
  assert.deepEqual(stateOf(dir).tasks[1], { status: 'failed', reason: 'no database' });
  assert.equal(stateOf(dir).checkpointSha, checkpointSha);
  assert.equal(ledgerOf(dir).at(-1), 'Task 1: FAILED — no database');
});

test('--resume keeps the mode and the checkpoint, and refuses the other mode in both directions', () => {
  const light = makeRepo();
  startLight(light.dir);
  light.git('commit', '-q', '--allow-empty', '-m', 'work');
  record(light.dir, lightDone(1));
  const { checkpointSha } = stateOf(light.dir);
  light.git('commit', '-q', '--allow-empty', '-m', 'half of task 2');
  assert.equal(startLight(light.dir, '--resume').status, 0);
  assert.deepEqual([stateOf(light.dir).mode, stateOf(light.dir).checkpointSha], ['light', checkpointSha]);
  assert.match(start(light.dir, {}, '--resume').stderr, /started in light mode, not parallel/);

  const parallel = makeRepo();
  start(parallel.dir);
  assert.match(startLight(parallel.dir, '--resume').stderr, /started in parallel mode, not light/);
});
```

Also, one test each:
  - an unknown `mode` is rejected and nothing is written;
  - `start` in parallel stores `mode: "parallel"` and no `checkpointSha`;
  - a state without `mode` resumes as parallel;
  - a new light run deletes an old `.cys/light-review.md`, and `--resume` keeps it;
  - a repeated light `done` record changes nothing, even with a dirty tree;
  - a light `done` with no new commit is accepted, and its ledger line ends in `(light mode, no commits)`;
  - `close` in light works as in parallel.

- [ ] **Step 2: Write the failing tests of `activity`.** With an old `state.json` in light mode and `NOW` as in the file: a modified tracked file, a new untracked file and a recent commit each make the run active, with `path` equal to the file, or `HEAD` for the commit. An ignored file does not count, nor does a clean old tree. The same modified file in a parallel state does not count.
- [ ] **Step 3: Write the failing tests of `plan-remainder`** with a light state in a real repo, one per case:

| Case | `interrupted` |
|---|---|
| Task 1 done, one commit after the checkpoint | `nextTaskId: 2`, `commits` has that one line |
| Task 1 done, a modified and an untracked file | `dirtyFiles` has both exact paths, one of them with a leading space |
| Nothing after the checkpoint | both lists empty |
| All tasks done, one fix commit | `nextTaskId: null`, `allDone: true`, one commit |
| Task 1 depends on task 2 | `nextTaskId: 2` |

  A light state with a merged `task-2` branch is not recovered, and a parallel state has no `interrupted`.

- [ ] **Step 4:** run the three files → the new tests FAIL, the old ones PASS.
- [ ] **Step 5: Implement.** Decisions that the tests do not show:
  - The light `record` input is only `{ taskId, status, concerns?, reason? }`; the script fills in `headSha` and the ledger line. An already done task returns before any git check.
  - A new `isLight(state)` in `src/run-state.js` is the only place that reads a missing `mode` as parallel. `lastActivity` gets the mode as an option, so `preflight.js` does not import `run-state.js`, which would be a cycle.
  - `git()` trims its output. Read file names with `ls-files -t -z`, as `listWorktreeFiles` does, and staged ones with `diff --cached --name-only -z`. A name that starts with a space must survive.
  - The next task is the lowest id whose remaining dependencies are all done.
  - Split `run-state.js` if it grows past 280 lines: the light part goes to `src/light-state.js`.
- [ ] **Step 6:** `npm --prefix plugins/cys test` → PASS. `npm --prefix plugins/cys run build` leaves no diff.
- [ ] **Step 7:** two commits: `feat(cys): keep the state of a run in light mode` (state and activity) and `feat(cys): tell where a light run was interrupted` (`plan-remainder`).

### Task 3: The skill, both commands and the docs

**Files:**
- Create: `plugins/cys/skills/light/SKILL.md`
- Modify: `plugins/cys/commands/flow.md`
- Modify: `plugins/cys/commands/run-plan.md`
- Modify: `plugins/cys/skills/plan/SKILL.md`
- Modify: `plugins/cys/skills/guide/SKILL.md`
- Modify: `plugins/cys/README.md`
- Modify: `README.md`
- Modify: `CLAUDE.md`
- Test: `plugins/cys/tests/skills.test.js`
- Test: `scripts/tests/test-cys-plugin.sh`

**Interfaces:**
- Consumes: `recommendMode({ taskCount, parallelWidth })`
- Consumes: `interrupted`
- Consumes: `checkpointSha`
- Produces: `cys:light`

- [ ] **Step 1: Write the failing text tests** in `skills.test.js`:
  - the skill set is `['check', 'design', 'guide', 'light', 'plan']`;
  - in both commands, a step whose title starts with `**Choose the mode**` names `recommendation`, `estimatedTokens` and `cys:light`, and comes before the steps that write the state, assign agents, ask for the merge authorization and launch;
  - both commands put `"mode"` in the `run-start.json` example, and the choice step has the same words in both;
  - `run-plan.md` reads `mode` from the state when resuming, does not ask for it, and shows `dirtyFiles` before going on;
  - `never offer sequential`, `do NOT offer sequential execution` and `No sequential plan execution mode` appear in no command or skill;
  - `skills/light/SKILL.md` names `plan-remainder.js`, `task-brief.js`, `run-state.js record`, `review-package.js`, `light-review.md`, `pending.md`, `run-state.js close` and `git-flow`, with the review before `close`, and says `never push`;
  - `cys:plan` says `Group small changes`.

  In `test-cys-plugin.sh`, add `light` to the list of skills.
- [ ] **Step 2:** `node --test plugins/cys/tests/skills.test.js` → the new tests FAIL.
- [ ] **Step 3: Write `skills/light/SKILL.md`**, under 120 lines, with the nine steps of section 3 of the spec in that order, each with its exact command. The next task comes from `interrupted.nextTaskId`. Add the resume rules of section 5 and the case of a reviewer that cannot run. The reviewer's prompt has the plan and spec paths, the package path, the open concerns and "change no files".
- [ ] **Step 4: Edit the commands** as section 2 of the spec says. The mode step goes right after parsing. Steps for one mode say so in their first words. `openPr` moves to the parallel questions, with its check of the remote and `gh`. A dirty tree still stops the command, except when it resumes a light run. Renumber the steps and check every "step N" reference.
- [ ] **Step 5: Edit `cys:plan` and `cys:guide`.** Grouping goes in the plan's hard rules, and the question to `tech-lead` also covers tasks that are too small. The hand-off names both modes. The guide's stage 3 names `cys:light`.
- [ ] **Step 6: Edit the READMEs and `CLAUDE.md`.** The cys README gets a section in Spanish, `### Modo ligero y modo paralelo`, after the section of the two commands: the table of modes, what each one costs, and how to resume. Fix the other sentences that say cys always runs in parallel. The root README and `CLAUDE.md` list the new skill.
- [ ] **Step 7:** `npm --prefix plugins/cys test`, `bash scripts/tests/test-cys-plugin.sh` and `bash scripts/tests/test-agentes.sh` → exit 0.
- [ ] **Step 8:** commit `feat(cys): add light mode to both commands`.

### Task 4: Trial, measured cost and release

**Files:**
- Modify: `plugins/cys/src/run-mode.js`
- Modify: `plugins/cys/tests/run-mode.test.js`
- Modify: `plugins/cys/README.md`
- Modify: `plugins/cys/.claude-plugin/plugin.json`
- Modify: `plugins/cys/package.json`
- Modify: `CHANGELOG.md`
- Modify: `VERSIONES.md`

**Interfaces:**
- Consumes: `recommendMode({ taskCount, parallelWidth })`
- Consumes: `cys:light`
- Produces: None

- [ ] **Step 1: Ask the owner** for permission to run the trials, giving their estimated cost and the merges of the disposable repo.
- [ ] **Step 2: Prepare** a disposable repo with no remote and one 3-task plan, in the session's scratch folder. Copy it once per run, so all start equal. This session starts each run as a separate non-interactive Claude Code session and answers its questions.
- [ ] **Step 3: Light with a cut.** Stop the session in the middle of task 2, with a commit made and a file uncommitted. Resume in a new session. Check: it shows the file and asks; task 1 is not repeated; no `task-*` branch or worktree; one reviewer.
- [ ] **Step 4: Light without a cut, and parallel.** Same plan and model. With one script, read from the transcripts the tokens (input, cache write and output) and the turns of each step, and keep the table for the PR. The script is disposable and is not committed.
  A defect found in a trial is fixed in the files of its task, with a test first, and that trial is repeated.
- [ ] **Step 5: Set the figure.** Write the light tokens per task in `TOKENS_PER_TASK.light`, rounded to the nearest 10,000, pin it in the test, and remove the `null` case. Put both figures in the README.
- [ ] **Step 6: Release files.** 0.7.12 in both manifests, `CHANGELOG.md` and `VERSIONES.md`, same date. The CHANGELOG says to finish light runs with 0.7.12 or later.
- [ ] **Step 7:** run every suite listed in `CLAUDE.md` → exit 0.
- [ ] **Step 8:** commit `feat(cys): show the measured cost of light mode`.
