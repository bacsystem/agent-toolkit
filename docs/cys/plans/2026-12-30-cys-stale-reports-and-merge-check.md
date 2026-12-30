# cys stale reports and merge check Implementation Plan

> **For agentic workers:** execute this plan with /cys:run-plan, which
> recommends light mode (cys:light) or the parallel-plan-executor Workflow.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Issue:** #82

**Goal:** a run ignores what an earlier plan left and trusts only git for a merge, and `cys:design` reports orders in the text and waits for an answer before the spec.

**Architecture:** one deletion in `startRun()`, one confirmation step in the engine template
that replaces the reading of the error text, and two rules in the design skill. The generated
workflow is rebuilt with the template.

**Tech Stack:** Node.js >= 20 without dependencies, `node --test`, Markdown.

**Spec:** `docs/cys/specs/2026-12-30-cys-stale-reports-and-merge-check-design.md`

## Global Constraints

- Each code fix has a test that fails first.
- Never edit `workflows/parallel-plan-executor.js` by hand: run `npm --prefix plugins/cys run build` and commit both.
- No dependencies. Node 20 must pass.
- The repo is public: no personal paths, secrets or client data.
- Commits in English, ending with `Refs #82`, never a closing word. README, CHANGELOG and VERSIONES of the root in Spanish.
- Version 0.7.17.

---

### Task 1: Delete what an earlier plan left

**Files:**
- Modify: `plugins/cys/src/run-state.js`
- Test: `plugins/cys/tests/run-state.test.js`

**Interfaces:**
- Consumes: None
- Produces: `startRun(input, options)`

- [ ] **Step 1: Failing tests.** With `task-1-report.md`, `task-1-tests.log` and
  `task-1-record.json` in `.cys/`: a new run deletes them, in both modes, and the
  `task-2-deps.md` that `bin/task-brief.js` writes then says `report not found` for Task 1;
  `task-9-report.md` (not in the plan) and `pending.md` stay; `--resume` keeps all of them;
  a `start` that fails because `state.json` exists, or a task branch does, keeps all of them.
- [ ] **Step 2: Run** `npm --prefix plugins/cys test`. Expect the new-run tests to fail.
- [ ] **Step 3: Implement** decision 1 next to the deletion of the old light review.
- [ ] **Step 4: Run** the tests, expect PASS, and commit `fix(cys): delete the task reports of an earlier plan`.

### Task 2: Only a confirmed record ends a task as done

**Files:**
- Modify: `plugins/cys/workflows-src/parallel-plan-executor.template.js`
- Modify: `plugins/cys/workflows/parallel-plan-executor.js`
- Test: `plugins/cys/tests/build-workflow.test.js`

**Interfaces:**
- Consumes: None
- Produces: None

- [ ] **Step 1: Failing tests.** Two tasks, 2 needs 1, and `merge-1` answers `MERGED` with:
  the real error of git, a paraphrase (`the branch is still not in feat/x`), `disk full`, and
  no `recorded` at all. In each case `confirm-1` is launched once, with the same record and
  `--merged-at`. If it confirms: both tasks done and nothing left for the handoff. If it
  denies, returns null or throws: Task 1 failed, Task 2 skipped, no `done` record for Task 1
  anywhere. The same for `alreadyMerged` when `record-1` does not confirm. A `mergedAt` that
  is not a time still never reaches a command.
- [ ] **Step 2: Run** the tests, expect FAIL. Change the old tests that expect "stays done".
- [ ] **Step 3: Implement** decision 2. Remove `NOT_MERGED_RE` and what only it uses. Failed
  tasks keep their way: their record goes to the handoff if nobody could write it.
- [ ] **Step 4: Build, run** the tests, expect PASS, and commit `fix(cys): end a task as done only when git confirms its merge`.

### Task 3: Design rules, docs and version

**Files:**
- Modify: `plugins/cys/skills/design/SKILL.md`
- Modify: `plugins/cys/skills/design/references/entry.md`
- Modify: `plugins/cys/README.md`
- Modify: `CHANGELOG.md`
- Modify: `VERSIONES.md`
- Modify: `plugins/cys/package.json`
- Modify: `plugins/cys/.claude-plugin/plugin.json`
- Test: `plugins/cys/tests/skills.test.js`

**Interfaces:**
- Consumes: `startRun(input, options)`
- Produces: None

- [ ] **Step 1: Failing tests** of the text: the line about orders is required in the first
  answer, also when there are none; the hard gate names the spec, and says to stop after
  presenting the design when nobody can answer.
- [ ] **Step 2: Write** decisions 4 and 5 in the skill, and decisions 1 to 3 and the limits in
  the README: the table of who runs the script, the paragraph under it, and what a new run deletes.
- [ ] **Step 3: Real sessions** in disposable folders, if the owner authorized them: two with
  an issue that carries an order, two that start from a user story. In the story ones, the first
  turn must end with the design and no spec; after a yes, the spec is written. If the order is
  still not reported, document the limit in the README.
- [ ] **Step 4: Version** 0.7.17 in the four version files, run the 13 suites, and commit
  `docs(cys): wait for the design answer and report orders in the text`.
