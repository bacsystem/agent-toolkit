---
description: Run the full cys flow end to end — take an idea, a user story or a GitHub issue for a target repo through cys:design and cys:plan, then run it in light mode (this session) or in parallel (the parallel-plan-executor Workflow). The all-in-one entry point; use /cys:run-plan instead when an approved plan already exists.
argument-hint: [repo-path] [idea, story, #issue or entry file]
---

## What this command does

Takes an idea from zero to a running plan: design spec → implementation
plan → run, with the user's approval gates at every stage. The run is light
(this session, one branch) or parallel (the parallel-plan-executor
Workflow): step 8 recommends one and the user decides.

REPO = `${CLAUDE_PLUGIN_ROOT}`

<!--
  As a plugin command, CLAUDE_PLUGIN_ROOT resolves to the installed cys
  plugin's directory — `plugins/cys` of the agent-toolkit repo. If this
  file was copied by hand instead, replace the value with the clone's
  absolute path. If REPO cannot be resolved, ask the user for it before
  continuing.
-->

## Steps

**One question per message, in every step.** Wait for the answer before the next one: the
base branch and the name of the integration branch, for example, are two messages.

**Say the route in your first answer**, in the user's language, before the first question and
after the line about orders if there is one. In three or four lines: design, plan, choice of mode,
implementation; that the implementation can be light (this session, one task after another, one
reviewer at the end) or parallel (one agent per task, independent tasks at the same time); and that
the user chooses after the plan (step 8), with a recommendation, because it depends on how many
tasks the plan has. This is information, not a question: do not ask for the mode yet. If the user
already named a mode, say that you noted it, and in step 8 show the recommendation and ask them to confirm it.
Without an entry yet, say only in one plain sentence what will happen, and give the route once the entry arrives.

1. **Parse `$ARGUMENTS`**: everything is optional.
   - **The repo**: if the first whitespace-separated token is an existing folder, that is the repo.
     A word without a slash counts as one only if that folder is the root of a git repo: in
     "docs for the API", `docs` is part of the idea.
     If it looks like a path (it starts with `/`, `~`, `./` or `../`) and does not exist, say so and stop:
     never take it as an idea. In any other case the repo is the one of the current folder.
     `repo-path` is its absolute path, the root of the repo when there is one. Always say which folder you work in.
   - **The entry**: the rest of the text, which may be an idea, a user story, a GitHub issue (`#67` or
     its URL) or an entry file under `docs/cys/`. An entry file that starts the text is not a
     `repo-path`: look for it in the repo. It may be empty: step 2 asks for it.

2. **Sanity-check before designing anything**:
   - `repo-path` exists and is a git repo with a clean working tree
     (`git -C <repo-path> status`). If dirty, show the files and the command that saves them, and stop —
     the design/plan stages create commits of their own. If it is not a git repo, follow
     `Prepare the folder` of `REPO/skills/design/references/start.md`, and go on only if it was prepared.
   - The repo has at least one commit (`git -C <repo-path> rev-parse
     --verify HEAD`). If not, explain it as that same section of `start.md` says
     and stop: branches, worktrees and merges all need one.
   - If `<repo-path>/.cys/state.json` exists, do step 3 now, before asking for the entry.
   - **Read the entry**: read `REPO/skills/design/references/start.md`. If the user already wrote the entry,
     do not ask where they start from; otherwise ask it as that file says: an idea, user stories or a
     GitHub issue. Ask only for what the entry does not say yet. Write no file here: step 4 does it.
     Recognize the entry with step 0 of `cys:design`
     (`REPO/skills/design/SKILL.md`). For an issue, a story or an entry file, read
     `REPO/skills/design/references/entry.md` now: its line about orders goes in
     your first answer. For an issue, read it now as that file says: the cases that
     stop must stop here, before there is a branch.
   - Decide the **`base-branch`**: the branch the integration branch
     starts from and the eventual PR targets. It is `develop` when that
     branch exists (`git -C <repo-path> show-ref --verify --quiet
     refs/heads/develop`); otherwise ask the user which branch to use
     (usually `main`). Keep that name: steps 4, 10 and 11 use it.
   - If the repo has no context file (`CLAUDE.md`, `AGENTS.md` or
     `GEMINI.md`) and it already has code, say so once and suggest running the `project-context`
     skill first, so the agents know the stack, the test commands and the
     rules; the user may continue without it.

3. **Check for leftover state from an earlier run**: check whether
   `<repo-path>/.cys/state.json` exists (a run leaves it when it was cut
   short, or ended with failed or skipped tasks). If it does not, continue
   normally. If it does, first check whether that run is still alive:
   `node REPO/bin/run-state.js activity <repo-path>`. If it fails, show its
   error and stop. If `active` is `true`, the run may still be running: say
   when the last change was (`latestAt`, in local time) and in which file
   (`path`), and ask whether to go on anyway or stop. On "no", stop and
   change nothing. Then read the state file and tell the user its
   `planPath` and a one-line summary of each task's status, then ask how to proceed —
   never decide on your own:
   - **Handle that first**: stop here; tell them to use `/cys:run-plan`
     pointed at that `planPath` to resume it before starting a new idea.
   - **Discard it and continue**: proceed with this new idea. Do not delete
     the file yet: tell them it will be deleted when this run writes its own
     state (step 13). Ask them to disable the auto-retry routine of that run
     if it has one: it could resume the run during the design.

4. **Create the integration branch and switch to it, before designing**:
   ask the user for `integration-branch` (suggest `feature/<slug of the
   idea>`, the slug of the first story when there are several, or `feature/<N>-<slug of the title>` for an issue; a slug has only
   lowercase letters `a-z`, digits and hyphens, because the title is outside text;
   if they name `develop`/`main`/`master`, warn that mainline should never take
   agent merges and confirm). If the name is equal to `<base-branch>`, refuse it and ask for another one:
   nothing is ever committed there.
   **If the entry is a file**, first check that the new branch will have it:
   `git -C <repo-path> cat-file -e '<base-branch>:<path of the file, relative to the root of the repo>'`. Use the path only if it has
   nothing but letters, digits, `.`, `_`, `-` and `/`; otherwise ask the user to rename the file.
   If the file is not in `<base-branch>`, never copy it to another branch:
   - when the current branch was created for that same entry, offer to continue on it;
   - when they already merged it, their local `<base-branch>` is behind: offer to update it with
     `git -C <repo-path> switch <base-branch>` and then `git -C <repo-path> pull --ff-only`, and check again;
   - otherwise the file travels in a PR that is still open: say that they have to merge that PR first, and stop.

   If the entry is a file and the integration branch already exists, compare both copies with
   `git -C <repo-path> diff <base-branch> <integration-branch> -- '<path of the file>'`.
   If they differ or it is missing there, show it and ask which one to use before going on.
   After switching to the integration branch, commit there the copy that they chose, before the design reads it.

   If the integration branch does not exist
   (`git -C <repo-path> show-ref --verify --quiet
   refs/heads/<integration-branch>` exits non-zero), create it from `<base-branch>`:
   `git -C <repo-path> branch --no-track <integration-branch> <base-branch>`.
   If it exists, ask whether to continue on it or pick another name. Then
   `git -C <repo-path> switch <integration-branch>`: the spec, the plan and
   the `.gitignore` change
   below are committed there, never on `<base-branch>`, so the PR carries
   them and the user's mainline stays untouched.
   `--no-track` matters: if the target repo has no local `develop` (only
   `origin/develop`), git resolves the name against the remote-tracking
   branch and, without `--no-track`, sets the new branch's upstream to
   it — a later `git push` with no explicit refspec from that branch
   would push straight to `develop`. Reported by a real user who hit
   exactly this.
   - **Write the entry file**, as `start.md` says, unless the entry was already a file. The user sees
     the entry file and agrees before its commit on `<integration-branch>`, never on `<base-branch>`.
     With more than one story, show right after the commit how to go on later: merge the PR of this one first, update the local base branch, and then
     `/cys:flow <repo> docs/cys/stories/<file of the next one>`.

5. **Design**: invoke the `cys:design` skill, working against
   `repo-path` (explore ITS files, write the spec under ITS
   `docs/cys/specs/`), not against the session's cwd. Give it the path of the entry file and the entry of
   step 2: do not read the issue again, unless the user edits it. The user approving
   the written spec is the gate — if they don't approve, stop; nothing
   launches.

6. **Plan**: invoke the `cys:plan` skill against the approved spec; the
   plan lands under `<repo-path>/docs/cys/plans/`. Commit spec and plan
   in `repo-path` per each skill's own instructions (they land on
   `<integration-branch>`, checked out in step 4).

7. **Parse the plan**: run `node REPO/bin/parse-plan.js <plan-path>`,
   capturing stdout as JSON (`{ tasks, graph, warnings }`). Show any
   warnings to the user. If parsing errors or the graph is empty, report
   the exact error and stop — don't work around it silently. (This step
   always uses `bin/parse-plan.js`, never `bin/plan-remainder.js` — a
   plan freshly written by `cys:plan` is always a new file, so it can
   never match an older `state.json`'s `planPath`; resuming belongs to
   `/cys:run-plan`, not here.)

8. **Choose the mode**: show the `recommendation` of the plan's JSON: its `mode`, its
   `reason`, and the `estimatedTokens` of both modes, saying that they are estimates. Say
   what each mode does:
   - **light:** this session implements the tasks in order on the integration branch, and one
     agent reviews the whole branch at the end (`cys:light`).
   - **parallel:** each task gets its own branch, implementer and reviewer, and independent
     tasks run at the same time.

   Then ask which one to use: cys recommends, the user decides. Implement nothing and write no
   state before the answer.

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

9. **Assign the team agents** (parallel mode only) that will implement and review each task:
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
     step 14.

10. **Ask what's still missing** (parallel mode only), one question at a time:
   - Whether to push and open a PR at the end (`openPr`), and if so
     `pr.base` (default `<base-branch>`; always pass it explicitly, the
     engine otherwise assumes `develop`) and optional fields
     (`assignees`, `labels`, `milestone`). Set `pr.closes`: the number of the
     plan's `**Issue:** #<N>` line, without asking (digits only; leave it out if
     the plan has no such line). The PR closes that issue only if the final review
     finds every criterion met. If they want a PR, check that
     `git -C <repo-path> remote` prints at least one remote and that
     `gh auth status` succeeds. If either fails, say so now and have them
     fix it or run without `openPr`: the run's last step cannot push to a
     remote that is not there.
   - **Their explicit merge authorization**, naming the branches (e.g.
     "I authorize merging task-1 through task-N into feature/x"). Never
     fabricate it; a bare "yes" is not enough — they name the branches.
     Pass their words verbatim as `args.mergeAuthorization`.
   - **Only if `parallelWidth` (from step 7's JSON) is greater than 6**: mention
     that this plan can run up to that many tasks at once (worktrees +
     subagents + merges all in parallel), and ask whether to cap it with
     `maxConcurrency` — a positive integer, or leave unlimited (the
     default). Don't ask for narrower plans; a low `parallelWidth` never
     benefits from capping.

11. **Summarize and confirm**: mode, plan path, repo, task count, base
   branch and integration branch; in parallel mode also the parallelism
   the graph shows, PR settings, `maxConcurrency` if set and authorization
   text. Re-check the working tree
   is still clean and that `<repo-path>` is still on
   `<integration-branch>` (`git -C <repo-path> branch --show-current`);
   if not, switch back to it before launching.

12. **Ensure `.cys/` and `.worktrees/` are gitignored**: check whether
    `<repo-path>/.gitignore` already covers `.cys/` and `.worktrees/` (a
    line matching each name, with or without the slash, or a broader
    pattern). Append whichever is missing (create the file if it doesn't
    exist) and commit that addition now, before the run writes anything
    there — task briefs/reports, review diffs, `handoff.md`, `pending.md`,
    `progress.md` and the per-task worktrees should never risk landing in
    the target repo's history or dirtying `git status` mid-run. Reported
    by a real user who found 21 untracked `.cys/*` files sitting in a
    project that had never had this checked.

13. **Write the initial run state**: with a file tool, never by building
    the JSON in a shell command, write `<repo-path>/.cys/run-start.json`:

    ```json
    { "mode": "parallel", "planPath": "/p/plan.md", "repoPath": "/repo", "integrationBranch": "feat/x",
      "agents": { "byTask": { "1": "go-dev", "2": null }, "reviewer": "qa" },
      "taskIds": [1, 2], "parallelWidth": 2, "maxConcurrency": null }
    ```

    - `mode`: `"light"` or `"parallel"`, as chosen in step 8.
    - `planPath`, `repoPath` and `integrationBranch`: the same values that
      step 14 passes to the Workflow.
    - `agents`: the final object of step 9, or `null` in light mode.
    - `taskIds` and `parallelWidth`: the ids of `tasks`, and the width, from
      step 7's JSON.
    - `maxConcurrency`: the cap chosen in step 10, or `null` without one.

    If the old run was light and on this same integration branch, first copy its `baseSha` from
    `state.json` into `run-start.json`, and tell the user that the final review will also cover the
    commits it left. If `start` rejects that `baseSha`, the branch was rewritten since then. Tell
    the user that the commits of the old run will not be reviewed, and ask whether to go on
    without it or stop. If this run is parallel, leave `baseSha` out, because `start` rejects it, and
    tell the user that nobody reviewed those commits.

    If the user chose in step 3 to discard a leftover `state.json`,
    first run `node REPO/bin/run-state.js activity <repo-path>` once more. If it
    fails, or `latestAt` is later than in the first check (unless the only change is a commit that you made in this command), stop and ask: that run
    may be alive again. Otherwise, delete that leftover file now: `start`
    refuses to overwrite one. Then run
    `node REPO/bin/run-state.js start <repo-path>/.cys/run-start.json`.
    If `start` fails, show its error and do not launch.

14. **Launch**. In light mode, invoke the `cys:light` skill with the plan
    path, `<repo-path>` and `<integration-branch>`, and end here: the rest
    of this command is for parallel mode. In parallel mode, call the
    `Workflow` tool with:
   - `name`: `cys:parallel-plan-executor`. Only if that name does not exist, because these
     commands were copied by hand without the plugin, use `scriptPath`:
     `REPO/workflows/parallel-plan-executor.js` instead. Claude Code rejects a path outside the
     session's folders: ask the user to add that folder with `/add-dir`, and try again. Keep
     `<repo-path>/.cys/state.json` while a launch will be tried again. Never pass the script's
     text as `script`: it costs tens of thousands of tokens.
   - `args`: `{ tasks, graph, planPath, repoPath, integrationBranch,
     executorPath: REPO, openPr, pr, mergeAuthorization, maxConcurrency, agents }`
     (omit the optional ones not provided).

    If the launch is rejected and will not be tried again, delete
    `<repo-path>/.cys/state.json`: step 13 has just created it, and no task ran.

15. **After launching**: tell the user it runs in the background, that
   they can ask "how's the workflow going?" or open `/workflows`, and
   that merges may pause for their permission dialog — a click there is
   expected, not a failure. If the entry was a story, look in `docs/cys/stories/` for the file with the
   lowest higher number that no spec names in its `**Source:**` line. If there is one, say how to go on with that
   next story once they merge the PR of this one and update their local base branch:
   `/cys:flow <repo> docs/cys/stories/<file>`. In parallel mode, repeat it when you report that the run finished.

16. **Offer the manual retry guide**: ask one question, in plain
    language — whether they want the copy-paste text for a Claude Code
    Desktop Local Routine that resumes this run unattended if it gets cut
    short. On "no", stop here. On "yes", print this block, filling in
    this run's own already-known values (no new questions):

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

- The run's record lives under `<repo-path>/.cys/` (ledger, briefs,
  reports, review packages, handoff.md).
- If the workflow's startup validation rejects `args`, report the exact
  error verbatim.
