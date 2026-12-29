# cys: stale task branches and live runs — Design Spec

**Goal:** a new cys run never takes the `task-N` branches of an earlier plan
as its own, and the auto-retry routine does not resume a run that showed
activity in the last 2 hours.

**Issue:** #74.

**Why:** cys cannot tell what belongs to the current run.

- **Branches.** Every plan names its branches `task-1`, `task-2`… A merged
  `task-1` from an earlier plan can make the implementer report
  `alreadyMerged`, and the task is recorded as done without being implemented.
  An unmerged one is worse than the issue says: the engine tells the agent to
  reuse it and keep its commits, so another plan's code enters the task.
- **Routine.** `.cys/state.json` also exists while a run is alive, and the
  routine fires every 15 minutes, so it can launch a second run on the same
  repo.

Both come from reading the code; neither was seen in a real run.

## Decisions taken by the owner (settled)

1. **Stop before launching and show the branches**, in two groups: merged
   (deleted together with one confirmation) and with unmerged work (deleted or
   renamed one by one). Names stay `task-N`. Nothing is deleted unconfirmed.
2. **The routine resumes only after 2 hours without activity**, measured by a
   read-only script. No lock, no heartbeat, no extra agents.
3. **The engine changes too:** a task counts as already merged only if its
   merge is newer than the `baseSha` of this run.
4. **One PR**, version 0.7.10. The trial with real agents is announced to the
   owner before launch, because it spends tokens.

## Approaches considered

For the branches: a name unique per run (`task-1-a3f9`) needs no question, but
branches pile up and prompts, recovery, docs and the merge authorization text
all change. Deleting merged branches without asking is faster, but cys would
delete the user's branches on its own.

For the routine: a lock renewed by the agents is a more explicit signal, but
adds instructions to every agent and also expires while a run waits for a
permission. A routine that only notifies never starts a second run, but loses
the unattended resume.

## Component: `src/preflight.js` (new)

Two read-only functions, `findTaskBranches` and `lastActivity`. The current
time is a parameter, so tests need no waiting. `bin/run-state.js` exposes them.
Both print one line of JSON and exit 0, or print the error on stderr and exit 1.

### `run-state.js branches <plan-path> <repo-path>`

```json
{"clashes":[{"branch":"task-1","headSha":"<full sha>","group":"merged",
  "mergedInto":["refs/heads/develop"],
  "worktree":{"path":"/repo/.worktrees/task-1","dirty":false,"missing":false}}]}
```

`worktree` is `null` when the branch is not checked out anywhere.

**Clash:** a local branch named `task-<id>`, or nested under it
(`task-1/wip`), for an id of this plan. A nested one blocks the creation of
`task-1`. `task-9` does not clash with a plan of 3 tasks.

**Merged:** the tip is reachable from another local or remote-tracking branch
that is not itself a `task-<number>` branch (or nested under one), and its
worktree has no uncommitted changes. In other words, deleting it loses nothing.
Everything else is **unmerged**.

| Case | Group |
|---|---|
| No commits of its own | merged |
| Merged into another branch, not the integration one | merged; `mergedInto` says which |
| Reachable only from another `task-N` branch | unmerged |
| Worktree with uncommitted changes, untracked files included | unmerged |
| Clean worktree, or its folder is gone | by its commits |
| Squash-merged or rebase-merged, integration branch deleted | unmerged; git cannot tell |

### `run-state.js activity <repo-path>`

```json
{"active":true,"latestAt":"2026-12-28T20:15:00.000Z","ageSeconds":120,"path":".cys/state.json"}
```

`active` is true when the newest change is less than 2 hours old; at exactly 2
hours it is false. The 2 hours are a constant in `src/preflight.js`. Without
`state.json` the result is `active: false` and the other fields are `null`.

It uses the modification time of the files, not `updatedAt`, which has no date
and changes only when a task is recorded. The state format does not change.

| Counts | Does not count |
|---|---|
| Files directly in `.cys/` | `pending.md` and `run-start.json`: a person or the command writes them |
| Files that git tracks or would track in `.worktrees/task-<id>`, for the tasks of `state.json` | Files ignored by git, folders, and git's own files |

- A time in the future counts as active: when in doubt, nothing is launched.
- The worktrees are always read: the commands compare `latestAt` with an earlier
  one, so it must be the newest change of all.
- git runs only inside worktrees that the repo has registered.
- A file that disappears while it is being read is skipped.
- An unreadable `state.json` is an error.

## Changes in `start`

A new run (`startRun` without `--resume`) throws if any clash remains, before
its first write, and names the branches. So the protection does not depend on
the assistant following the command. `--resume` does not check: those branches
are its own.

## Changes in the engine

`FAST-EXIT CHECK` in `implement()` stops relying on the agent's reading of the
log:

- `alreadyMerged` only if `.cys/state.json` has a `baseSha` and the tip of
  `task-<id>` is the second parent of a first-parent merge in
  `baseSha..<integration-branch>`. It is the rule of `src/recover-merged.js`.
- Any other existing branch follows the reuse path that is already there. It
  first merges the integration branch, so an old merged branch moves up to its
  tip and the reviewer sees only the new work.
- The prompt no longer deletes empty branches: the reuse path covers them.

## Changes in the commands

**Branches.** After the integration branch exists and before the state is
written (`/cys:run-plan` after step 5, `/cys:flow` after step 7), a new run
calls `branches`. Without clashes there is no question. Otherwise:

1. Show both groups, with commits, worktree and, for unmerged ones, the note
   that it may have been a squash merge.
2. Merged: one confirmation for all. Unmerged: delete or rename, each one.
   A renamed branch becomes `old-<slug>-task-<id>`; an existing name is never
   overwritten.
3. Just before acting, call `branches` again and act only on the branches that
   are still at the commit the user saw.
4. Renaming moves the worktree, with its ignored files and uncommitted changes.
   Deleting removes it, also when its folder is gone: `git worktree prune` would
   act on worktrees that nobody confirmed. With uncommitted changes, the user is
   told that they would be lost and offered to rename instead; `--force` is used
   only after confirming that loss.
5. Call `branches` once more. If a clash remains, or the user declined, do not
   launch and do not write the state.

**Activity.** `/cys:run-plan` step 2 and `/cys:flow` step 3 call `activity`
when `state.json` exists, before anything can change it. If it is active, say
when and in which file, and ask before resuming or discarding. When the old
state will be discarded, they check again before touching a branch and before
deleting the file, because a routine can resume that run in the meantime.

**Start fresh.** Deleting the old `state.json` moves to just before `start`, so
that stopping at the branches question does not lose it. `/cys:flow` already
works this way.

**Only the final review left** (`allDone`). This path now also runs
`start --resume`, so the state looks recent during that review and the routine
does not launch it again. `agents` comes from `state.json`, and `taskIds` and
`parallelWidth` from `bin/parse-plan.js`.

**Routine text.** The same in both commands. It holds no script path, because
that path changes with each plugin version: the check is inside
`/cys:run-plan`.

| Situation | Routine |
|---|---|
| No `state.json` | does nothing |
| A task is `failed` | does nothing |
| `/cys:run-plan` reports activity in the last 2 hours | does nothing |
| The state cannot be read, or the script fails | does nothing |
| 2 hours or more without activity | resumes; never starts fresh |

## Known limits (documented in the README)

1. **A run that waits more than 2 hours for a merge permission looks cut.** The
   routine resumes without merge authorization, so its own runs can wait like
   that, and a new one could start about every 2 hours. Disable the routine
   when nobody will be there to answer.
2. After the computer sleeps, a live run can look cut.
3. Two launches at almost the same time can still overlap: there is no lock.
4. A cut run waits between 2 hours and about 2 hours 15 minutes.
5. A run launched by hand without `start` has no `baseSha`: an old unmerged
   branch can still bring its commits in, and a merged task that is sent again
   is done again.

## Tests

With real git in a temporary repo unless noted:

- **Branches:** one case per row of the table of groups, plus `task-1/wip`,
  `task-9`, no clash, and an integration branch just created.
- **`start`:** refuses with an old `task-1`, writes nothing, and starts once it
  is gone; `--resume` accepts its own branches.
- **Activity:** 1 h 59 min, exactly 2 h, future time, ignored files, excluded
  files, a nested file in a worktree, no state, unreadable state. File times
  are set by the test.
- **Engine:** the prompt carries the `baseSha` rule; its git commands, run on a
  real repo, tell an old merge from one of this run.
- **Command text:** order of the steps, both groups, the warning, and the same
  routine text in both files.
- **Trial with real agents**, once, in a disposable repo with an old merged
  `task-1`. Automated tests cannot show that a model follows the rule.

## Release

Version 0.7.10. The CHANGELOG says that **routines already created must have
their text replaced**: the old text does not say what to do when
`/cys:run-plan` reports recent activity.

## Architecture notes (architect)

- One module, two read-only subcommands, a gate inside `start` and a small
  engine change. The schema of `state.json` does not change.
- `git branch -d` compares with HEAD or the upstream, so it refuses a branch
  merged elsewhere: delete with `-D`, and only the listed names. Tried in a
  scratch repo, like the block by a nested branch and the refusal to delete a
  branch whose worktree folder is gone.
- `activity` must run before `plan-remainder.js`, which can write the state.
- Suggested, not adopted: checking the activity a second time just before
  `start --resume`. It only narrows the overlap of limit 3.
- Not verified: whether Desktop fires missed routines after a sleep, and the
  cost of reading very large worktrees.

## Acceptance criteria (po)

Adjusted to the decisions above: "merged" follows this spec, and a nested
branch is a clash.

- **AC1. No clash.** A new run without clashes asks nothing extra.
- **AC2. Merged clash.** Listed before any state is written; one confirmation
  deletes them all, and the new plan's Task 1 is implemented.
- **AC3. Unmerged clash.** Listed with its commits; the user deletes or renames
  it. A renamed branch keeps its tip and overwrites nothing.
- **AC4. Mixed.** Two separate groups; confirming the merged one does not touch
  the others.
- **AC5. Declined.** No launch, no state written, and the unconfirmed branches
  keep their names and commits.
- **AC6. Worktree.** Its path and uncommitted changes are shown, and it is never
  removed unconfirmed.
- **AC7. Resume.** No clash question, its branches are kept, and a task merged
  in this run is not repeated.
- **AC8. Both commands** use the same detection script.
- **AC9. Activity script** reports the newest change and changes nothing.
- **AC10. Routine** follows its table, with the same text in both commands.
- **AC11. Manual launch** with recent activity warns and asks; on "no" nothing
  changes. After 2 hours there is no warning. It covers `/cys:flow` too.
- **AC12. Release notes** say that old routines must be replaced and how, and
  explain the 2-hour wait and the branch check. `test-versiones.sh` passes.
- **AC13. Engine.** Without the check of the commands, an old merged `task-1` is
  not taken as done.

## Out of scope

- Branch names unique per run, locks and heartbeats.
- Cleaning up branches when a run ends.
- Remote `task-N` branches.
- Changing or deleting existing routines automatically.
