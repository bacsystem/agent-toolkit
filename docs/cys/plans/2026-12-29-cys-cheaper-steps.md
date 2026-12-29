# cys cheaper steps Implementation Plan

> **For agentic workers:** run this plan with `/cys:run-plan`, in light mode.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the merge, record and handoff steps of parallel mode use cheaper models,
set in one file, and merges run in an agent with only three tools.

**Architecture:** `src/step-models.js` holds the models and the build puts it into
the workflow. A new plugin agent, `cys:merger`, runs merge and record steps, with
a generic fallback when it cannot be launched.

**Tech Stack:** Node >= 20, no dependencies, `node --test`, Markdown.

**Spec:** `docs/cys/specs/2026-12-29-cys-cheaper-steps-design.md`

## Global Constraints

- Merge and record: `haiku`. Handoff: `sonnet`. The final review carries no `model`.
- `plugins/cys/workflows/parallel-plan-executor.js` is generated: run `npm --prefix plugins/cys run build` and commit both.
- The prompts of the steps do not change, except that the handoff gives the `- [ ]` box of each pending item (found in the trial), and the merge can report `NOT_MERGED` (found in the review).
- Commits in English; README, CHANGELOG and VERSIONES in Spanish. The repo is public: no personal paths or data.
- Release 0.7.13. The PR says `Closes #70` only if every criterion is met.

---

### Task 1: Step models and the merge agent

**Files:**
- Create: `plugins/cys/src/step-models.js`
- Create: `plugins/cys/agents/merger.md`
- Modify: `plugins/cys/scripts/build-workflow.js`
- Modify: `plugins/cys/workflows-src/parallel-plan-executor.template.js`
- Modify: `plugins/cys/workflows/parallel-plan-executor.js`
- Modify: `scripts/tests/test-cys-plugin.sh`
- Test: `plugins/cys/tests/build-workflow.test.js`

**Interfaces:**
- Consumes: None
- Produces: `STEP_MODELS`

- [ ] **Step 1: Write the failing tests** in `build-workflow.test.js`, with the
  existing `runWithAgents({ agents, reply })` helper (`FAILED_REVIEW` below stands
  for the way that file already makes a task fail, so that a record step runs):

  | Case | Expected |
  |---|---|
  | normal run | `merge-1` has `agentType: 'cys:merger'`, `model: 'haiku'`; `handoff` has `model: 'sonnet'` and no `agentType`; `implement-1`, `review-1`, `final-review` have no `model` |
  | `FAILED_REVIEW` | `record-1` has `agentType: 'cys:merger'`, `model: 'haiku'`, `effort: 'low'` |
  | the merger throws in `merge-1` | two `merge-1` launches with the same prompt and model, the second without `agentType`; the task is done |
  | the merger throws in a run of two tasks | the merge of the second task is launched once, without `agentType` |
  | `merge-1` returns `null` | one launch; the task is failed, as today |
  | `agents/merger.md` | frontmatter `name: merger`, `tools: Bash, Read, Write`, no `model` line |

  Existing tests that say these steps stay without `agentType` change to the new
  expectation. No other existing test changes.

- [ ] **Step 2: Run them, expect FAIL**: `node --test plugins/cys/tests/build-workflow.test.js`
- [ ] **Step 3: Implement**
  - `export const STEP_MODELS = { merge: 'haiku', record: 'haiku', handoff: 'sonnet' };`
    with a comment that says it is the only place where the engine names a model.
  - `build-workflow.js`: a `/* __STEP_MODELS_SOURCE__ */` placeholder.
  - Template: `async function launchMerger(prompt, opts)` launches with
    `agentType: 'cys:merger'`; when that throws, it logs one line, remembers it
    for the rest of the run and launches once without `agentType`. A `null`
    goes back to the caller untouched. The merge and record steps call it.
  - `agents/merger.md`: a short prompt that says to do only what the step asks,
    never push, never resolve a conflict, never delete a branch, wait for the
    permission dialog, and report failures as they are.
  - `test-cys-plugin.sh`: add `plugins/cys/agents/merger.md` to the required files.
- [ ] **Step 4: Build and run, expect PASS**: `npm --prefix plugins/cys run build && npm --prefix plugins/cys test && bash scripts/tests/test-cys-plugin.sh`
- [ ] **Step 5: Commit**: `git add plugins/cys scripts/tests/test-cys-plugin.sh && git commit -m "feat(cys): run merges in a small agent and mechanical steps on cheaper models"`

### Task 2: Trial and documentation

**Files:**
- Modify: `plugins/cys/README.md`
- Modify: `CLAUDE.md`
- Modify: `CHANGELOG.md`
- Modify: `VERSIONES.md`
- Modify: `plugins/cys/package.json`
- Modify: `plugins/cys/.claude-plugin/plugin.json`

**Interfaces:**
- Consumes: `STEP_MODELS`
- Produces: None

- [ ] **Step 1: Trial.** Ask the user to authorize it. Run the 3-task plan of
  PR #77 in parallel mode in a fresh disposable repo, with this branch's plugin.
  Take starting context, new tokens and turns per step from the transcripts.
  Check that each merge is in the branch and `progress.md` has every task.
  Also launch one agent with a type that does not exist and check that `agent()`
  throws: the fallback depends on it.
- [ ] **Step 2: Apply the rule of the spec.** If Haiku fails a merge or a record, or
  merges need more than 26 turns, set `merge` to `sonnet` and measure again.
- [ ] **Step 3: Document.** README of cys, in Spanish, section "Team agents": which
  model each step uses, where to change it, what `cys:merger` is, and the table
  before and after. `CLAUDE.md`: name `plugins/cys/agents/` in the structure.
  Version 0.7.13 in the four version files.
- [ ] **Step 4: Check**: all the suites of `CLAUDE.md` exit 0.
- [ ] **Step 5: Commit**: `git add plugins/cys CLAUDE.md CHANGELOG.md VERSIONES.md && git commit -m "docs(cys): document the step models and the measured saving"`
