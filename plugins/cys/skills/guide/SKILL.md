---
name: guide
description: Use when starting work with the cys plugin or unsure which cys skill applies — the index of the cys flow (design → plan → run → check → ship) and the rules for moving between stages.
---

# cys:guide

cys is a development methodology: small plans run in the session, large
ones in parallel. Five stages — each stage's output is the next stage's
input.

## The flow

| Stage | Skill | In → Out |
|---|---|---|
| 1. Design | `cys:design` | an idea, a user story or a GitHub issue → approved spec (`docs/cys/specs/`) |
| 2. Plan | `cys:plan` | spec → parser-ready plan (`docs/cys/plans/`) |
| 3. Run | `cys:run` — the parallel-plan-executor Workflow (`/cys:run-plan`, or `/cys:flow` from the start); `cys:light` for small plans | plan → implemented and reviewed integration branch |
| 4. Check | `cys:check` | change → verdicts (spec PASS/FAIL + quality APPROVED/NEEDS_FIXES) |
| 5. Ship | `git-flow` (agent-toolkit skill; not in this plugin — install it with the repo's `scripts/instalar.sh`) | working tree → Conventional Commit, SemVer bump, CHANGELOG, PR |

See `diagrams/flow.mmd` (and `flow.svg`) in this plugin for this same flow
as a diagram, with each stage's artifact and the two human gates (spec
approval, PR merge), and `diagrams/engine.mmd` for what stage 3 does per
task.

**Stage 3 has two modes.** The commands recommend one, with its reason and
an estimated cost, and the user decides:

| Mode | Recommended when | How it works |
|---|---|---|
| light (`cys:light`) | by default | this session does the tasks in order on the integration branch, tests first; one agent reviews the whole branch at the end |
| parallel (`cys:run`) | 5 or more tasks, and at least 2 can run at the same time | each task gets its own branch, implementer and reviewer |

A run resumes in the mode it started in. The rest of this section is about
parallel mode, where independent plan tasks execute in PARALLEL via a
dependency DAG inferred from each task's Consumes/Produces block — not one
at a time. Stage 4 runs automatically inside stage 3 for
every task (adversarial review, one fix round); invoke it standalone for
ad-hoc reviews. Stage 5's PR merge is always a human gate — agents never
merge PRs.

**Stage 5 overlaps with stage 3 when `openPr: true` was requested.** The
Workflow's own Handoff agent (part of stage 3) classifies the commits,
proposes the SemVer bump, writes the PR title/body, pushes and creates the
PR — because the sandboxed `Workflow` script cannot invoke the `Skill`
tool itself, so it carries a hand-rolled copy of those conventions. It
does **not** do the rest of `git-flow`: it leaves CHANGELOG and version
files untouched, and it never runs the review the target repo may require
(for example `/pr-review`). After an `openPr: true` run, finish those
steps on the PR branch the Handoff created, without opening a second PR.
Invoke `git-flow` in full when stage 3 ran without `openPr: true` (it
just leaves `handoff.md` with suggestions, nothing pushed), or for any
change that never went through `cys:run` at all. `git-flow` is not part
of the cys plugin: it is the shipping skill of agent-toolkit, the repo
cys lives in; install it with that repo's `scripts/instalar.sh`.

**On platforms other than Claude Code (Cursor, Gemini CLI), `cys:run`
isn't available** — only stage 3's automated DAG scheduling, adversarial
review, and serialized merging are Claude-Code-only. After `cys:plan`
produces a plan there, execute its tasks yourself in dependency order:
one at a time, or by hand-dispatching the platform's own subagents per
task, without cys:run's orchestration.

## The team

Each stage brings in the agent-toolkit agents by name:

| Stage | Agents |
|---|---|
| Design | `architect` (data model, API contract or concurrency), `po` (unless the issue or story already has verifiable criteria) |
| Plan | `tech-lead` |
| Run, implementers | `java-dev`, `go-dev`, `nextjs-dev`, `devops` |
| Run, reviewer | `qa` |

`security-reviewer` takes no part in a run: call it on its own, before an
important release, to audit the whole system.

`plugins/cys/agents.json` is the registry of these agents. Before
launching, `/cys:flow` and `/cys:run-plan` show the task → agent table.
An implementer or reviewer that is not installed falls back to the generic
prompt, shown as `generic` in the table; design and plan say in one line
that the agent is missing and continue without it.

## Session start

The plugin's `hooks/session-start.js` runs when a Claude Code session starts
(and after `/clear` or a compaction) in any folder. It hands the assistant a
short briefing: the rule to invoke `cys:guide` before building, changing or
planning anything, the five stages, and the state found in the folder — an
unfinished run in `.cys/state.json`, open items in `.cys/pending.md`, a spec
without a plan or a plan not yet run under `docs/cys/`, whether the
project has a context file, and how many team agents are installed
(`agents: N/9 installed`), from `~/.claude/agents/` and the project's
`.claude/agents/`. It reads a few files and writes nothing; this guide
stays the full index.

## Rules

- `/cys:flow [repo] [idea, story, #issue or entry file]` runs the whole flow end to end; `/cys:run-plan`
  enters at stage 3 with an existing plan. Prefer them over improvising
  the sequence.
- `/cys:flow` alone is enough for a person who does not know how to start: it asks
  whether they have an idea, user stories or a GitHub issue, and writes the entry file
  under `docs/cys/ideas/`, `docs/cys/stories/` or `docs/cys/issues/`. Give them that
  command, with the path of their project.
- When asked what is left, list the entries without a spec: the files of `docs/cys/ideas/`,
  `docs/cys/stories/` and `docs/cys/issues/` that no spec of `docs/cys/specs/` names in its `**Source:**` line.
- To start from an issue, do not read the issue yourself first: `cys:design` has
  the exact command and the cases that stop.
- If a cys skill applies to what you are about to do, invoke it BEFORE
  responding or acting — including before clarifying questions.
- Enter the flow at the stage matching what already exists: no spec →
  design; spec → plan; plan → run; implemented change → check; reviewed
  change → ship.
- Never skip forward: code without an approved spec and plan is how cys
  work does not happen.
- Branch topology: `main` ← `develop` ← `feature/<plan>` (integration
  branch) ← `task-N` (one per plan task). The integration branch is cut
  from `develop` when the repo has it, otherwise from the base branch the
  user names (usually `main`). Agents never touch `main` or `develop`
  directly.

## Pendientes (`.cys/pending.md`)

An optional, freeform file at `<repo>/.cys/pending.md` for tracking bugs,
gaps, and pending tasks across sessions instead of letting them evaporate
from chat. Three fixed sections, always in this order:

    # Pendientes

    ## Bugs
    - [ ] broken or incorrect behavior

    ## Gaps
    - [ ] scope left out of a design/spec/review, on purpose or by omission

    ## Tareas
    - [ ] anything else pending

Anyone adds a line (`- [ ]`) or checks one off (`- [x]`) by editing the
file directly — no special tooling, and `cys:guide` never creates it. On
invocation, `cys:guide` is the only place that reads it to remind the
user: if the file exists and has unchecked items, list them grouped by
section before presenting the flow table (skip a section with nothing
open). `cys:run`'s Handoff agent and `cys:check` write to it when a
review finding is left unresolved — see `cys:check`.

## What cys does not do

- No change of mode in the middle of a run.
- No agent-performed PR merges, ever.

## When cys is overhead

Parallel mode — worktrees, adversarial review, serialized merge — earns
its keep when a change has many tasks, non-trivial dependencies, or
where inferred parallelism actually saves wall-clock time. It's real
overhead for a one-line fix, a trivial exploration, or anything you'd
finish faster just doing it by hand. Light mode costs much less, but still needs a spec and a plan. Use your judgment; cys respecting
your time includes not routing small changes through the whole flow
just because the tool exists.
