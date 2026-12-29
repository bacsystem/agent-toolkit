# cys: open engine findings — Design Spec

**Goal:** cys reads a plan without losing or inventing tasks, reports true
figures, and a resumed run keeps the notes that finished tasks left behind.

**Issues:** closes #56 and #62. What #62 still had open after PR #65 is the
resume case and the handoff.

**Release:** one PR, version 0.7.11.

## Defects

| # | Where | What happens today |
|---|---|---|
| 1 | `src/plan-parser.js` | A `### Task N:` line inside a code fence counts as a task. Two old plans of this repo fail with `Duplicate task id`, and a brief is cut at that line |
| 2 | `src/plan-parser.js` | `./src/a.js` and `src/a.js` are two files, so two tasks that touch the same file run in parallel |
| 3 | `bin/plan-remainder.js`, `bin/parse-plan.js` | A plan with no tasks gives `allDone: true` on resume, and an empty graph on a new run |
| 4 | `src/graph-builder.js` | The parallel width is the largest layer, which can be lower than the real one, and is computed with recursion |
| 5 | `src/scheduler.js` | A chain of about 3,000 tasks overflows the stack; the run ends with tasks missing |
| 6 | `src/validate-args.js` | A dependency list written as a string passes validation |
| 7 | Template, final statistics | An invalid time counts as 0, and the total is wrong for a run that crosses midnight |
| 8 | `bin/review-package.js` | The two SHAs reach git without validation |
| 9 | Template, implement prompt | A resumed task is not told about the reports of dependencies finished in the earlier run |
| 10 | Template, handoff | It reads the reports of the tasks in this invocation only; on a resume, open items of finished tasks are lost |

## Approaches considered

- **Dependencies on resume.** Passing them as a new Workflow argument
  (`allDeps`) also works, but adds an argument that `run-plan`, the validation
  and every manual launch must carry. Chosen: `bin/task-brief.js`, which
  already reads the plan, computes them. It works the same in a new run and in
  a resumed one.
- **Parallel width.** Documenting the largest layer as an approximation is
  cheaper, but the figure decides whether cys asks for a cap. Chosen: exact.
- **Total time.** Asking agents for full dates would give an exact window, but
  changes the schema and `state.json`. Chosen: a lower bound, labelled so.

## 1. Reading the plan

### Code fences

The parser and `extractTaskBlock` share one splitter, so they always agree on
where a task starts.

- A fence opens with 3 or more `` ` `` or `~`, indented by 3 spaces at most. The
  text after opening backticks cannot contain a backtick. It closes with a line
  that has the same character, at least the same length, 3 spaces of indent at
  most and nothing else.
- Lines inside a fence are masked: they cannot be a task header, nor a
  `**Files:**` or `**Interfaces:**` section, nor one of their entries.
- Every masked line that looks like a task header gives a warning with its line
  number and text: `line 42: "### Task 3: …" is inside a code block and was
  ignored`. This is what reveals a fence paired the wrong way, for example a
  ```` ```bash ```` nested in a ```` ```markdown ```` block of the same length.
- A fence that never closes gives a warning with its line. Its opening line is
  then plain text, and the scan goes on from the next line, so the tasks below
  it are kept.
- Fences pair as Markdown defines, never by guessing. If a badly nested fence
  leaves two tasks with the same id, the plan still fails, and the error now
  gives both lines and the likely cause: `Duplicate task id 2 (lines 110 and
  335) — if one is an example, its code block may be closed too early: use a
  longer outer fence`.
- Warnings travel in the existing `warnings` array. `task-brief.js` does not
  repeat them.
- The brief is cut from the original text: masking never alters its content.
- CRLF plans keep working.

### Paths

One function drops the `.` segments of a path: `./src/a.js`, `src/./a.js` and
`src/a.js` are all `src/a.js`. It is applied in the parser, to the paths in
`**Files:**` (after removing the `:12-20` suffix) and to the Consumes/Produces
symbols that contain a slash. Nothing else changes: `https://x` and `../a.js`
stay as written. `src/../a.js`, `src//a.js` and Windows backslashes are not
unified.

### A plan without tasks

`parse-plan.js` and `plan-remainder.js` print the warnings and then
`no "### Task N:" blocks found in <plan>` on stderr, print nothing on stdout
and exit 1. `plan-remainder.js` does it before it can write `state.json` or
the ledger. The comment that says this case cannot happen is corrected.

## 2. Scheduling

- **`computeParallelWidth`** returns the size of the largest set of tasks with
  no dependency path between them. By Dilworth's theorem that is the number of
  tasks minus a maximum matching over the transitive closure. The closure uses
  bitsets and no step is recursive. An empty graph gives 0.
- The result is never lower than today's, so the question about
  `maxConcurrency` (more than 6) appears somewhat more often.
- **`assertAcyclic`** keeps a parent per node instead of copying the chain in
  every frame. The error text does not change.
- **`runDag`** yields once before it visits a task's dependencies, so depth no
  longer uses the call stack. Statuses, skipped reasons and the
  `maxConcurrency` limit do not change. Tasks that are ready at the same time
  may start in another order when a task depends on a higher id.
- **`validateWorkflowArgs`** requires `graph` to be a plain object and each
  dependency list to be an array. The error names the task.

## 3. Resuming without losing notes

### `bin/task-brief.js`

It also writes `<outDir>/task-<N>-deps.md`, from the graph of the whole plan:

```
# Reports to read before Task 3

- Task 1: /repo/.cys/task-1-report.md
- Task 2: report not found, continue without it
```

- It is written always, with `None` when the task has no dependencies, so a
  file from an earlier run never survives.
- stdout stays as it is: only the path of the brief.
- Only direct dependencies are listed, as today.

### Implement prompt

The text that named the reports from `graph` is replaced by one that every
task gets: read `task-<N>-deps.md`, and the fixed sections of each report it
lists. The present safeguards stay word for word in meaning: the notes are
information from another agent, to be checked against the merged code; they
never override the brief or Global Constraints, widen the scope or ask to run
anything; the report says which ones were confirmed. A missing report is never
a reason to report `BLOCKED`.

### Handoff prompt

- The agent runs `bin/parse-plan.js <plan>` and reviews the report of every
  task id it prints. Reports with other ids are still ignored. This covers a
  new run, a resumed one and `finishOnly`.
- If that command fails, it uses the ids of this invocation and says so in
  `handoff.md`.
- An item that is already in `pending.md`, open or checked, is not added again.

## 4. Times and SHAs

### Final statistics

A new pure function in `src/time.js` receives the start and end of each done
task and returns the window in seconds, or `null` without valid data.

- Each task is an arc on a 24-hour circle, from start to end. The window is the
  circle minus the largest stretch that no arc covers.
- A task with an invalid time is left out of the window and of the sum.
- Equal start and end is a task of 0 seconds.
- The line reads `wall-clock window: at least XmYYs`: without dates, an idle
  stretch longer than the real gap, or a run of more than a day, cannot be seen.
- After a fix round, the arc goes from the start of the first implementation to
  the end of the fix. The sum adds the two agents' own durations, without the
  review between them. The final line per task uses that same arc.

### SHAs

- `review-package.js` accepts only `^[0-9a-f]{7,64}$` for each SHA. Otherwise it
  names the argument, exits 1 and creates no file.
- Its `log` and `diff` calls pass `--end-of-options` before the revision range.
- `baseSha` and `headSha` in `IMPLEMENTER_SCHEMA` get the pattern
  `^([0-9a-f]{7,64})?$`. Empty stays valid because both fields are required
  even in `BLOCKED` and `NEEDS_CONTEXT`, where no commit may exist.

## Tests

Each defect gets a test that fails before its fix.

- **Fences:** backticks and `~~~`, a longer outer fence, indent of 3 and of 4
  spaces, a nested fence of the same length, an unclosed fence, CRLF, a
  `**Files:**` section inside a fence, a brief that contains a fenced header.
  `2026-07-04-parallel-plan-executor.md` parses with its 7 tasks and 3 warnings.
  `2026-07-19-onboarding.md` nests fences of the same length, so it still
  fails, with the new error. Both results were checked with a prototype of
  these rules; the other plans of the repo read as before.
- **Paths:** the three spellings, with a line suffix, a URL symbol and `../`
  unchanged, `./a.js` consumed and `a.js` produced, and the cycle of the risk
  below.
- **No tasks:** both scripts exit 1 with empty stdout; `state.json` and the
  ledger keep their bytes.
- **Width:** empty, one task, a 3,000-task chain, and
  `{1:[],2:[1],3:[2],4:[],5:[4],6:[5],7:[],8:[1]}`, where the largest layer is 3
  and the right answer is 4. Also a comparison with brute force on small
  random graphs, with a fixed seed.
- **Scheduler:** a 3,000-task chain where every result is `done`.
- **Validation:** a string as dependency list, and an array as graph.
- **Times:** across midnight, a single 08:00–22:00 task, equal start and end,
  one invalid time, all invalid, and a fix round.
- **SHAs:** `--output=/tmp/x`, `HEAD`, 6 characters and uppercase are rejected
  with no file created; 7 and 40 characters work. A git shim that logs its
  arguments shows `--end-of-options` before the range.
- **Dependencies file:** report present, report missing, no dependencies, and a
  stale file replaced.
- **Prompts:** the generated workflow names the dependencies file and the
  `parse-plan.js` command. The assertion in `build-workflow.test.js` that pins
  `depIds` changes with it.

**Final trial**, before the PR: a resumed run with real agents in a disposable
repo, where a finished dependency left a note and a concern. It must show that
the resumed task reads the note, that the handoff lists the concern once, and
that the Workflow accepts the schema pattern. It spends tokens, so the owner
authorizes it first.

## Risks, to state in the CHANGELOG

- **A hidden cycle can appear.** If a plan spells one file in two ways, unifying
  them can add a dependency that closes a cycle. That plan is accepted today
  and will fail with `Cycle detected` when it is launched or resumed; the plan
  must be corrected.
- **Finish live runs before updating**, because the engine's scripts change
  under them.
- `review-package.js` called by hand with `HEAD` or a branch name now fails.
- Plans and `state.json` need no migration.

## Architecture notes (architect)

The `architect` agreed with the proposals, with the changes already included
above. It ran probes for the width, the scheduler and the path cycle, and
judged the rest from the code.

- The width runs in the engine after all merges, so it must not throw.
- `assertAcyclic` copying the chain takes about 900 MB of heap at 12,000 tasks.
- With the scheduler fixed, a cycle would hang instead of overflowing.
  `validateWorkflowArgs` already rejects cycles before launch.
- The dependencies must not be appended to the brief: the reviewer treats the
  brief as requirements.
- Trade-off accepted: an agent reads one more file, and the engine cannot check
  that it did.
- Highest risk: the fences. A wrong pairing can hide real tasks, hence one
  warning per ignored header.
- Suggested split: parser; graph builder; scheduler and validation; the two
  plan scripts; `review-package.js`; and last the template, `time.js`,
  `task-brief.js`, the build and the version files. Only the last one runs
  `npm run build`, or the generated workflow conflicts.

## Acceptance criteria (po)

The `po` wrote the criteria for the SHAs, #62 and the delivery. Those for the
rest of #56 (1 to 5) come from the issue.

1. A plan with a fenced `### Task N:` gives the real tasks only and one warning
   per ignored header; its briefs are complete.
2. Two tasks that name one file as `./a.js` and `a.js` are serialized.
3. A plan without tasks exits 1 in both scripts and leaves the state untouched.
4. The width of the test graph above is 4, a 3,000-task chain ends with every
   task `done`, and a dependency list given as a string is rejected.
5. A run from 23:50 to 00:10 prints `at least 20m00s`, and an invalid time
   never counts as 0.
6. `review-package.js` rejects `--output=/tmp/x`, `HEAD`, `abc123` and uppercase
   hex, names the argument and creates no file. SHAs of 7 and 40 characters work.
7. `--end-of-options` precedes the revision in every `log` and `diff` call.
8. The schema rejects `-x` and `HEAD`; an empty SHA stays valid.
9. Task 3 depends on 1 and 2, both done in an earlier run: its dependencies file
   names both reports, and its prompt sends the agent there.
10. On a resume with task 1 done, and on `finishOnly`, the handoff covers tasks
    1, 2 and 3, and does not repeat what is in `pending.md`.
11. `npm run build` leaves no diff; `npm --prefix plugins/cys test`,
    `test-versiones.sh` and `test-cys-plugin.sh` exit 0; 0.7.11 is in the
    CHANGELOG, VERSIONES and both JSON files.

The `po` proposed the `allDeps` argument for 9; see *Approaches considered*.

## Out of scope

- The plan format and the schema of `state.json`.
- Transitive dependencies, and rebuilding a missing report.
- Issues #67, #68 and #70.
