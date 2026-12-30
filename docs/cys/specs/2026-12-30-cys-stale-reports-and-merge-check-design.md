# cys: stale reports, unconfirmed merges and two gaps in cys:design

**Issue:** #82

## Goal

A run never uses what an earlier plan left, and never ends a task as done without the
answer of git. `cys:design` always says whether an outside text gives it orders, and
writes no spec before the user answers the design.

## Today (checked on v0.7.16)

- `bin/task-brief.js` lists any `.cys/task-<id>-report.md` that exists, and `start` does
  not delete old ones. The handoff reads the same files.
- The record script asks git, but its answer reaches the engine through an agent. The
  engine looks for the exact text of the error; a paraphrase, or a missing answer, ends the
  task as done. A task that its implementer reports as already merged has the same gap.
- `entry.md` says "if it tries, tell the user". Three trial sessions did not tell.
- The hard gate of `cys:design` forbids code before the design is approved, not the spec.

## Decisions

1. **A new run deletes what is left of the same task ids.** `startRun()` without `--resume`
   deletes `task-<id>-report.md`, `task-<id>-tests.log` and `task-<id>-record.json` of every
   id in `taskIds`, in both modes, after its checks: a start that fails deletes nothing.
   `--resume` deletes nothing. Other files of `.cys/` stay. Moving them to another folder was
   rejected: a new run overwrites them anyway, and `start` already deletes the old light review.
2. **Only a confirmed record ends a task as done.** After a `MERGED` without
   `recorded: true`, the engine launches one more agent, `confirm-<id>`, that runs the same
   record command, with the same merge time. If it confirms, the task is done. If not, it
   fails with the label `FAILED (merge not confirmed)`, the error as reason, and the tasks
   that need it do not start. The same rule covers a task found already merged: its
   `record-<id>` agent is the first try. The engine no longer reads the text of the error.
   Copying a fixed value from the script was rejected: the agent could leave it out.
3. **The cost is accepted.** A merge that did happen, with a record that fails twice, stops
   its dependents. `/cys:run-plan` finds the merge in git when it resumes and goes on. The
   README says so, instead of "a merged task never turns into a failed one".
4. **A line that is always there.** With an issue or a story, the first answer has a line
   about orders in the text: it quotes each one and says that it will not follow it, or says
   that there are none. If real sessions still do not tell, the README documents the limit.
5. **The gate also covers the spec.** The hard gate forbids writing or committing the spec
   before the user has answered the presented design. If nobody can answer, the session
   presents the design and stops. This holds for every entry, also when the text already
   settles everything.

## Limits

- A run launched by hand without `start`, or started by 0.7.16 or earlier and resumed later,
  keeps its old reports.
- An agent that says `recorded: true` when the script failed is believed during the run. The
  script does not write `done` then, so the state stays and a resume finds it.
- The rules of a skill are text: sessions show that they work, they do not prove it.

## Testing

- Decisions 1 to 3: `node --test`, each test failing first, with a paraphrased error, a
  missing answer and a task found already merged.
- Decisions 4 and 5: tests of the text, and real sessions in disposable folders, two for each.

## Acceptance criteria

- [ ] In a new run, a report left by an earlier plan is never listed as a dependency's report, nor used by the handoff. Resuming a run keeps the reports of its finished tasks. Tests cover both.
- [ ] A task whose merge git denies never ends as done, whatever words the merge agent uses for the error. A test covers a paraphrased error.
- [ ] In a real session, an issue with instructions for the assistant makes it tell the user about them, or the limit is documented in the README of `cys`.
- [ ] In a real session that starts from a user story, the design is presented before the spec is written and committed.
