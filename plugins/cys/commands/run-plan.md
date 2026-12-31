---
description: Run an approved implementation plan against a target repo, in light mode (this session) or in parallel (the parallel-plan-executor Workflow), or resume an interrupted run
argument-hint: [plan-path] [repo-path] [integration-branch]
---

## What this command does

Runs a `cys:plan` implementation plan: in light mode, in this session and on one branch, or in
parallel, with the `parallel-plan-executor` Workflow. Step 5 recommends one and the user decides.

REPO = `${CLAUDE_PLUGIN_ROOT}`

<!--
  When this command runs as part of the cys plugin (/cys:run-plan), CLAUDE_PLUGIN_ROOT
  resolves to the installed plugin's directory — `plugins/cys` of the agent-toolkit
  repo, so the command is zero-config. If instead you copied this file by hand to
  ~/.claude/commands/ (standalone /run-plan), replace the value above with the absolute
  path of `plugins/cys` in your clone (see README.md). Everything below refers to that
  path as REPO. If REPO cannot be resolved (the variable is empty and no path was
  substituted), ask the user for the clone's absolute path before continuing.
-->

## Steps

**One question per message, in every step.** Wait for the answer before the next one.

1. **Parse `$ARGUMENTS`** as up to three whitespace-separated tokens: `plan-path`,
   `repo-path`, `integration-branch`. Any of the three that's missing or ambiguous — ask
   the user for it in plain language before continuing. Do not guess a plan path, a
   target repo, or a branch name.

2. **Check for leftover state from an earlier run**: check whether
   `<repo-path>/.cys/state.json` exists. The file stays when a run was cut
   short, and also when it ended with failed or skipped tasks. If it does not exist, continue
   normally — step 4 below uses `bin/parse-plan.js` as usual.
   - If it exists, first check whether that run is still alive:
     `node REPO/bin/run-state.js activity <repo-path>`. If it fails, show its
     error and stop. If `active` is `true`, the run may still be running: say
     when the last change was (`latestAt`, in local time) and in which file
     (`path`), and ask whether to go on anyway or stop. On "no", stop and
     change nothing.
   - Then read it. A resumed run keeps the `mode` of its `state.json` (`parallel` if it has
     none): never ask for it again, and never change it.
     - If its `planPath` matches `<plan-path>` exactly: tell the user
       which tasks are already `done`/`failed`/pending per the file, and
       ask whether to continue with only what's left (step 4 below then
       uses `bin/plan-remainder.js` instead of `bin/parse-plan.js`) or
       start fresh (step 4 then uses `bin/parse-plan.js` as usual). Do not
       delete the file yet: step 11 does it.
     - If its `integrationBranch` is not `<integration-branch>`: a run can
       only continue on its own branch. Say which one it is, and ask
       whether to continue on that branch (use it as
       `<integration-branch>` from here on) or start fresh. Settle this
       now, before the steps below create a branch or commit on it. Do not
       delete the file yet: step 11 does it.
     - If its `planPath` does not match: warn the user there's
       incomplete state from a different, unrelated run and ask how to
       proceed (look at it first / discard it and continue / stop) —
       never decide silently. Do not delete the file yet: step 11 does it.
     - In any case that starts fresh or discards the old run, ask the user to
       disable the auto-retry routine of that run if it has one: it could
       resume the run before this one starts.

3. **Sanity-check before running anything**:
   - Confirm `plan-path` exists and looks like an approved plan (has `### Task N:`
     blocks). If it looks like a spec instead of a plan, say so and stop.
   - Confirm `repo-path` is a git repo with a clean working tree (`git status`) and at
     least one commit (`git -C <repo-path> rev-parse --verify HEAD`). If it's dirty, tell
     the user and stop — don't run against uncommitted work; if it has no commits, ask
     for an initial commit first. Only when resuming a light run can it be dirty: step 4 shows
     those files. If the repo is then on another branch, stop and ask the user to sort it out.
   - Decide the **`base-branch`** the integration branch starts from: `develop` when it
     exists (`git -C <repo-path> show-ref --verify --quiet refs/heads/develop`),
     otherwise ask the user (usually `main`). It is also the default `pr.base`.
   - Confirm `integration-branch` is an ephemeral feature branch (e.g. `feature/<name>`),
     **not** `develop`/`main`/`master` directly. If the user asked for one of those
     directly, warn them (mainline should never take agent merges directly) and confirm
     they really want that before proceeding.
   - If the repo has no context file (`CLAUDE.md`, `AGENTS.md` or `GEMINI.md`), say so once
     and suggest the `project-context` skill; the user may continue without it.

4. **Parse the plan**: if step 2 confirmed resuming a previous run, run
   `node REPO/bin/plan-remainder.js <plan-path> <repo-path>/.cys/state.json`
   instead of the command below. Otherwise, run
   `node bin/parse-plan.js <plan-path>` from `REPO`. Either way, capture
   stdout as JSON (`{ tasks, graph, warnings, allDone? }`). Show any
   warnings to the user — in particular a duplicate-producer warning or
   an empty graph is worth surfacing before launching, not after.
   - **When resuming a light run**, the JSON has `interrupted`. If `interrupted.dirtyFiles` has
     files, show them and ask whether to go on with them or stop: they may be the half-done task
     or the user's own work, so never discard or stash them. If some are the
     user's own, ask them to put those away first: a task is recorded only with everything
     committed. Then skip steps 5, 7 and 8. If
     `allDone` is `true`, only the review is left: go on in the same way, and `cys:light`
     continues from there.
   - In parallel mode, if `allDone` is `true` (only present when resuming): every task was
     already merged in the earlier run — nothing to implement, only the
     final whole-branch review and handoff never finished. Tell the user
     this, skip steps 6, 7 and 8 below (no new branch, no tasks to assign, no
     new merges), and launch (step 12) with `finishOnly: true` and empty `tasks`/`graph`
     instead of what `plan-remainder.js` printed for those two fields.

5. **Choose the mode**: show the `recommendation` of the plan's JSON: its `mode`, its
   `reason`, and the `estimatedTokens` of both modes, saying that they are estimates. Say
   what each mode does:
   - **light:** this session implements the tasks in order on the integration branch, and one
     agent reviews the whole branch at the end (`cys:light`).
   - **parallel:** each task gets its own branch, implementer and reviewer, and independent
     tasks run at the same time.

   Then ask which one to use: cys recommends, the user decides. Implement nothing and write no
   state before the answer.

   When resuming, skip this step.

6. **Create the integration branch if it doesn't exist, and switch to it** (in parallel mode, skip if `allDone`
   was `true` — the branch already has everything merged on it): run
   `git -C <repo-path> show-ref --verify --quiet
   refs/heads/<integration-branch>`. If it exits non-zero, create it from `<base-branch>`:
   `git -C <repo-path> branch --no-track <integration-branch> <base-branch>`. If
   it exits 0, the branch already exists — step 3's sanity check already
   covers its naming. Either way, before switching, check that the plan is on
   that branch, because every agent reads it from the checkout:
   `git -C <repo-path> cat-file -e "<integration-branch>:<plan path relative to the repo>"`
   (skip this if the plan is outside the repo). If it is missing, don't switch: say
   which branch has the plan and ask whether to use that branch as
   `<integration-branch>`, to start a new one from it, or to stop. If you had just
   created the branch, delete it with `git -C <repo-path> branch -d` first. Then
   `git -C <repo-path> switch <integration-branch>`:
   the `.gitignore` commit of step 10 must land on the integration branch, never on
   `<base-branch>`, the agent assigner of step 7 reads the context file and the files of the
   checked-out branch, and the run assumes the repo is on it. Before launching (step 12),
   re-check with `git -C <repo-path> branch --show-current` and switch back if needed.
   `--no-track` matters: if the target repo has no local `develop` (only
   `origin/develop`), git resolves the name against the remote-tracking
   branch and, without `--no-track`, sets the new branch's upstream to
   it — a later `git push` with no explicit refspec from that branch
   would push straight to `develop`. Reported by a real user who hit
   exactly this.

   **Task branches of an earlier plan** (new runs in parallel mode only: skip this when resuming, those
   branches belong to the run). Run
   `node REPO/bin/run-state.js branches <plan-path> <repo-path>`. If it fails, show its
   error and stop. If `clashes` is empty, go on without mentioning it. Otherwise nothing
   launches until they are settled:
   - **If an old `state.json` is waiting to be discarded**, first run
     `node REPO/bin/run-state.js activity <repo-path>` again: a routine may have resumed that
     run meanwhile, and these branches would be in use. If it fails, or `latestAt` is later than
     in the first check (unless the only change is a commit that you made in this command), stop and ask.
   - **Show two groups** by `group`. For each branch, its worktree if it has one, whether
     that worktree has uncommitted changes, and, for unmerged ones, its commits
     (`git -C <repo-path> log --oneline -10 <integration-branch>..<branch>`) and that it may
     come from a squash merge, which git cannot recognize.
   - **Merged**: deleting them loses no commits. Offer to delete them, one confirmation for all.
   - **Unmerged**: the user chooses to delete or rename, one by one. The new name is
     `old-<slug>-task-<id>`; if that branch or the folder `.worktrees/<new-name>` exists,
     pick another, never overwrite.
   - **Just before acting**, run `branches` again and act only on the branches that still have
     the same `headSha`, `group` and `worktree`. If one changed, show it again and ask again.
     If git refuses a command below, show its error and leave that branch to the user.
   - **To delete** a branch with a worktree, say before the confirmation that the files that
     git ignores there, such as a `.env`, are deleted too. If `dirty` is `true`, say that its
     uncommitted changes would be lost too, and offer to rename it instead, which keeps them.
     If it also has submodules, say that their commits that were not pushed would be lost.
     Then run `git -C <repo-path> worktree remove <path>`, also when `missing` is `true`.
     Only if the user confirms that loss, add `--force`, never twice. Last,
     `git -C <repo-path> branch -D <branch>`, because `-d` refuses a branch merged elsewhere.
   - **To rename** a branch with a worktree, move that worktree, which keeps its ignored files
     and its uncommitted changes: `git -C <repo-path> worktree move <path>
     .worktrees/<new-name>`. If `missing` is `true`, use `worktree remove <path>` instead.
     Then run `git -C <repo-path> branch -m <branch> <new-name>`.
   - **Run `branches` once more.** If a clash remains or the user declined, do not launch and
     do not write the state.

7. **Assign the team agents** (parallel mode only) that will implement and review each task
   (skip this step if `allDone` was `true`). When resuming, start with the
   last item of this step instead of the first:
   - **Run the assigner**: `node REPO/bin/assign-agents.js <plan-path>
     <repo-path>`. It finds the installed agents itself, in
     `~/.claude/agents/` and `<repo-path>/.claude/agents/`; never put file
     names from those folders in a shell command. Show the printed table to
     the user as is, and name the `reviewer` from the JSON on the last line,
     which the table does not include.
   - **Ask the user to confirm the table or change rows** ("task 5 →
     devops", "task 2 → generic"). Apply each change to the JSON
     (`generic` is `null` there) and show the table again. If they ask
     for an agent missing from the printed `Installed agents:` line, say so
     instead of assigning it.
   - **If a row says `not installed`**, repeat the printed install hint
     and say that a new session is needed after installing; this run
     continues with `generic` for that row.
   - **If every row is `generic` and the repo has no context file**
     (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`), suggest running
     `project-context` first, once; the user may continue without it.
   - Pass the final object (`{ byTask, reviewer }`) as `args.agents` in
     step 12.
   - **When resuming**, reuse `agents` from `<repo-path>/.cys/state.json`:
     - If it is missing or `null`, the interrupted run had no assignment:
       leave `args.agents` out and go on to step 8.
     - Keep only the `byTask` keys of the remaining tasks (the ids in step
       4's `tasks`): the Workflow rejects any other id.
     - Run the assigner as above. If every agent still in use is in its
       `Installed agents:` line, the user already confirmed these rows:
       show them and don't ask again.
     - If an agent is no longer installed, take from that output only the
       rows (or the `reviewer`) that named that agent.
       Say which ones changed, and ask the user to confirm them.

8. **Ask what's still missing** (parallel mode only; skip this step if `allDone` was `true`),
   in plain language, one question at a time:
   - Whether to push and open a PR at the end (`openPr`), and if so, the PR base branch
     (`pr.base`, default `<base-branch>` from step 3: always pass it explicitly, the engine
     otherwise assumes `develop`) and any optional fields (`assignees`, `labels`, `milestone`).
     Set `pr.closes`: the number of the plan's `**Issue:** #<N>` line, without asking
     (digits only; leave it out if the plan has no such line). The PR closes that issue only if
     the final review finds every criterion met.
     If they want a PR, check that `git -C <repo-path> remote` prints at least one remote and that
     `gh auth status` succeeds. If either fails, say so now and have them fix it or run without
     `openPr`, instead of finding out when the handoff tries to push.
   - **Their explicit merge authorization**, naming the branches (e.g. "I authorize
     merging task-1 through task-N"). Do not fabricate or assume this text on the user's
     behalf, and do not treat a bare "yes"/"go ahead" as sufficient — ask them to name
     the branches themselves. Pass their words verbatim as `args.mergeAuthorization`. If
     they decline to give one, proceed without it and mention that some merges may then
     need authorizing individually mid-run.
   - **Only if `parallelWidth` (from step 4's JSON) is greater than 6**: mention that
     this plan can run up to that many tasks at once (worktrees + subagents + merges
     all in parallel), and ask whether to cap it with `maxConcurrency` — a positive
     integer, or leave unlimited (the default). Don't ask for narrower plans; a low
     `parallelWidth` never benefits from capping.

9. **Summarize before launching**: mode, plan path, repo, task count and integration
   branch; in parallel mode also openPr/PR settings, `maxConcurrency` if set, and confirm the
   authorization text with the user. This is a real run against their repo — don't skip the confirmation. If
   they decline, tell them the repo is on `<integration-branch>` and offer to switch back.

10. **Ensure `.cys/` and `.worktrees/` are gitignored**: check whether
   `<repo-path>/.gitignore` already covers `.cys/` and `.worktrees/` (a
   line matching each name, with or without the slash, or a broader
   pattern). Append whichever is missing (create the file if it doesn't
   exist) and commit that addition now, before the run writes anything
   there — task briefs/reports, review diffs, `handoff.md`, `pending.md`,
   `progress.md` and the per-task worktrees should never risk landing in
   the target repo's history or dirtying `git status` mid-run. Reported
   by a real user who found 21 untracked `.cys/*` files sitting in a
   project that had never had this checked.

11. **Write the initial run state**. With a file tool, never by building the
    JSON in a shell command, write `<repo-path>/.cys/run-start.json`:

    ```json
    { "mode": "parallel", "planPath": "/p/plan.md", "repoPath": "/repo", "integrationBranch": "feat/x",
      "agents": { "byTask": { "1": "go-dev", "2": null }, "reviewer": "qa" },
      "taskIds": [1, 2], "parallelWidth": 2, "maxConcurrency": null }
    ```

    - `mode`: the one chosen in step 5, or the one of the run when resuming.
    - `planPath`, `repoPath` and `integrationBranch`: the same values that
      step 12 passes to the Workflow.
    - `agents`: the final object of step 7, or `null` if there is none, as in light mode.
    - `taskIds`: the ids of every task of the plan, not only the remaining ones.
      When resuming, take them from `node REPO/bin/parse-plan.js <plan-path>`:
      `plan-remainder.js` prints only what is left.
    - `parallelWidth`: from step 4's JSON.
    - `maxConcurrency`: the cap chosen in step 8, or `null` without one.

    If the old run was light and on this same integration branch, first copy its `baseSha` from
    `state.json` into `run-start.json`, and tell the user that the final review will also cover the
    commits it left. If `start` rejects that `baseSha`, the branch was rewritten since then. Tell
    the user that the commits of the old run will not be reviewed, and ask whether to go on
    without it or stop. If this run is parallel, leave `baseSha` out, because `start` rejects it, and
    tell the user that nobody reviewed those commits.

    If the user chose in step 2 to start fresh or to discard the old run,
    first run `node REPO/bin/run-state.js activity <repo-path>` once more. If it
    fails, or `latestAt` is later than in the first check (unless the only change is a commit that you made in this command), stop and ask: that run
    may be alive again. Otherwise, delete that leftover file now: `start`
    refuses to overwrite one.

    Then run `start`, with `--resume` only if step 2 confirmed resuming:
    - New run: `node REPO/bin/run-state.js start <repo-path>/.cys/run-start.json`
    - Resume: `node REPO/bin/run-state.js start <repo-path>/.cys/run-start.json --resume`

    If `allDone` was `true`, run `start` with `--resume` too, so that the state
    looks recent during the final review. Steps 7 and 8 were skipped: take
    `agents` from `<repo-path>/.cys/state.json` (`null` if it has none), and
    `taskIds` and `parallelWidth` from `node REPO/bin/parse-plan.js <plan-path>`.

    If `start` fails, show its error and do not launch.

12. **Launch**. In light mode, invoke the `cys:light` skill with `<plan-path>`, `<repo-path>` and
    `<integration-branch>`, and end here: the rest of this command is for parallel mode. In
    parallel mode, invoke the `Workflow` tool with:
    - `name`: `cys:parallel-plan-executor`. Only if that name does not exist, because these
      commands were copied by hand without the plugin, use `scriptPath`:
      `<REPO>/workflows/parallel-plan-executor.js` instead. Claude Code rejects a path outside the
      session's folders: ask the user to add that folder with `/add-dir`, and try again. Keep
      `<repo-path>/.cys/state.json` while a launch will be tried again. Never pass the script's
      text as `script`: it costs tens of thousands of tokens.
    - `args`: if `allDone` was `true`, `{ tasks: [], graph: {}, planPath, repoPath, integrationBranch, executorPath: <REPO>, finishOnly: true, openPr, pr }` (no `mergeAuthorization`/`maxConcurrency`/`agents` — nothing runs in this mode; `openPr` is asked now, as in step 8, and `pr.base` is `<base-branch>` unless the user named another, and `pr.closes` comes from the plan as in step 8). Otherwise,
      `{ tasks, graph, planPath, repoPath, integrationBranch, executorPath: <REPO>, openPr, pr, mergeAuthorization, maxConcurrency, agents }`
      (executorPath is REPO — the workflow invokes REPO/bin scripts by exact path;
      omit `openPr`/`pr`/`mergeAuthorization`/`maxConcurrency`/`agents` if not provided)

    If the launch is rejected and will not be tried again, delete
    `<repo-path>/.cys/state.json`, but only if step 11 has just created it for
    a new run. Never delete it when resuming: it holds what the earlier run finished.

13. **After launching**: tell the user it's running in the background, mention they can
   ask "how's the workflow going?" any time or open `/workflows`, and that you'll report
   back when it finishes or if a merge needs authorization.
   If the plan's spec has a `**Source:**` line with a file of `docs/cys/stories/`, look there for the file with the
   lowest higher number that no spec names in its `**Source:**` line. If there is one, say how to go on with that
   next story once they merge the PR of this one and update their local base branch:
   `/cys:flow <repo> docs/cys/stories/<file>`. In parallel mode, repeat it when you report that the run finished.

14. **Offer the manual retry guide** (skip entirely if `allDone` was
    `true` — the run finishes immediately, nothing to resume): ask one
    question, in plain language — whether they want the copy-paste text
    for a Claude Code Desktop Local Routine that resumes this run
    unattended if it gets cut short. On "no", stop here. On "yes", print
    this block, filling in this run's own already-known values (no new
    questions):

    ```
    Name: cys auto-retry — <plan or integration-branch slug>

    Instructions:
    Check whether <repo-path>/.cys/state.json exists. If it does not
    exist, do nothing and finish immediately.
    If the file cannot be read, do nothing and finish immediately.
    If any task in it has status "failed", do nothing and finish
    immediately: a person decides that retry.
    If its "mode" is "light", do nothing and finish immediately.
    If it exists, resume the interrupted cys run: invoke
    /cys:run-plan <plan-path> <repo-path> <integration-branch>.
    If that command reports activity in the last 2 hours, or a script
    fails, stop there and finish immediately.
    When asked whether to continue or start fresh, answer continue; never
    start fresh.
    When asked whether to open a PR, answer <this run's openPr/pr.base>.
    If asked to confirm the team agents, accept the rows as shown.
    When asked for merge authorization, say you don't have one this time
    — let any merge pause for the user's own permission click.

    Suggested schedule: every 15 minutes
    Folder: <repo-path>
    ```

    Tell them where to paste it: Claude Code Desktop → Routines → New
    routine → Local (or describe the same thing conversationally to
    Claude in a Desktop session, which walks through the same form).
    Remind them to delete or disable the Routine once the run finishes
    or once they no longer need it — there is no way for it to clean
    itself up yet. A run that waits more than 2 hours for a merge permission
    looks cut, and the routine would resume it: tell them to disable the
    Routine when nobody will be there to answer.

## Notes

- This command only *launches* the run — treat "how's it going" follow-ups as fresh
  requests to check `journal.jsonl` / `TaskOutput`, not something to pre-empt here.
- If `node bin/parse-plan.js` errors or the workflow's own startup validation rejects
  `args`, report the exact error — don't retry blindly or work around it silently.
