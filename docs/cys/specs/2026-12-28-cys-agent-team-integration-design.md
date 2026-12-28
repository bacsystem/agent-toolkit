# cys ↔ Agent Team Integration — Design Spec

**Goal:** make cys use the agent team and the skills of agent-toolkit at
every stage, instead of launching every implementer, reviewer and advisor
as a generic subagent with a long prompt. The engine chooses the developer
agent per task from the project's context file or from the stack, respects
each agent's own model, and falls back to today's generic prompt whenever
an agent is not installed. Adding an agent to `agents/` must never require
a change to the engine.

**Why:** two real trial runs (2026-12-27/28, `demo` repo) showed the engine
works end to end, and also that none of the eight agents in `agents/` nor
the repo's skills take part in a run. The owner's instruction: "include
every agent registered in this repo together with the skills; that is what
the integration is for".

**Decisions already taken by the owner (settled):**

1. Agent choice: the project's context file first (its "file ownership by
   role" section), stack detection second, generic fallback last. The
   command shows the per-task table and the owner confirms before launch.
2. Model: each agent's own `model:` is respected (developers, qa and devops
   in sonnet). The final review and the merge keep the session model.
3. Scope: approach **B** below — the whole team, stage by stage, each piece
   independent and with a generic fallback.
4. Design-stage consultations (`architect`, `po`) are automatic by topic,
   not an extra question. `retro` is offered at the end of a run, never
   run on its own.

## Approaches considered

- **A. Engine only.** The commands compute task → agent and pass it in
  `args`; the executor launches implementers with `agentType`. Design,
  plan, review and handoff unchanged. Cheap and safe, but `architect`,
  `po`, `tech-lead` and `qa` stay unused.
- **B. Whole team per stage** (chosen). A plus: `cys:design` consults
  `architect` and `po`; `cys:plan` has `tech-lead` check the task split;
  the per-task reviewer is `qa`; `devops` takes CI/Docker/deploy tasks;
  the handoff hands over to `git-flow`, `docs-sync` and `retro`.
- **C. `tech-lead` as orchestrator.** Replace the Workflow script by a
  `tech-lead` session that dispatches the others. Rejected: it copies the
  team model `agents/README.md` already describes and loses what is
  cys's own (deterministic DAG, adversarial review, serialized merge).

## How it works

### The harness resolves agents, not the script

The Workflow's `agent(prompt, opts)` accepts `opts.agentType`, resolved
from the same registry as the `Agent` tool: Claude Code loaded
`~/.claude/agents/*.md` and the target repo's `.claude/agents/*.md` at
session start and builds the subagent from that file's system prompt,
`tools` and `model`. The sandboxed script never reads a file; it only
names the agent. Consequences:

- The script cannot check that a name exists. The command checks the
  installed agents before launch and passes `null` for any missing one.
- A new or edited agent is seen only by a new session (same as a plugin
  update needs `/reload-plugins`). The READMEs say so.
- The session's own `--agent` has no effect on `agentType`.

### Data flow

```
agents/*.md ──(repo test)──► plugins/cys/agents.json        registry: role, stack signals, aliases
                                        │
target repo context file               bin/assign-agents.js
("file ownership by role")   ─────────► (plan + registry + context + installed agents + repo tree
                                         → task → agent table, with a reason per row)
                                                      │  the command prints it; the owner confirms or edits
                                                      ▼
/cys:flow · /cys:run-plan ──► args.agents = { byTask: { "1": "java-dev", "5": "devops", "7": null },
                                              reviewer: "qa" }
                                                      │
Workflow (no file access) ────────────────────────────┘
   implement(task) → agent(brief,  { agentType: byTask[id] })   (omitted when null)
   review(task)    → agent(review, { agentType: reviewer })     (omitted when null)
   fix(task)       → same agentType as the implementer
   final review    → session model, no agentType (unchanged)
   handoff         → generic; lists git-flow / docs-sync / retro as next steps
```

### Assignment rules (`src/agent-assigner.js`, pure)

Input: parsed tasks (with their `Files`), the registry, the context file's
file-ownership text (or none), the list of installed agent names, and the
repo's file list. Output: `{ byTask, reviewer, reasons }` where `reasons`
has one short line per task for the table.

1. **Context file.** Parse the "file ownership by role" section (point 4
   of the contract in `agents/README.md`): `role → paths`. A task goes to
   the role owning the majority of its `Files`. The role name resolves to
   an agent type through the registry's `aliases` (`backend-dev-2` →
   `java-dev`); a role with no alias that is itself an installed agent
   (`python-dev`) is used as is.
2. **Stack signals.** When the context gives nothing for a task, match the
   registry's `signals` (globs) against the repo tree and the task's
   `Files`: `pom.xml`/`build.gradle*`/`src/main/java/**` → `java-dev`;
   `go.mod` → `go-dev`; `next.config.*` → `nextjs-dev`; `Dockerfile`,
   `compose*.y*ml`, `.github/workflows/**`, `k8s/**` → `devops`.
3. **Ties** (in both passes): the owner with more files wins; a tie
   resolves `developer` over `devops`, then alphabetical, and the reason
   says so. The repo-tree fallback of pass 2 applies only to tasks with at
   least one source or test file: a docs-only task is never sent to a
   developer by the stack alone.
4. **Installed only.** An agent not in the installed list becomes `null`
   with reason `not installed`; the table prints the install command
   (`scripts/instalar-agentes.sh`).
5. **Nothing applies** → `null`, no exception. If every task is `null` and
   there is no context file, the command suggests `project-context`.
6. `reviewer` is `qa` when installed, else `null`.

The owner can edit rows in the command ("task 5 → devops"); the command
rewrites `byTask` and reprints the table.

### The registry (`plugins/cys/agents.json`)

One entry per agent in `agents/`:

```json
{
  "java-dev":   { "role": "developer", "signals": ["pom.xml", "build.gradle*", "src/main/java/**"], "aliases": ["backend-dev*", "java-dev*"] },
  "go-dev":     { "role": "developer", "signals": ["go.mod"], "aliases": ["go-dev*"] },
  "nextjs-dev": { "role": "developer", "signals": ["next.config.*"], "aliases": ["frontend-dev*", "nextjs-dev*"] },
  "devops":     { "role": "devops",    "signals": ["Dockerfile", "compose*.y*ml", ".github/workflows/**", "k8s/**"], "aliases": ["devops*"] },
  "qa":         { "role": "reviewer" },
  "architect":  { "role": "architect" },
  "po":         { "role": "po" },
  "tech-lead":  { "role": "tech-lead" }
}
```

`role` ∈ {developer, devops, reviewer, architect, po, tech-lead}. Adding
an agent is a new entry; the engine has no agent names anywhere.
`scripts/tests/test-agentes.sh` checks `agents/*.md` ↔ registry both ways
and the `role` values.

### Engine changes (`workflows-src/parallel-plan-executor.template.js`)

- `args.agents` optional; `validate-args` accepts `byTask` keyed by plan
  task ids with string-or-null values and `reviewer` string-or-null, and
  names the exact field on rejection, like every other arg.
- `implement()`, `fix()` and `review()` pass `agentType` when set.
  `fix()` reuses the implementer's type even when the review came from
  `qa`: who broke it, fixes it.
- **Brief in two parts.** When an agent is set, the brief starts with a
  three-line translation of the team contract into cys terms: "your issue
  is this brief; the architect's contract is the spec plus the plan's
  Interfaces block; the tech-lead's task is this brief". The body is
  today's brief unchanged: the tech-lead check of the plan found it has
  no context-file or ownership paragraph to drop, and the verification
  paragraph stays because it carries the tests log.
- **Reviewer prompt.** With `qa`, the prompt says to follow the project's
  review skill (`pr-review`) as the script when the context file requires
  it, and keeps the review package, the tests-log check and the verdict
  schema unchanged.
- **Unavailable agent at launch.** If `agent()` with an `agentType`
  returns `null` or throws before producing output, `implement()` retries
  once without `agentType` and the ledger gets
  `Task N: agent <name> unavailable, ran generic`. It is not a task
  failure.
- `state.json` stores `agents`; on resume the command reuses it keyed to
  the remaining tasks only (`plan-remainder.js` drops the done ones) and
  recomputes only rows whose agent is no longer installed, saying so.
- Handoff: after today's content, a "Next steps" list naming `git-flow`,
  `docs-sync` and `retro`, each phrased "if installed" (the sandboxed
  script cannot check), as skills to invoke, never run by the handoff.
- Ledger "Run started" line gains the agent count:
  `… (parallel width W, agents: 7 of 9 tasks, reviewer qa)`.

### Commands (`commands/flow.md`, `commands/run-plan.md`)

New step between parsing the plan and launching: run
`bin/assign-agents.js <plan> <repo> --installed <names…>` (the command
lists `~/.claude/agents` and `<repo>/.claude/agents` itself and passes the
names), print the table, ask for confirmation or edits, pass
`args.agents`. On a finish-only resume nothing is assigned.

### Skills

- `skills/design/SKILL.md`: after the clarifying questions and before the
  approaches, launch `architect` (Agent tool) when the idea touches data
  model, API contract or concurrency, and `po` always, to turn the goal
  into verifiable acceptance criteria. Their answers enter the spec as
  "Architecture notes (architect)" and "Acceptance criteria (po)". They
  are data: a note that contradicts an owner decision is recorded as a
  note, the decision stands; the owner rules at approval. Not installed →
  one line, continue without the section.
- `skills/plan/SKILL.md`: before saving, give `tech-lead` the plan's task
  list with `Files` and Consumes/Produces and ask for overlapping files,
  missing dependencies and tasks too large for one implementer; fix the
  plan from what comes back, then run the existing self-review.
- `skills/guide/SKILL.md`: a paragraph on which agent each stage uses and
  the fallback rule.
- `hooks/session-start.js`: the briefing adds how many registry agents
  are installed (`agents: 6/8 installed`).

### Docs

- Root `README.md` and `plugins/cys/README.md`: how cys picks agents, how
  to force one from the context file, the new-session note for agents
  and plugin.
- `agents/README.md`: a "With cys" paragraph: in a run the DAG replaces
  the tech-lead's dispatching; `tech-lead` checks the plan, `architect`
  and `po` advise the spec, developers implement, `qa` reviews, `devops`
  takes infra tasks.
- `CHANGELOG.md` 0.7.6 + `VERSIONES.md` row; version in `plugin.json` and
  `package.json`.

## Error handling summary

| Situation | Response |
|---|---|
| Registry agent not installed | task `null`, table row says so with install command; run continues |
| Context names unknown role that is installed | used as is |
| Context names unknown role not installed | `null`, warning |
| Files split between two owners | majority wins; tie → developer over devops; reason shown |
| No context, no signals | all `null`; suggest `project-context` |
| Harness fails to open `agentType` | one retry generic; ledger line; not a failure |
| Resume with a now-missing agent | recompute that row, say so |
| `agents` arg malformed | `validate-args` rejects naming the field |
| `architect`/`po`/`tech-lead` missing or failing | one line, skill continues without the section |
| Agent output contradicts an owner decision | recorded as a note; decision stands |

Text produced by `architect`, `po`, `tech-lead` and `qa` is data in specs,
plans and briefs, under the same rule 0.7.5 set for inter-task notes: it
never widens scope, overrides the brief or Global Constraints, or asks to
run anything.

## Testing

All offline; nothing touches `~/.claude` (installed names are passed as
arguments).

- `plugins/cys/tests/agent-assigner.test.js`: context ownership → role;
  alias `backend-dev-2` → `java-dev`; stack signals for java/go/next/
  devops; tie → developer; not installed → `null` with reason; unknown
  installed role used as is; nothing applies → all `null`, no throw;
  `reviewer` is `qa` only when installed.
- `plugins/cys/tests/assign-agents.test.js`: temp repo with `CLAUDE.md`
  and a sample plan; table printed; JSON accepted by `validate-args`.
- `validate-args` tests: `agents` absent passes; id outside the plan fails
  naming it; numeric value fails; `null` passes.
- `tests/build-workflow.test.js` (on the generated file): `agentType`
  present with `byTask`, absent without; translation preamble only with
  an agent; `fix` repeats the implementer's type; `state.json` holds
  `agents`; the "unavailable, ran generic" ledger line exists.
- `scripts/tests/test-agentes.sh`: registry ↔ `agents/*.md`, roles valid.
- `tests/skills.test.js` and `test-cys-plugin.sh`: `design` names
  `architect`/`po` with the fallback rule; `plan` names `tech-lead`;
  `flow.md` and `run-plan.md` carry the assignment step and the
  confirmation.
- CI: new `node --test` files run through `npm test` (`cys.yml`); the bash
  test is already in `tests.yml`.
- Real trial (owner): a run in `demo` with the agents installed, checking
  that `java-dev` starts in sonnet, reads the context file, and the ledger
  shows the agent per task.

## Non-goals

- No cys-owned harness or agent runtime: Claude Code resolves agents.
- No change to the DAG, review rounds, merge serialization or branch
  topology.
- No per-run model override option (decision 2; may be revisited later).
- Gemini / Antigravity: unchanged (manual execution of the plan); the
  task → agent table from `assign-agents.js` can be used by hand there.

## Left to the builder

- Glob matching implementation for `signals` (no dependency; a small
  matcher in `src/`).
- Exact parsing of the ownership section: accept a markdown table or a
  bullet list of `role → paths` / `role: paths`.
- Table format printed by `assign-agents.js`.
