# cys: light mode — Design Spec

**Goal:** a small plan runs in the current session, on one branch, with one
reviewer at the end. The parallel engine stays for large plans.

**Issue:** first of two PRs for #70. It covers light mode, larger tasks and the
estimated cost. The PR says `Refs #70`: cheaper models and the dedicated merge
agent are the second PR, which closes it.

**Release:** version 0.7.12.

**Why:** the parallel engine spends about 200,000 tokens per task whatever the
task's size: 1.94 M for 9 tasks (31 agents) and 0.20 M for a single small one
(5 agents).

## Decisions made by the owner

- Light is the default. cys recommends parallel only with 5 or more tasks and a
  `parallelWidth` of at least 2. The user always chooses.
- The final reviewer looks at the fixes once more only if a finding was Critical
  or Important. For Minor ones the tests are enough.
- A failed task stops a light run.
- A run resumes in the mode it started in.
- No automatic retry routine in light mode.

## Approaches considered

- **Steps copied into both commands.** No new file, but the text is kept twice
  and read even when the user chooses parallel.
- **A script that drives each step.** Easier to test, but much more code, and
  the session still does the work.
- **Chosen: a skill, `cys:light`.** Both commands invoke it, and it is read only
  when that mode is chosen. Scripts keep the state; the skill holds the steps.

## 1. Choosing the mode

A pure module, `src/run-mode.js`, decides from the number of tasks and the
parallel width. `bin/parse-plan.js` adds the result to its JSON:

```json
"recommendation": {
  "mode": "light",
  "reason": "3 tasks: parallel pays off from 5 tasks",
  "estimatedTokens": { "light": 0, "parallel": 600000 }
}
```

| Tasks | `parallelWidth` | Mode |
|---|---|---|
| 1 | 1 | light |
| 4 | 4 | light |
| 5 | 1 | light |
| 5 | 2 | parallel |

- The limits and the tokens per task are named constants in that module.
- Parallel: 200,000 tokens per task. Light: the figure comes from the trial in
  section 7 and is set before the PR is opened. The `0` above only shows the shape.
- The commands show the mode, its reason and both figures, labelled as
  estimates, and ask. Nothing is implemented before the answer.
- `bin/plan-remainder.js` recommends nothing: a resumed run already has a mode.

## 2. The commands

`/cys:flow` and `/cys:run-plan` share this order: check the repo, parse the plan,
choose the mode, then follow that mode.

- **Both modes:** the integration branch, the `.gitignore` check, the leftover
  state and `run-start.json`, which gets a `mode` field.
- **Parallel only:** old task branches, the agent for each task, the merge
  authorization, `maxConcurrency`, `openPr` and the retry routine. The `openPr`
  question, with its check of the remote and `gh`, moves after the mode choice.
- **Light:** after `start`, the command invokes `cys:light` and ends there.
- The text that forbids sequential execution goes away from `commands/flow.md`,
  `skills/plan/SKILL.md` and `skills/guide/SKILL.md`.

## 3. The `cys:light` skill

1. **Next task.** Take the first unfinished task whose dependencies are done, by
   the graph and then by number. Before each task, read `state.json` again and
   write the brief with `bin/task-brief.js`: a compaction may have removed both
   from the conversation.
2. **Implement.** Test first, see it fail, implement, see it pass, commit on the
   integration branch. The base branch is not merged in during the run, because
   its changes would enter the review.
3. **Record.** `run-state.js record` with the task's id and status, and its open
   concerns if any. Then the next task.
4. **Failure.** If the task cannot be finished, record it as `failed` with the
   reason, tell the user what is left in the tree, and stop.
5. **Review.** Run the project's whole test suite. Then build the package with
   `bin/review-package.js` from `baseSha` to the tip and open one agent: `qa` if
   installed, otherwise a generic one, saying which. It answers with the
   whole-branch format of `cys:check` and changes no files.
6. **Save the findings** in `.cys/light-review.md`, with the reviewed commit,
   before fixing anything.
7. **Fix.** The session fixes them and runs the tests. If any was Critical or
   Important, the same agent checks only the fix commits, once. If that agent can
   no longer be reached, open a new one with the saved findings.
8. **Close.** Add what is still open to `.cys/pending.md`, both findings and task
   concerns, without repeating lines. Show it to the user and run
   `run-state.js close`.
9. **Ship.** Offer `git-flow`. The skill never pushes or opens a PR itself.

If the reviewer cannot run, tell the user, keep the state and do not say that the
branch was reviewed.

## 4. State

`state.json` gets two fields:

- `mode`: `"light"` or `"parallel"`. If it is missing, the run is parallel, so
  states written by 0.7.11 still work.
- `checkpointSha`, light only: the branch tip at `start`, then the tip after each
  finished task. It shows where the unfinished task began.

| Command | Change |
|---|---|
| `start` | Stores `mode`. In light it skips the task-branch check and deletes an old `light-review.md` on a new run. With `--resume` it keeps both fields and fails if the mode differs. A new light run over the commits of an old one takes its `baseSha`, so the final review covers them |
| `record` | In light the script takes the commit from the branch tip, so the session cannot pass a wrong one. A `done` task needs a clean tree and a tip that descends from `checkpointSha`. The script writes the ledger line |
| `close` | In light it refuses while something is not committed. The skill calls it only after the review |
| `activity` | In light it also looks at modified and untracked files of the main tree, and at the date of the last commit. Without this, a live run looks dead between two tasks |

In parallel mode every command behaves as today.

## 5. Resuming

`/cys:run-plan` reads `mode` from the state and does not ask for it. In light,
`bin/plan-remainder.js` skips the recovery of merged task branches and adds:

```json
"interrupted": { "nextTaskId": 2, "commits": ["abc1234 feat: …"], "dirtyFiles": ["src/a.js"] }
```

- **Commits after the checkpoint:** the task is never marked done on its own. The
  session compares them with the brief, runs the tests, and finishes or records.
- **Uncommitted changes:** the command shows the files and asks whether to go on
  with them or stop. It never discards or stashes them. A new run, and a parallel
  resume, still stop on a dirty tree.
- **All tasks done:** only the review is left, and commits after the checkpoint
  are its fixes. If `light-review.md` exists, continue from its findings;
  otherwise, review.
- **Changing the mode is refused.** Parallel to light would ignore the work in
  unmerged task branches. Light to parallel would leave commits that no task
  review sees.

## 6. Larger tasks

`cys:plan` groups small changes into one task, unless splitting them saves real
time by running in parallel. A task is the smallest change worth its own review,
not one per file. The question to `tech-lead` also asks for tasks that are too
small. The hand-off names both modes.

## 7. Testing

- **Unit:** the four rows of section 1, their reasons and estimates; `start`,
  `record`, `close` and `activity` in light mode; a state without `mode`; a
  resume in the other mode; a dirty tree; a rewritten branch; `interrupted` with
  commits, with uncommitted files, with neither, and with all tasks done.
- **Text:** both commands show the recommendation and invoke `cys:light`; the old
  "never sequential" text is gone; the skill holds the rules of section 3.
- **Existing tests:** the parallel mode passes them unchanged, except those that
  pin text this spec removes or moves.
- **Trial, in a disposable repo with no remote:** the same 3-task plan in both
  modes. The light one is cut in the middle of task 2 and resumed in a new
  session. Check one agent when there is nothing to fix, no task branches or
  worktrees, and no repeated task.
- **Measurement:** tokens (input, cache write and output) and turns, per step and
  mode, read from the transcripts with the same script. The cut run is not used
  for the cost: light is measured in a second run without a cut. The PR shows the
  table, and the light figure goes into `src/run-mode.js`.

## Architecture notes (architect)

- Refuse a mode change in both directions, let the script detect an interrupted
  task and the command text decide, and offer no retry routine in light. Adopted.
- Count agent launches instead of tokens, because the count is exact. Not
  adopted: the issue asks for cost, and there are measured tokens.
- Older plugin: 0.7.11 would resume a light run as parallel. The CHANGELOG says
  to finish light runs with 0.7.12 or later.
- A long light run fills the session's context. Hence the reread in step 1 and
  the limit of 5 tasks.

## Acceptance criteria (po)

1. The recommendation follows the table of section 1, with reason and estimates.
2. Both commands show it before anything runs, and either mode can be chosen.
3. Light creates no task branches, worktrees or merges, and asks for no merge
   authorization.
4. With nothing to fix, a light run opens exactly one agent during the run.
5. Critical or Important findings get one second look at the fix commits; Minor
   ones do not.
6. What is left open is in `.cys/pending.md` and shown before any PR question.
7. If the reviewer cannot run, the state is kept and the user is told.
8. A cut in a task resumes at that task; a cut in the review resumes there.
   Finished tasks are not repeated.
9. A failed task is recorded with its reason and stops the run. (The PO proposed
   to continue with independent tasks; the owner approved stopping.)
10. `cys:plan` says when to group small changes.
11. The parallel mode behaves as before.
12. The PR compares tokens and turns of both modes on the same plan.

## Out of scope

- Cheaper models and the dedicated merge agent (second PR of #70).
- Light mode on Cursor or Gemini CLI, which keep the fallback in `cys:guide`.
- Changing mode in the middle of a run.
