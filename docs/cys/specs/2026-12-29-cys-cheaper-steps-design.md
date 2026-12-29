# cys: cheaper mechanical steps in parallel mode

Second and last part of issue #70. The first part, light mode, is in 0.7.12.

## Goal

The merge, record and handoff steps of parallel mode cost less, with the same
results. Their models are set in one file, and merges run in an agent that
starts with only the tools it needs.

## Starting point

The parallel trial of PR #77: 3 small tasks, session on Opus.

| Step | Agents | Model | Starting context | New tokens | Turns |
|---|---|---|---|---|---|
| Merge | 3 | the session's | 24,100 to 24,200 each | 72,900 | 13 |
| Handoff | 1 | the session's | 26,400 | 43,600 | 4 |
| Final review | 1 | the session's | 23,000 | 42,600 | 5 |
| Review by `qa`, to compare | 3 | Sonnet | 12,700 to 12,800 each | 57,200 | 15 |

New tokens are input, cache writes and output. Starting context is the input of
the first turn, cached or not.

## Decisions

1. **One file for the models: `src/step-models.js`.** Merge and record use
   `haiku`; the handoff uses `sonnet`, because it writes the PR text and
   classifies findings. The build puts it into the generated workflow, like the
   other modules of `src/`.
2. **A merge agent, `cys:merger`,** in `plugins/cys/agents/merger.md`. The plugin
   ships it, so there is nothing else to install. It runs the merge and the
   record steps. Its tools are `Bash`, `Write` and `Read`. `Read` is needed
   because `Write` refuses to replace a file that was not read, and a resumed run
   can find an old record file. Its file declares no model: the model comes from
   `step-models.js`.
3. **Fallback.** If the merger does not exist (`agent()` throws that it was not found), the same
   step runs once in a generic agent, with the same prompt and model, and the
   rest of the run goes straight to the generic one. If the agent starts and
   returns nothing (`null`), or fails with another error, there is no second try: the user may have skipped it
   or refused the merge. The task fails as today, and `/cys:run-plan` retries it.
   A second launch after an error is safe, because the prompt checks first
   whether the branch is already merged.
4. **The final review keeps the session's model.** The issue asks for the most
   capable one. The owner chose this on 2026-12-29, so that a run never costs
   more than the user picked.
5. **The handoff prompt gives the `- [ ]` box of a pending item.** The trial showed
   that Sonnet leaves it out, while Opus added it unasked. The session briefing
   counts only the lines that have it.
6. **A merge that did not happen fails its task.** The merger can report
   `NOT_MERGED`, and a `MERGED` that the record script denies counts as the same.
   Before, such a task ended as done and the tasks that need it started.
7. **The commands launch the workflow by name,** `cys:parallel-plan-executor`. In
   both trials `Workflow` rejected the path of the script, which is outside the
   session's folders; in the second one the session pasted the whole script. The
   path stays only for commands copied by hand. Added by the owner after the trial.
8. **Nothing else changes:** the other prompts, the merge permissions, the behavior on
   a conflict, and the models of the team agents.

## Error handling

- A missing `cys:merger` (commands copied by hand, without the plugin) gives one
  line in the log and a run that still works.
- A cheaper model that reports a failed record is already covered: the handoff
  writes the records that are missing, and the script checks them against git.

## Testing

- The models of merge, record and handoff match `step-models.js`, and no other
  step carries a `model`.
- Merge and record use `cys:merger`; the handoff and the final review do not.
- When the merger does not exist: one generic launch with the same model and
  prompt, and later steps skip the merger. When it returns `null` or
  fails with another error: no second launch.
- `agents/merger.md` declares exactly those three tools and no model.
- `test-cys-plugin.sh` requires the agent file.

## Measurement

One parallel run of the same 3-task plan, in a disposable repo, compared with the
table above: starting context, new tokens and turns per step, and whether every
merge and record came out right. The merge step moves to `sonnet` if Haiku fails
a merge or a record, or needs more than twice the turns (more than 26).

## Out of scope

- The 40,000 and 200,000 tokens per task of the estimate: adjusted with more real
  runs, not with one trial.
- An agent of its own for the handoff, or cheaper implementers.

## Acceptance criteria

- [ ] The model of each mechanical step is set in one place, and a test checks it.
- [ ] The merge agent has only the tools it needs, and its starting context is
      measured before and after.
- [ ] The PR compares tokens and turns per step before and after.
