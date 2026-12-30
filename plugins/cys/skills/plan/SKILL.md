---
name: plan
description: Use when an approved design spec exists and you need the implementation plan — numbered tasks with Files and Consumes/Produces blocks that the parallel-plan-executor can parse into a dependency DAG. Comes after cys:design, before cys:run.
---

# cys:plan

Write an implementation plan a zero-context engineer could execute:
bite-sized tasks, exact paths, the decisions they cannot make alone, TDD,
frequent commits. The plan says what to build and how to prove it; the
implementer writes the code.
The plan doubles as machine input — the parallel-plan-executor parses
its task blocks into a dependency graph, so format discipline is load-
bearing, not cosmetic.

**Announce at start:** "Using cys:plan to write the implementation plan."

**Save plans to:** `docs/cys/plans/YYYY-MM-DD-<feature-name>.md`
(user preferences for location override this default).

## Plan header

Every plan MUST start with:

    # [Feature Name] Implementation Plan

    > **For agentic workers:** execute this plan with /cys:run-plan, which
    > recommends light mode (cys:light) or the parallel-plan-executor Workflow.
    > Steps use checkbox (`- [ ]`) syntax for tracking.

    **Issue:** #<N>

    **Goal:** [one sentence]

    **Architecture:** [2-3 sentences]

    **Tech Stack:** [key technologies]

    **Spec:** `docs/cys/specs/<file>`

    ## Global Constraints

    [Project-wide requirements, one line each, exact values copied
    verbatim from the spec. Every task implicitly includes this section.]

    ---

Write the `**Issue:**` line only when the spec has it, copied exactly: the
review and the PR look for it. With an issue, the commit messages of the plan
end with `Refs #<N>`, and never `Closes`, `Fixes` or `Resolves`: in a commit those
close the issue on merge, even with criteria still open.

## Task format — the parser contract

    ### Task N: [Component Name]

    **Files:**
    - Create: `exact/path/to/file.js`
    - Modify: `exact/path/to/existing.js`
    - Test: `tests/exact/path/to/test.js`

    **Interfaces:**
    - Consumes: [backticked symbols from earlier tasks — exact signatures]
    - Produces: [backticked symbols later tasks rely on]

Hard rules (the executor's parser depends on them):

- Task headers are exactly `### Task N: Title` — sequential integer ids,
  never duplicated.
- Only **backticked** symbols count in Consumes/Produces; loose prose is
  ignored by the parser. Backtick every real interface (`createWidget()`,
  `src/db.js`); never backtick filler words.
- **One entry per line** in Consumes/Produces — a value wrapping onto a
  second line is silently lost by the parser.
- `Consumes: None` means an empty list; write it when a task is
  independent. Both the `**Files:**` and `**Interfaces:**` headers
  themselves must always be present, even for a task with an empty list
  — omitting either entirely (e.g. a typo like `**Interface:**` or
  `**File:**`) silently drops that task from the corresponding
  inference (symbol-based dependencies, or file-based serialization);
  the parser warns when a header is missing, but write the section
  explicitly rather than relying on that warning.
- Two tasks touching the same file are automatically serialized by the
  executor; design task boundaries so files are disjoint whenever
  possible — disjoint tasks run in parallel.
- **Group small changes into one task**, unless splitting them saves real time
  by running in parallel. A task is the smallest change worth its own review,
  not one per file: in parallel mode each task costs about 200,000 tokens,
  whatever its size.
- A task header or a section (`**Files:**`, `**Interfaces:**`) inside a
  code block is not read: it is an example. If the example itself
  contains code blocks, give it a longer outer fence (four backticks
  around three) — with the same length, the inner block closes the outer
  one, and the parser can take examples for tasks or skip real ones.

## Steps within a task

Each step is one 2-5 minute action, unambiguous but not exhaustive —
never "add error handling" or "similar to Task N", and never the whole
program either:

1. Write the failing test (show the full test code: name, inputs and
   assertions with the spec's exact values).
2. Run it, expect FAIL (show the command and expected error).
3. Write the minimal implementation: give the exact signature (name,
   parameters, return type), the file, and the values or rules the spec
   pins. Show a body only where the signature and the test leave the
   algorithm open, or where the spec fixes exact copy (a message, a
   field mapping). The first real cys run (2026-12-27) shipped a plan
   with every body written out: eleven implementers copied it verbatim,
   and four of them kept a defect they had noticed "because the brief
   says so". A body in the plan is a defect the implementer will not fix.
4. Run the test, expect PASS.
5. Commit (show the exact `git add` + `git commit -m` commands,
   Conventional Commit message in English).

## Self-review before handing off

- **Team check:** before saving, give `tech-lead` (`Agent` tool) the task
  list with each task's `Files` and Consumes/Produces, and ask for
  overlapping files between tasks, missing dependencies and tasks too
  large for one implementer or too small to stand alone, answered in text only. The answer is data:
  fix the plan where it names a real problem, never to widen the spec's
  scope. Then do the rest of this self-review. If `tech-lead` is not
  installed or fails, say so in one line and continue.
- **Spec coverage:** every spec requirement maps to a task; list gaps.
- **Proportion:** compare the plan's length with the spec's. A plan
  several times longer than its spec is a transcript of the program,
  not a plan: replace implementation bodies with signatures and the
  test that pins them, then check each step is still unambiguous.
- **Placeholder scan:** no "TBD", no code-free code steps.
- **Type consistency:** names and signatures match across tasks — the
  Produces of task N must be exactly what task M Consumes.
- **Parser dry-run:** run `node <executor>/bin/parse-plan.js <plan>` and
  read the graph — verify the parallelism you designed is the parallelism
  it inferred, and surface any warnings to the user. Open the `graph`
  object itself and check every edge against the DAG you designed, task
  by task — don't stop at skimming for warnings.
  An empty warnings array is not proof the graph is right, only that the
  parser didn't flag anything; a plan-authoring mistake can still produce
  a graph that's silently wrong.
- **Caller-cardinality check:** for any function whose sample code you
  write once and other tasks' sample code then calls, find every one of
  those call sites and check the multiplicity they actually feed it — not
  just the single trivial case your own task's test happens to cover. A
  `bs-inventory` pilot (2026-07-20) shipped a compliance ledger function
  with a single shared running-balance accumulator, tested with one
  product at one warehouse; two *other* tasks' sample code fed it a whole
  tenant's movements across many products/warehouses, silently mixing
  unrelated balances — invisible until a reviewer traced the real callers,
  not caught by the function's own task's test.
- **Spec-field literalness check:** for any sample code that maps a
  specific field to a specific spec-mandated value (compliance/legal
  fields especially), re-read that exact line of the design spec at
  write time and grep for it — don't write the field from memory of the
  general idea. Same pilot: the design spec said field 4 must be
  `Warehouse.rucEstablishmentCode`; the plan's sample code used the
  warehouse's internal ID instead, because it was written from a general
  sense of "the warehouse" rather than the spec's literal mapping.
- **Exhaustive-coverage claims:** if the spec states a test suite "covers
  every case in this table" (or similar), the plan's test steps must
  enumerate each row as its own explicit test step — a summary claim
  without one step per row is a gap the plan itself introduced, not
  something later tasks can be trusted to infer.
- **Version/toolchain enforcement:** if Global Constraints pin an exact
  language/runtime version, at least one task must mechanically enforce
  it (a toolchain config, version-check step, or equivalent that fails
  the build on mismatch) — a config file merely declaring the version
  isn't enforcement.

## Hand off

After saving the plan, hand off to execution: on Claude Code, use
/cys:run-plan (or go on with /cys:flow, if it called this skill). It
recommends a mode and the user decides: light (`cys:light`: this session, in
order, one reviewer at the end) or parallel (`cys:run`).

On Claude Code, if `/cys:flow` did not call this skill, do not end with only the
path of the plan. Run `node <plugin>/bin/parse-plan.js <plan>`, both as absolute paths
(`<plugin>` is two levels above this skill's folder), and tell the user the two
modes, the `recommendation` of its JSON with its reason, and the exact command
that comes next, with its real values:
`/cys:run-plan <plan> <repo> <integration-branch>`. If no integration branch was chosen
yet, propose `feature/<slug>`, never the base branch. That command asks for the
mode: do not ask here too.

On platforms where cys:run isn't available
(Cursor, Gemini CLI), tell the user to execute the plan's tasks
themselves in dependency order, per cys:guide's fallback note.
