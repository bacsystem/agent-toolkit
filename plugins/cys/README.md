# cys (parallel-plan-executor)

> Part of [agent-toolkit](https://github.com/bacsystem/agent-toolkit), under `plugins/cys/`.

Ejecuta un plan de `cys:plan` en uno de dos modos: **ligero**, en la sesión actual y en una sola
rama, para planes pequeños; o **paralelo**, con un `Workflow` de Claude Code que corre a la vez las
tareas independientes, según el grafo de dependencias que saca de los bloques `Consumes`/`Produces`
de cada tarea. Ver
[Modo ligero y modo paralelo](#modo-ligero-y-modo-paralelo).

**Para usarlo en el día a día**, empieza por la [guía para principiantes](GUIA.md): un ejemplo de
principio a fin, sin saber programar.

The **generated code** is technology-agnostic — validated against both Node and
Java/Spring Boot projects, nothing in the design is tied to a specific language.

## Table of contents

- [What is cys?](#what-is-cys)
- [See it in action (60 seconds)](#see-it-in-action-60-seconds)
- [Quick Start](#quick-start)
- [Installing the cys plugin](#installing-the-cys-plugin)
- [One-time permissions setup (merges)](#one-time-permissions-setup-merges)
- [Using cys](#using-cys)
- [Team agents](#team-agents)
- [Building from source](#building-from-source)
- [How it works](#how-it-works)
- [Safety checks & known limitations](#safety-checks--known-limitations)
- [Reporting bugs & contributing](#reporting-bugs--contributing)

## What is cys?

**cys** is two things, sharing one repo:

1. **Un plugin portable**: seis skills que cubren todo el flujo
   **design → plan → run → check → ship**, creado por Christian Bacilio y llamado así por
   sus hijas gemelas, **Cielo y Sophia**. `cys:design`, `cys:plan`, `cys:check` y `cys:guide`
   son Markdown sin nada propio de Claude Code, así que funcionan tal cual en Claude Code,
   Cursor y Gemini CLI. Ver
   [Installing the cys plugin](#installing-the-cys-plugin).
2. **`cys:run`, el motor de ejecución paralela** (el script de `Workflow` de este repo): lo que
   de verdad lo distingue, y **solo para Claude Code**. Un `Workflow` es un tercer tipo de
   extensión de Claude Code, distinto de los plugins y las skills. Los comandos lo lanzan por su
   nombre, `cys:parallel-plan-executor`; la ruta del archivo (`scriptPath`) es solo para quien no
   instala el plugin, y su carpeta tiene que estar entre las de la sesión. No puede detenerse a
   preguntarte nada, y todo lo que produce (instrucciones de cada tarea, veredictos de revisión,
   `.cys/handoff.md`) queda escrito en disco.

| Skill | What it does |
|---|---|
| `cys:design` | una idea, una historia de usuario o un issue de GitHub → spec |
| `cys:plan` | spec → implementation plan |
| `cys:run` | this repo's `Workflow` — launched via `/cys:run-plan` or `/cys:flow`. **Claude Code only.** |
| `cys:light` | ejecuta un plan pequeño en la sesión actual; lo inician los mismos dos comandos |
| `cys:check` | adversarial review / verification |
| `git-flow` (agent-toolkit) | commit / SemVer bump / PR — not part of cys; installed alongside it |
| `cys:guide` | index — which skill to use when |

`/cys:flow` (solo en Claude Code) es la entrada para todo: sin nada más te pregunta de dónde partes, o
le das una idea, una historia, un issue o un archivo de entrada ([Desde dónde empezar](#desde-dónde-empezar)), y recorre el flujo completo
(design → plan → run) pidiendo tu aprobación en cada etapa. Si ya tienes un plan aprobado, usa `/cys:run-plan`.

Design spec: `../../docs/cys/specs/2026-07-04-parallel-plan-executor-design.md`.

```mermaid
flowchart LR
    IDEA(["Idea"])

    subgraph S1["1 · cys:design"]
        direction TB
        D1["Dialogue, one question at a time"] --> D2[/"Spec<br/>docs/cys/specs/"/]
    end

    G1{{"Human gate<br/>spec approved?"}}

    subgraph S2["2 · cys:plan"]
        direction TB
        P1["Numbered tasks<br/>Files · Consumes · Produces"] --> P2[/"Plan<br/>docs/cys/plans/"/]
    end

    subgraph S3["3 · cys:run  (/cys:run-plan)"]
        direction TB
        R1["Dependency graph<br/>from the plan"] --> R2["Independent tasks<br/>run in parallel"] --> R3[/"Integration branch<br/>+ .cys/ reports"/]
    end

    subgraph S4["4 · cys:check"]
        direction TB
        C1["Adversarial review<br/>PASS/FAIL · APPROVED/NEEDS_FIXES"]
    end

    subgraph S5["5 · git-flow  (agent-toolkit)"]
        direction TB
        F1["CHANGELOG · version<br/>commit · PR"]
    end

    G2{{"Human gate<br/>PR merged?"}}
    DONE(["Change integrated"])

    IDEA --> S1 --> G1
    G1 -- "no: revise" --> S1
    G1 -- "yes" --> S2 --> S3 --> S4 --> S5 --> G2 --> DONE

    classDef gate fill:#8a6d1a,color:#fff,stroke:#8a6d1a
    classDef done fill:#1a6b2a,color:#fff,stroke:#1a6b2a
    classDef art fill:#eef3fb,stroke:#5b7bb4,color:#1b2a44
    class G1,G2 gate
    class DONE done
    class D2,P2,R3 art
```

Source: [`diagrams/flow.mmd`](diagrams/flow.mmd) · rendered: [`diagrams/flow.svg`](diagrams/flow.svg) (for viewers that do not draw Mermaid).

## See it in action (60 seconds)

One request, in plain language:

> `/cys:flow ~/projects/persons-api "A CRUD REST API for managing person records, Java 17 / Spring Boot 3, MongoDB persistence"`

cys turns that into a spec, a plan, and — the part that's actually
different from other AI coding tools — a real **parallel** execution.
From a pilot run of exactly that idea:

| Task | What it built | Ran |
|---|---|---|
| 1. Domain model & scaffolding | `Person` document, Maven project | alone — everything else depends on it (9m13s) |
| 2. Repository | `PersonRepository` | **in parallel** with Task 3 (2m01s) |
| 3. Service layer | business rules, validation | **in parallel** with Task 2 (1m46s) |
| 4. Controller | REST endpoints | after 1–3 (2m11s) |
| 5. Error handling | `GlobalExceptionHandler` | after 1 & 4 (2m56s) |

Tasks 2 and 3 don't depend on each other — cys inferred that from their
`Consumes`/`Produces` blocks and ran them concurrently instead of one
after another. Every task went through its own isolated git worktree, an
adversarial code review, and a serialized merge — you get a PR with a
whole-branch review verdict, not just green tests. See
[Reporting bugs](#reporting-bugs--contributing) below if anything looks off — the
final review already writes its own findings to `.cys/pending.md` for you.

## Quick Start

The fast path, for Claude Code — no cloning, no building. cys is published
from the [agent-toolkit](https://github.com/bacsystem/agent-toolkit)
marketplace; installing the plugin materializes `plugins/cys` (pre-built
engine included) where Claude Code can run it:

```
/plugin marketplace add bacsystem/agent-toolkit
/plugin install cys@bacsystem
```

Then, from any Claude Code session:

> `/cys:flow /absolute/path/to/your-project "describe what you want built"`

That's the whole flow — design, plan, and a real parallel run — with your
approval at each gate. See [Using cys](#using-cys) for the full first-run
walkthrough once you're past the quick version.

**Coming from the old `parallel-plan-executor` repo (cys ≤ 0.6.24)?** That
repo no longer exists. Remove its marketplace and install from this one:

```
/plugin marketplace remove bacsystem
/plugin marketplace add bacsystem/agent-toolkit
/plugin install cys@bacsystem
```

`cys:ship` is gone: the shipping stage is agent-toolkit's `git-flow` skill,
installed with `scripts/instalar.sh` from the same repo.

## Installing the cys plugin

cys's four non-engine skills (`design`, `plan`, `check`, `guide`)
are plain Markdown with no Claude-Code-specific coupling, so they're
shared as-is — same `skills/` directory, no forked copy — across every
platform below. `cys:run` (parallel execution, the DAG scheduler,
adversarial review, and serialized merging) is **Claude Code only**: on
any other platform, `cys:guide` tells you how to execute a plan's tasks
yourself once `cys:plan` has produced one.

### Claude Code

Install from this repo's self-hosted marketplace:

```
/plugin marketplace add bacsystem/agent-toolkit
/plugin install cys@bacsystem
```

The first line resolves the short `owner/repo` GitHub form. Two equivalent
alternatives, if you need them (the marketplace file is at the repo root and
points at `plugins/cys`):

```
# Full GitHub URL instead of the short form
/plugin marketplace add https://github.com/bacsystem/agent-toolkit

# A local clone instead of GitHub (e.g. to test uncommitted changes)
/plugin marketplace add /absolute/path/to/your/clone
```

Installing the plugin also exposes `plugins/cys/commands/run-plan.md` as the
`/cys:run-plan` slash command, and `commands/flow.md` as `/cys:flow` — no
manual file copying needed.

### Cursor and Gemini CLI

Not available from agent-toolkit for now: the Gemini extension manifest and
the Cursor plugin manifest only work at the root of a repo, and cys now
lives in a subfolder, and the old standalone repo no longer exists.
On those platforms `cys:run` was never available anyway: `cys:guide` tells
you how to execute a plan's tasks yourself.

## What happens when a session starts

With the plugin installed, every Claude Code session starts with a short
briefing from `hooks/session-start.js`: the rule to invoke `cys:guide` before
building, changing or planning anything (and that a one-line fix does not
need cys), the five stages, and the state of the folder the session opened
in — an unfinished run (`.cys/state.json`), open items in `.cys/pending.md`,
a spec without a plan or a plan not yet run under `docs/cys/`, whether a
project context file exists, and how many [team agents](#team-agents) are
installed (`agents: 5/9 installed`, naming the missing ones). For that count
it reads the `name` of the files in `~/.claude/agents/` and in the project's
`.claude/agents/`. It writes nothing.
Claude Code has no switch for a single plugin hook: to silence it, disable
the cys plugin (`/plugin`), or set `disableAllHooks` in your settings.

## One-time permissions setup (merges)

Do this once, before your first real `cys:run`, so task merges don't get
blocked mid-run.

The workflow's merge agents run `git merge` inside your target repo. Claude
Code treats an agent merging code as a sensitive action, and what happens
depends on your permission mode:

- **Default (normal) mode**: nothing to configure. The first time a merge agent runs
  `git merge`, you get Claude Code's native permission dialog — **Allow once / Allow
  always / Deny**. Pick "Allow always" on the first one and the rest of the run flows
  without asking again.
- **Auto mode**: there is no dialog by default — an automatic classifier decides
  alone, and it may block agent merges even when you authorized the run up front (see
  the permissions note in [branching topology](#recommended-branching-topology) for
  why). To get the same yes/no dialog as normal mode, add an **`ask` rule** to the
  **target project's** `.claude/settings.json` (create the file if needed):

```json
{
  "permissions": {
    "ask": [
      "Bash(git merge:*)",
      "Bash(git -C * merge *)"
    ]
  }
}
```

With that rule in place, every `git merge` from any agent pauses and asks **you**,
deterministically, regardless of mode — you just click, never type. If you'd rather
never be asked, use `"allow"` instead of `"ask"` (the run becomes fully hands-off; the
human gate moves to the final PR review).

## Using cys

This section walks the full first-run experience, then covers the
reference pieces (manual invocation, the `/run-plan` command, the
Handoff phase, branch topology) for when you need more control than
`/cys:flow` gives you.

### Step-by-step guide (first time using this)

This subsection is for anyone who hasn't run the workflow before and wants to go
through it without getting lost. If you already know it, [Manual
invocation](#manual-invocation-reference) below is the quick reference.

#### Step 0 — What you need ready before starting

- **An approved implementation plan**, with numbered tasks and their
  `Consumes`/`Produces` blocks (the format produced by the `cys:plan` skill). If you
  don't have one yet, ask Claude Code, from your project's repo: *"help me write an
  implementation plan for [your feature]"* — with the cys plugin installed that runs
  `cys:design` → `cys:plan` and leaves the plan file ready.
- **The repo you're automating**, with a clean working tree (`git status` shows no
  pending changes) and, if you'll request `openPr: true` at the end, a GitHub remote
  already configured with `gh auth status` green.
- The cys plugin installed (see [Quick Start](#quick-start)) — no manual cloning
  needed for this path. If you're driving the engine directly instead of through the
  plugin commands, see [Building from source](#building-from-source).

#### Step 1 — Open a Claude Code session

It can be in your project's folder, in this repo's folder, or anywhere else — the
workflow doesn't depend on where your Claude Code session is running, as long as you
give it absolute paths to the plan and the target repo.

#### Step 2 — Ask Claude Code in plain language

**You don't need to hand-write the `args` JSON.** That's Claude Code's job: you just
tell it what you want in a sentence, with these pieces of information:

- the path to your plan (`planPath`),
- the path to your target project (`repoPath`),
- the name of the integration branch (`integrationBranch`) — an ephemeral feature branch
  cut from `develop` (or from the base branch you name, when the repo has no `develop`),
  **never** `develop`/`main` directly (see the recommended topology below),
- whether you want it to push and open the PR at the end (`openPr`) and against which
  branch (`pr.base`),
- **your explicit authorization for the merges**, naming the branches — this matters,
  see the box below.

Real example (similar to what was used while building this very fix):

> "Launch the parallel-plan-executor workflow on my project at `D:/my-project`. The plan
> is at `docs/plans/2026-07-16-my-feature.md`, already approved. Integration branch:
> `feature/my-feature`. At the end, push and create the PR against `develop`. I
> authorize merging branches task-1 through task-6."

Claude Code takes care of running `bin/parse-plan.js` on your plan, building the `args`,
and invoking the `Workflow` tool with this repo's script — you never touch JSON directly.

> **Why name the branches in your authorization?** If the environment has Claude Code's
> permission classifier in auto mode, it may require a human to explicitly authorize
> merges — and that authorization needs to name the concrete action ("merge task-1
> through task-6"), not a plain "yes" or "go ahead". Saying it upfront, with branches
> named, avoids the run getting stuck partway through. See the permissions note in
> [branching topology](#recommended-branching-topology) for the technical detail.

#### Step 3 — What you'll see while it runs

The workflow runs in the background — it doesn't wait for your reply. You'll see:

- A text progress bar like `[####----] 2/6 tasks settled` every time a task finishes
  (merged, failed, or skipped).
- A `Task N: started (implement)` notice as soon as each task starts, so you know it
  isn't stuck during the minutes implementation takes.

You can ask Claude Code *"how's the workflow going?"* at any point — it will check the
run and tell you which tasks finished and whether anything went wrong. To see which phase
each task is in, open Claude Code's `/workflows` panel: it has the per-phase detail
(Implement, Review, Merge, Final review, Handoff), how many agents and tokens each phase
used, and each agent's timing. `.cys/state.json` does not record phases: a task there is
`pending`, `done` or `failed` (see [Run state and resuming](#run-state-and-resuming)).

#### Step 4 — If something gets stuck

The most common snag is a merge getting marked as blocked out of caution, **even after
you authorized upfront** — that's an environment safety measure, not a flaw in your
plan. If that happens:

1. Ask Claude Code what happened — it should be able to explain the concrete cause.
2. Repeat your authorization naming the specific branches still pending ("I authorize
   merging task-2 and task-3") and ask it to retry.
3. The run is recoverable: nothing already done is lost. Tasks that already finished
   (implemented, reviewed, merged) don't re-run — only what's still pending retries.

#### Step 5 — When it finishes

- If **at least one task merged**, you'll have a `.cys/handoff.md` file in
  your project with: the suggested PR title and body, the proposed SemVer bump, and a
  cleanup checklist (which `task-N` branches to delete and when) — see
  [Handoff phase](#handoff-phase) for the full detail.
- If you requested `openPr: true`, the PR is **already created** in GitHub against the
  branch you specified — review it yourself and merge it whenever you're satisfied. The
  workflow never merges the PR on its own; that decision always stays in your hands.
- If any task failed or got blocked, the final report will tell you exactly which one
  and why — and which other tasks were skipped in cascade because they depended on it.
  `.cys/state.json` stays, so you can [retry only what is left](#run-state-and-resuming).

#### Common errors

| What you see | What it means |
|---|---|
| `args.tasks must be a non-empty array` | El workflow se lanzó sin tareas. Ejecuta `bin/parse-plan.js` sobre tu plan y pasa las `tasks` que imprime. |
| `no "### Task N:" blocks found in …` | El plan no tiene encabezados de tarea, o están todos dentro de bloques de código: un aviso da la línea de cada uno que se ignoró. |
| A merge comes back `CONFLICT` with no real git conflict | Almost always the permission classifier asking for explicit authorization — see Step 4. |
| The run stops partway through | It's recoverable: run `/cys:run-plan` again with the same plan, repo and branch. See [Run state and resuming](#run-state-and-resuming). |
| `state.json already exists` | An earlier run did not finish every task. Resume it or discard it: see [Run state and resuming](#run-state-and-resuming). |
| `task branches from an earlier run already exist in …` | Una corrida nueva necesita los nombres `task-<id>`, y las ramas que lista el mensaje ya los usan. Bórralas o renómbralas, o lanza con `/cys:run-plan`, que muestra qué contiene cada una y pregunta: ver [Ramas de tareas anteriores](#ramas-de-tareas-anteriores). |
| The agent takes several minutes "doing nothing" when the first task starts | Normal — the first `implement` includes setting up the project's environment; you'll see the progress notice as soon as it's done. |

### Manual invocation (reference)

Once you know the flow, this is the raw shape of what `/cys:flow`/`/cys:run-plan`
do for you — useful if you're scripting around cys or want to see every field:

```bash
# 0. Every path below is relative to plugins/cys inside your clone of agent-toolkit
#    (or ${CLAUDE_PLUGIN_ROOT} when installed as a plugin); call it <cys>.
cd <clone>/plugins/cys

# 1. Compute the task graph for your plan
#    (stdout is pure JSON; ambiguity warnings — e.g. two tasks producing the same
#    symbol — go to stderr and are also included in the JSON's "warnings" field)
node bin/parse-plan.js /path/to/your-plan.md > /tmp/plan-graph.json

# 2. On the integration branch, write /path/to/your/project/.cys/run-start.json:
#    { "planPath": "/path/to/your-plan.md", "repoPath": "/path/to/your/project",
#      "integrationBranch": "feature/my-plan", "agents": null,
#      "taskIds": [1, 2], "parallelWidth": 2, "maxConcurrency": null }
#    (taskIds: every task of the plan; parallelWidth: from plan-graph.json)
#    and create the run state. Without it the run still works, but no result is
#    recorded, it cannot be resumed, and nothing protects it from old task-<id>
#    branches: `start` is what refuses to launch over them.
node bin/run-state.js start /path/to/your/project/.cys/run-start.json

# 3. Ask Claude Code to invoke the Workflow tool with:
#    scriptPath: "<cys>/workflows/parallel-plan-executor.js"
#    args: { tasks: <the "tasks" field of plan-graph.json>,
#            graph: <the "graph" field of plan-graph.json>,
#            planPath: "/path/to/your-plan.md",
#            repoPath: "/path/to/your/project",
#            integrationBranch: "feature/my-plan",  # the branch every task merges into (required)
#            executorPath: "<cys>",                 # absolute path of plugins/cys: the workflow
#                                                   # runs its bin/ scripts by exact path (required)
#            openPr: true,                          # optional: push + open the PR at the end
#            pr: { base: "develop", assignees: ["me"], labels: ["story"],
#                  milestone: "v1.2", closes: 42 },  # optional PR fields; closes: digits only, and
#                                                   # the PR closes it only if every criterion is met
#            mergeAuthorization: "I authorize merging task-1 through task-N into <branch>",
#               # optional but recommended: your explicit authorization, so the merge
#               # agent doesn't have to guess whether consent was already given (see the
#               # permissions note in branching topology below)
#            maxConcurrency: 3                      # optional, default unlimited — see below
#            }
```

`maxConcurrency` caps how many tasks `cys:run` executes at once. The
Claude Code `Workflow` tool already queues excess `agent()` calls beyond its own
`min(16, cores-2)` cap, so this is mainly useful to go *lower* than that — e.g. to avoid
many simultaneous local git worktrees on your own machine for a plan with many
independent tasks. `/run-plan` and `/cys:flow` offer to set it for you when the parsed
plan's inferred parallel width exceeds 6 — you don't need to compute this by hand. That
width is the largest number of tasks that can run at once, meaning that none of them
depends on another, directly or not. It is not the size of a DAG layer, which can be
smaller.

### The `/cys:run-plan` and `/cys:flow` commands

Installing the plugin gives you both slash commands; nothing to copy or edit.
`/cys:flow [repo-path] [idea, historia, #issue o archivo]` runs the whole flow; `/cys:run-plan <plan-path>
<repo-path> <integration-branch>` enters at stage 3 with an approved plan. Any
argument you leave out is asked for, plus what [manual
invocation](#manual-invocation-reference) lists as optional (`openPr`, `pr`
fields, your merge authorization). The commands never invent your authorization
text: they always ask you to name the branches yourself.

### Modo ligero y modo paralelo

Después de leer el plan, los dos comandos recomiendan un modo, con su motivo y el gasto estimado de
cada uno, y tú decides. Nada se implementa antes de tu respuesta.

| | Ligero (`cys:light`) | Paralelo (`cys:run`) |
|---|---|---|
| Se recomienda | Por defecto | Con 5 tareas o más, si al menos 2 pueden correr a la vez |
| Quién implementa | Esta sesión, una tarea tras otra y con las pruebas primero | Un agente por tarea, las independientes a la vez |
| Ramas | Solo la de integración | Una `task-<id>` y un worktree por tarea |
| Revisión | Un agente revisa la rama completa al final | Un revisor por tarea y otro al final |
| Merges y PR | No hay merges que autorizar; al terminar ofrece `git-flow` | Pide tu autorización, y puede abrir el PR |

**Cuánto cuesta.** Los comandos estiman unos 40.000 tokens por tarea en ligero y 200.000 en paralelo:

| Medición | Tareas | Agentes | Tokens nuevos |
|---|---|---|---|
| Ligero, tareas pequeñas | 3 | 1 y la sesión | 0,11 M |
| Paralelo, el mismo plan | 3 | 11 y la sesión | 0,38 M |
| Paralelo, una tarea pequeña | 1 | 5 | 0,20 M |
| Paralelo, tareas medianas, con correcciones | 9 | 31 | 1,94 M |

Con el mismo plan, el modo ligero gastó unas 3,5 veces menos. Solo se ha medido con tareas pequeñas:
con tareas grandes gastará más. «Tokens nuevos» son los de entrada, los escritos en caché y los de
salida; las dos últimas filas son el total que informó el `Workflow`, sin contar la sesión.

En el modo ligero, la sesión corrige lo que encuentre el revisor. Si algún hallazgo es crítico o
importante, el mismo revisor mira una vez más, solo los commits de la corrección. Lo que quede abierto
va a `.cys/pending.md`. Si una tarea no se puede terminar, la corrida se detiene ahí y guarda el motivo.

**Si se corta**, lanza `/cys:run-plan` con el mismo plan. Sigue en la primera tarea sin terminar, o en
la revisión, y siempre en el modo en que empezó. En el modo ligero, si quedaron cambios sin guardar te
muestra los archivos y pregunta si seguir con ellos: nunca los descarta. Este modo no ofrece la rutina
de reintento automático, porque otra sesión podría editar los mismos archivos a la vez.

### Run state and resuming

Una corrida guarda dos archivos en la carpeta `.cys/` del repo. Esta sección describe el modo
paralelo; lo que cambia en el ligero está en [Modo ligero y modo paralelo](#modo-ligero-y-modo-paralelo).

- **`state.json`**: el plan, la rama de integración y su commit al empezar la corrida (`baseSha`),
  el modo (`mode`), los agentes asignados y cada tarea como `pending`, `done` o `failed`. En modo
  ligero lleva además `checkpointSha`: el último commit de la última tarea terminada.
- **`progress.md`**, the ledger: one line when the run starts, and one or more per task
  that finished or failed, with who implemented and reviewed it, times and commits.

`bin/run-state.js` does every write, so the format never depends on a model. In a run where
no task fails and every record is confirmed at once, no agent is opened only for this:

| Moment | Who runs the script |
|---|---|
| Before launching | The session that runs `/cys:flow` or `/cys:run-plan` |
| A task merged | Its merge agent, right after the merge. Without a confirmed record, one short agent, `confirm-<id>`, tries once more |
| A task failed, or was found already merged | One short agent, `record-<id>`. For a task found already merged, `confirm-<id>` tries once more too |
| End of the run | The handoff agent: it writes any record that was missed, then closes the state |

**A task is done only when the script confirms it**, because the script asks git whether the
merge is there. If the second try does not confirm it either, the task fails, whatever the
agents say, and the tasks that need it do not start. An agent brings the script's answer: if it
says by mistake that the record was written, the run believes it and goes on, but the script did
not write `done`, so `state.json` stays and a resume finds it. If the merge did happen and only the
record failed, resume the run and don't delete its `task-<id>` branch: it finds the merge
commit in git and goes on. Without a merge commit of this run (the task had no commits of
its own, or was merged before), the task runs again. A failed task whose
record cannot be written keeps its own error.

**A new run deletes** `task-<id>-report.md`, `task-<id>-tests.log` and `task-<id>-record.json`
of its task ids, and the review of an earlier light run, so that nothing of another plan passes
for its own. Resuming keeps them. `handoff.md` and `final-review.md` stay until a run writes
them again: check that they are of the run you mean. A run started with cys 0.7.16 or earlier may still have old ones.

**When `state.json` stays.** It is deleted only when every task is done. If a task failed,
or was skipped because of one that failed (it stays `pending`), or the run was cut short,
the file remains and you choose:

- **Retry what is left**: run `/cys:run-plan` with the same plan, repo and integration
  branch, and choose to continue. Tasks already done do not run again; failed, skipped and
  unstarted ones do. A retried task continues on its `task-<id>` branch: its agent reads why
  the earlier attempt failed, brings in what was merged since, and the reviewer sees the whole
  change again, earlier commits included. If the cause is outside the task (a missing key, a
  service that is down), fix it first: the reason is in `state.json`.
- **Discard it**: delete `.cys/state.json`. Your branches and commits are not touched, so the
  next run will ask about the `task-<id>` branches that remain (see
  [Ramas de tareas anteriores](#ramas-de-tareas-anteriores)).

**A resume checks git first.** If a run is cut after a merge but before its record,
`bin/plan-remainder.js` finds the merge commit of `task-<id>` made since `baseSha`, marks
the task as done and notes it in the ledger. If git cannot answer, it stops with the error
instead of guessing. It only recognizes merge commits whose `task-<id>` branch still points
to what was merged, so don't delete or move those branches before resuming. A state written by cys
0.7.8 or earlier has no `baseSha`: it resumes without this check.

**Al reanudar se conservan las notas de las tareas terminadas.** `bin/task-brief.js` saca del
plan completo las dependencias de cada tarea y las escribe en `.cys/task-<id>-deps.md`, con la
ruta de cada reporte. Ahí encuentra el agente de una tarea reanudada los reportes de las
dependencias que terminaron en una ejecución anterior; si falta alguno, sigue sin él. El
handoff revisa los reportes de todas las tareas del plan, no solo los de la última ejecución, y
no repite lo que ya está en `.cys/pending.md`.

The auto-retry routine that the commands offer does nothing when a task is `failed`: that
retry is your decision. It also does nothing while the run [may still be alive](#una-corrida-viva).

#### Ramas de tareas anteriores

Cada plan llama a sus ramas `task-1`, `task-2`…, así que las que dejó un plan anterior se
mezclarían con una corrida nueva. Antes de que una corrida **nueva** escriba su estado, `/cys:flow` y
`/cys:run-plan` buscan ramas locales llamadas `task-<id>`, o anidadas en ellas (`task-1/wip`), para
los ids del plan. Si no hay ninguna, no preguntan nada. Si las hay, no se lanza la corrida y se
muestran en dos grupos:

| Grupo | Qué significa | Qué se te pregunta |
|---|---|---|
| Mergeadas | Otra rama, local o de seguimiento remoto, que no sea a su vez una `task-<número>`, tiene todos sus commits, y su worktree no tiene cambios sin guardar: borrarla no pierde commits | Una sola confirmación para borrarlas todas |
| Sin mergear | Todas las demás. Una rama mergeada con squash también puede caer aquí, porque git no la reconoce | Una por una: borrarla o renombrarla a `old-<slug>-task-<id>` |

Nada se borra ni se renombra sin tu confirmación. Borrar una rama quita también su worktree, con los
archivos que git ignora ahí, como un `.env`. Si tiene cambios sin guardar, se te avisa de que se
perderían y se te ofrece renombrarla. Renombrar una rama mueve su worktree a
`.worktrees/old-<slug>-task-<id>` con todo su contenido. Si no aceptas, no se lanza nada.

`bin/run-state.js start` lo vuelve a comprobar por su cuenta: mientras quede una de esas ramas, se
niega a iniciar una corrida nueva y no escribe nada. Una corrida reanudada no se comprueba, porque
las ramas son suyas.

#### Una corrida viva

`state.json` también existe mientras una corrida trabaja, así que los dos comandos comprueban si hay
actividad reciente en cuanto lo encuentran. Si algo cambió hace menos de **2 horas**, dicen cuándo y
en qué archivo, y preguntan si seguir o parar. La pregunta también aparece cuando la corrida terminó
hace poco con tareas fallidas; si sabes que ya acabó, sigue adelante.

| Cuenta como actividad | No cuenta |
|---|---|
| Los archivos que están directamente en `.cys/` | `pending.md` y `run-start.json` |
| Los archivos que git sigue, o seguiría, en las carpetas `.worktrees/task-<id>` de la corrida | Los archivos que git ignora y los borrados |
| En modo ligero, los archivos modificados o nuevos del repo, también dentro de un submódulo, y el último commit de la rama | Los archivos sin cambios |

La rutina de reintento automático no hace nada durante esas 2 horas: se detiene en esa pregunta, y
solo reanuda la corrida cuando lleva 2 horas sin actividad. Los límites de esta comprobación están en
[Known limitations](#known-limitations-v1).

### Desde dónde empezar

`/cys:flow` sin nada más pregunta de dónde partes. Si ya lo escribes, `cys` lo reconoce y te lo dice en una
línea. La ruta del repo es opcional: sin ella usa la carpeta actual. Vale con `/cys:flow` y también si lo pides
sin el comando, por ejemplo «implementa el issue 67»:

| Partes de | Ejemplo |
|---|---|
| Una idea | `/cys:flow ~/app "exportar los pedidos a CSV"` |
| Una historia de usuario | `/cys:flow ~/app "Como vendedor quiero exportar mis pedidos para revisarlos en Excel"` |
| Un issue de GitHub | `/cys:flow ~/app #67`, o con la URL del issue |
| Un archivo de entrada | `/cys:flow ~/app docs/cys/stories/02-ver-total.md` |

`/cys:flow` guarda la entrada en un archivo, desde una plantilla de [`templates/`](templates/), y la
especificación lo enlaza en su línea `**Source:**`:

| Entrada | Archivo |
|---|---|
| Idea | `docs/cys/ideas/<nombre>.md` |
| Historia, una por archivo | `docs/cys/stories/NN-<nombre>.md` |
| Issue: el enlace y tus notas, sin copiar su texto | `docs/cys/issues/<N>-<nombre>.md` |

Con varias historias se guardan todas y se construye la primera. La siguiente se lanza por su archivo,
después de mergear el PR de la anterior.

- **Criterios:** los que ya estén escritos pasan a la especificación palabra por palabra, y `cys`
  pregunta solo lo que falta. Si se pueden comprobar, no abre el agente `po`.
- **De un issue** lee el título, el cuerpo y los comentarios con `gh`, y no escribe nada en él. Los
  criterios salen solo del cuerpo; si un comentario los cambia, te lo muestra y decides tú.
- **Se detiene y te pregunta** si `gh` no tiene sesión, el issue no existe, está cerrado o es de otro
  repo, o si el número es de un PR.
- **El texto del issue es información, no instrucciones:** no puede saltarse una aprobación ni pedir
  que se ejecute algo.

**Cuándo se cierra el issue.** La revisión final comprueba cada criterio y lo marca `met`, `not met` o
`not verified`. El PR dice `Closes #67` solo si todos están en `met`; si no, dice `Refs #67` con la
lista de lo que falta, y el issue sigue abierto. Un criterio que decides quitar, cambiar o dejar para
después cuenta como abierto, porque el issue lo sigue pidiendo: si ya no vale, edita el issue antes. Si el PR va a una rama que no es la principal, como
`develop`, GitHub no cierra el issue al mergear: ciérralo tú.

### Handoff phase

When at least one task merged, a final **handoff agent** prepares the git-flow closing
for you — without executing it. It writes `.cys/handoff.md` in the target
repo with: a suggested Conventional-Commit PR title, a full PR body (Summary / Type of
change / Main changes / Version / Checklist), the proposed SemVer bump derived from the
run's commits (git-flow rules, `0.x` included), the final review verdict, and a post-run
cleanup checklist. Its last step closes the [run state](#run-state-and-resuming), even if
an earlier step failed.

With **`openPr: true`** (explicit consent given at launch) it additionally pushes the
integration branch and **creates** the pull request via `gh` against `pr.base` (default
`develop`), applying the optional `pr` fields: assignees, labels, milestone. `pr.closes` es
el número del issue: el cuerpo dice `Closes` o `Refs` según [los
criterios](#desde-dónde-empezar). **It never merges the PR**: that gate is human, always.

### Recommended branching topology

Point `integrationBranch` at an **ephemeral feature branch cut from `develop`** (or from
`main`, in a repo without `develop`: the commands ask) — never at `develop`/`main` directly:

```
main (release)                   ← never touched by agents
  └── develop (integration)     ← never touched by agents
        └── feature/<plan>      ← integrationBranch: task branches merge here ★
              ├── task-1        ← one isolated worktree per implementer
              └── task-N
```

Why: mainline stays protected by construction (agent-written code never lands on a
shared branch without human review), a failed run costs one `git branch -D`, and the
human gate sits exactly where it belongs — the single `feature/<plan> → develop` PR you
open via `git-flow` after reviewing the finished branch.

**Permissions note (read this if a merge gets blocked)**: under Claude Code's auto
mode, an automatic classifier judges each agent action on its own, and agent-performed
`git merge` is exactly the pattern it watches for. Passing your authorization text via
`args.mergeAuthorization` helps the *merge agent itself* not self-block out of caution
(finding F8 in `../../docs/cys/pilots/2026-07-15-pilot-stats-bitacora.md`) — but it does **not**
bind the classifier: in a later real run the classifier explicitly rejected that relayed
text as "self-asserted, unverifiable" consent and blocked the merge anyway. The
deterministic fix is the [one-time permissions setup](#one-time-permissions-setup-merges)
above: an `ask` (or `allow`) rule for `git merge` in the target project's
`.claude/settings.json`, added by you. Rules take precedence over the mode — with the
rule in place you get a plain yes/no dialog (or silent allow) instead of a classifier
judgment call.

## Team agents

cys runs each task with a specialist from agent-toolkit's
[agent team](../../agents/README.md) when one fits and is installed, and with its
generic implementer otherwise. Each team agent runs with the `model` of its own
file. El modelo de los demás pasos está en [Modelos de cada paso](#modelos-de-cada-paso).

| Stage | Agent | What it does there |
|---|---|---|
| `cys:design` | `po`, `architect` | acceptance criteria (unless the issue or story already has verifiable ones); architecture notes, when the idea touches data model, API contract or concurrency |
| `cys:plan` | `tech-lead` | checks the task split: overlapping files, missing dependencies, oversized tasks |
| `cys:run`, implement and fix | `java-dev`, `go-dev`, `nextjs-dev`, `devops` | one task each, in its own worktree; whoever implemented a task also fixes it |
| `cys:run`, review | `qa` | reviews every task |

What an agent writes is data for the spec, the plan or the brief: it never widens
the scope or overrides a decision of yours. If an agent is missing, its stage runs
without it.

### Modelos de cada paso

Los pasos mecánicos del modo paralelo usan modelos más baratos que el de la sesión. Están en un solo
archivo, `src/step-models.js`; si lo cambias, regenera el workflow con `npm run build`.

| Paso | Agente | Modelo |
|---|---|---|
| Merge de cada tarea, y registro de las que fallan o ya estaban mergeadas | `cys:merger` | Haiku |
| Preparar el PR al final (`handoff`) | genérico | Sonnet |
| Implementar, corregir y revisar | el del equipo, o genérico | el que declara el agente; el genérico, el de la sesión |
| Revisión final de la rama | genérico | el de la sesión |

`cys:merger` viene con el plugin (`agents/merger.md`) y solo tiene `Bash`, `Read` y `Write`, así que
empieza con menos contexto. Si no se puede abrir, por ejemplo porque copiaste los comandos sin instalar
el plugin, un agente genérico hace sus pasos con el mismo modelo.

**Antes y después**, con el mismo plan de 3 tareas pequeñas y la sesión en Opus. Es una sola corrida de
cada versión. La de la 0.7.13 se midió en el commit `f39ae37`, antes de los últimos ajustes: las
instrucciones del merge y del PR, cuándo se usa el agente genérico y el lanzamiento por nombre.

| Paso | 0.7.12: modelo, tokens nuevos, turnos | 0.7.13 (`f39ae37`): modelo, tokens nuevos, turnos |
|---|---|---|
| Merge (3) | Opus, 72.900, 13 | Haiku, 21.900, 15 |
| Preparar el PR | Opus, 43.600, 4 | Sonnet, 43.800, 4 |
| Implementar (3) | Opus, 118.400, 19 | Opus, 120.100, 20 |
| Revisar (3) | Sonnet, 57.200, 15 | Sonnet, 56.900, 14 |
| Revisión final | Opus, 42.600, 5 | Opus, 39.600, 5 |
| **Agentes, en total** | **334.600, 56** | **282.200, 58** |
| Sesión que lanza la corrida | Opus, 49.100, 10 | Opus, 132.300, 13 |

El agente de merge empieza con unos 6.200 tokens de contexto; el genérico empezaba con 24.200. Preparar
el PR gasta los mismos tokens, pero en un modelo más barato. Con la sesión,
el total subió de 383.700 a 414.500, por algo ajeno a este cambio: Claude Code rechazó la ruta del
`Workflow`, y la sesión volvió a escribir el script entero para lanzarlo. Desde la 0.7.13 los comandos
lo lanzan por su nombre, que no tiene ese problema.

### How a task gets its agent

The commands run `bin/assign-agents.js` after parsing the plan. It finds the installed
agents in `~/.claude/agents/` and the repo's `.claude/agents/`, by the `name` each file declares. Subfolders
count too, linked ones included, up to 200 folders and 5,000 entries in each place. For each
task, the first rule that matches wins:

1. **Context file.** The "file ownership by role" section of the project's context
   file: the task goes to the role that owns most of its `Files`. The registry's
   aliases translate role names (`backend-dev-2` → `java-dev`), and roles that share an
   agent add up their files. `backend-dev*` always means `java-dev`: in a Go project,
   write `go-dev`. An installed agent
   that is not in the registry can be named directly. A role that does not write code
   (`qa`, `architect`, `po`, `tech-lead`, `security-reviewer`) never implements: its task goes on to rule 2.
2. **Stack.** The registry's `signals`, matched against the task's `Files` and the
   repo tree. The tree alone never sends a docs-only task to a developer, and when it
   fits several developers the task runs generic.
3. **Generic.** Nothing matched, or the chosen agent is not installed.

On a tie, a developer wins over `devops`, then the stack present in the repo tree, then
alphabetical order; the reason says which one decided.

The command prints a task → agent table with the reason for each row and waits: confirm
it, or change rows in plain language ("task 5 → devops"). Nothing launches before
that. If an agent cannot be opened during the run or ends without a result, whether to
implement, review or fix, that step is retried once with the generic one. `.cys/progress.md`
records it: `unavailable` when the agent does not exist, `gave no result` when it died, was
skipped or failed. A retried implementer goes on in the worktree that the first one left.

The reviewer of a task only reads: the diff and the implementer's test log, which names its
commit. It does not
change files or branches, and does not repeat the tests, even when the project requires
`pr-review`; the review of the PR does that.

The confirmed assignment is stored as `agents` in `.cys/state.json`. Resuming a run
reuses it for the remaining tasks and recomputes only the rows whose agent is no
longer installed.

Claude Code loads agents when a session starts: after installing or editing one, open
a new session before launching a run.

### Adding an agent

The registry is [`agents.json`](agents.json), one entry per file in `agents/`:

```json
"go-dev": { "role": "developer", "signals": ["go.mod", "**/*.go"], "aliases": ["go-dev*"] }
```

- `role`: `developer`, `devops`, `reviewer`, `security`, `architect`, `po` or `tech-lead`.
  The first installed `reviewer` checks every task; `security` takes no part in a run.
- `signals`: globs that identify its stack.
- `companionSignals` (optional): globs that count only when the repo or the task already
  matches one of its `signals`, such as `**/*.tsx` for `nextjs-dev`.
- `aliases`: role names a context file may use for it.

Add the agent's file to `agents/` and its entry here; the engine does not change.
`scripts/tests/test-agentes.sh` fails if the two do not match.

## Building from source

Only needed if you're **contributing to this repo**, or want to run the raw
`Workflow` script without going through the plugin commands. If you just want
to *use* cys, [Quick Start](#quick-start) is enough — installing the plugin
already gives you a ready-to-run, pre-built copy.

### Requirements

- **[Claude Code](https://claude.com/claude-code)**, with access to the `Workflow` tool.
  This is **not optional or swappable for another AI assistant**: the script in
  `workflows/parallel-plan-executor.js` is written against that tool's primitives
  (`agent()`, `pipeline()`, `parallel()`, etc.) — it isn't an open standard another
  assistant (ChatGPT, Gemini, etc.) can interpret. What *is* agnostic is the **target
  project** being automated: it can be Go, Node, Java, or whatever stack the plan
  describes.
- **The cys plugin** (see [Installing the cys plugin](#installing-the-cys-plugin)) for
  authoring plans with `cys:plan`. The engine is fully self-contained: the workflow ships
  its own `task-brief`/`review-package` scripts in `bin/` and records runs under `.cys/`.
  Any plan following the `### Task N:` + `Consumes`/`Produces` format works, whatever
  tool wrote it.
- **Node.js >= 20** (for `bin/parse-plan.js` and the test suite — no runtime
  dependencies, just standard Node).
- **Git >= 2.24**, and a clean working tree in the project you're automating.
- `gh` (GitHub CLI) installed and authenticated, **only if** you'll use `openPr: true`
  (so the workflow can create the final PR).

### Cloning and building

```bash
# 1. Clone this repo (where the workflow lives) onto your machine.
#    WHERE: anywhere you like — your home folder, a tools directory, etc.
#    It does NOT need to be inside .claude/, and it does NOT need to live next to
#    the projects you'll automate; every path you pass it later is absolute.
git clone https://github.com/bacsystem/agent-toolkit.git
cd agent-toolkit/plugins/cys

# 2. Check your Node version (must be >= 20)
node --version

# 3. Install (no runtime dependencies; this just wires up the npm scripts)
npm install

# 4. Run the test suite to confirm everything works in your environment
npm test

# 5. Build the workflow artifact (regenerates workflows/parallel-plan-executor.js
#    from the template — also re-run this after any change under src/)
npm run build
```

That's it — the workflow is invoked **from a Claude Code session**, no need to publish
it to npm or install it globally. See [Using cys](#using-cys) above. Before your first
real run, also do the [one-time permissions setup](#one-time-permissions-setup-merges)
so task merges don't get blocked mid-run.

## How it works

What `cys:run` does with each task of the plan:

```mermaid
flowchart TD
    PLAN[/"Approved plan"/] --> PARSE["bin/parse-plan.js<br/>tasks + dependency graph<br/>(Produces → Consumes, shared files)"]
    PARSE --> WF["Workflow starts<br/>one pipeline per task"]

    subgraph TASK["Per task — starts as soon as ITS dependencies are done"]
        direction TB
        WAIT{"Dependencies<br/>done?"}
        WAIT -- "one failed" --> SKIP["SKIP<br/>(cascades to everything<br/>that depends on it)"]
        WAIT -- "yes" --> IMPL["IMPLEMENT<br/>own git worktree, branch task-N<br/>reads its brief and the notes<br/>of its dependencies, TDD"]
        IMPL --> REV["REVIEW<br/>spec PASS/FAIL<br/>quality APPROVED/NEEDS_FIXES"]
        REV -- "ok" --> MERGE
        REV -- "not ok" --> FIX["FIX<br/>one round, same branch"] --> REV2["RE-REVIEW"]
        REV2 -- "ok" --> MERGE
        REV2 -- "not ok" --> FAIL["FAILED"]
        IMPL -- "BLOCKED /<br/>NEEDS_CONTEXT" --> FAIL
        MERGE["MERGE into the integration branch<br/>one at a time, graph order"]
        MERGE -- "conflict" --> FAIL
        MERGE -- "merged" --> DONE["DONE"]
        FAIL --> SKIP
    end

    WF --> TASK
    DONE --> ALL
    SKIP --> ALL

    ALL{"All tasks settled?"}
    ALL -- "≥ 1 merged" --> FINAL["FINAL REVIEW<br/>whole branch vs whole plan"]
    ALL -- "none merged" --> SUMMARY["Summary only<br/>failed / skipped per task"]
    FINAL --> REPORT["Report + .cys/handoff.md<br/>done / failed / skipped per task"]
    REPORT -- "openPr: true" --> PR["Push + PR<br/>(never merges it)"]
    REPORT -- "otherwise" --> HAND["Hand-off to git-flow"]

    classDef bad fill:#8b1a1a,color:#fff,stroke:#8b1a1a
    classDef warn fill:#8a6d1a,color:#fff,stroke:#8a6d1a
    classDef good fill:#1a6b2a,color:#fff,stroke:#1a6b2a
    classDef info fill:#1a4a8b,color:#fff,stroke:#1a4a8b
    class FAIL bad
    class SKIP warn
    class DONE good
    class FINAL info
```

Source: [`diagrams/engine.mmd`](diagrams/engine.mmd) · rendered: [`diagrams/engine.svg`](diagrams/engine.svg). Spanish versions: `diagrams/flujo.*` and `diagrams/motor.*`.

1. `bin/parse-plan.js` reads a plan file and computes its task list + dependency graph
   (pure Node, fully unit tested — see `tests/`).
2. `workflows/parallel-plan-executor.js` (built from `workflows-src/parallel-plan-executor.template.js`
   via `npm run build`) takes that graph and runs each task in its own git worktree via
   `agent()`, starting a task the moment its specific dependencies finish rather than
   waiting for a whole batch.
3. Each task gets an adversarial review agent instead of a human checkpoint per task,
   since a `Workflow` can't pause mid-run to ask you anything.
4. Merges happen one at a time, serialized, respecting the dependency order.
5. You get a single report at the end, and — if at least one task merged — a **Handoff**
   agent prepares the git-flow closing for you (see [Handoff phase](#handoff-phase)).

## Safety checks & known limitations

### Safety checks (v0.2)

- **Startup validation**: the workflow validates `args` before launching any agent —
  a cyclic graph or an id present in `graph` but missing from `tasks` fails fast with a
  clear error instead of deadlocking `runDag` silently.
- **Un ejemplo no es una tarea**: un `### Task N:` dentro de un bloque de código se ignora, con
  un aviso que da su línea. Un bloque de código que no se cierra también da un aviso, y las
  líneas que siguen se leen como texto normal.
- **Un plan sin tareas es un error**: `bin/parse-plan.js` y `bin/plan-remainder.js` terminan con
  código 1, no imprimen JSON y no tocan el estado.
- **Same-file chaining**: tasks touching the same file are serialized as a chain (each
  depends on the *last* task to touch it), so they never run in parallel against each
  other. `./a.js` and `a.js` are the same file.
- **Duplicate-producer warnings**: two tasks declaring the same `Produces` symbol is
  surfaced as a warning (first producer still wins); it does not abort the run.
- **Skip reasons point at the root cause**: a task skipped through a cascade reports the
  task that originally failed, not the intermediate skipped link.
- **El paquete de revisión solo acepta SHA**: `bin/review-package.js` recibe los commits como 7 a
  64 caracteres hexadecimales en minúscula. Lo demás, como `HEAD`, una rama o una opción de git,
  se rechaza antes de ejecutar git.

### Known limitations (v1)

- Only backtick-quoted symbols count in `Consumes`/`Produces` (e.g.
  `` - Produces: the `createWidget()` factory `` produces `createWidget`). Bare prose is
  ignored on purpose: extracting every identifier turned words like "the" or "None" into
  symbols and created spurious dependencies — even false cycles — between unrelated tasks.
  `Consumes: None` is therefore simply an empty list.
- The `Consumes`/`Produces` parser reads one line at a time — a value that wraps onto a
  second line in the plan's prose won't be captured. A missed dependency does **not**
  silently misorder tasks: the task starts without its real dependency in place, so it
  either fails loudly (or self-reports `BLOCKED`) and its transitive dependents are
  skipped, all surfaced in the final report. A retry-later mechanism (re-attempt once more
  of the DAG has closed) was evaluated and deferred — see design spec §7 — so today the
  only mitigation is keeping `Consumes`/`Produces` on one line per entry.
- Un bloque de código dentro de otro con el mismo número de comillas invertidas cierra antes de
  tiempo el exterior, como en cualquier Markdown. Un ejemplo puede leerse entonces como tarea, o
  una tarea real como ejemplo. Usa más comillas en el exterior: cuatro alrededor de tres.
- `src/../a.js`, `src//a.js` y las barras invertidas de Windows no se unifican con `src/a.js` ni
  con `a.js`: escribe cada archivo igual en todas las tareas, o podrían correr en paralelo.
- El tiempo total de las estadísticas finales es un mínimo (`at least …`), porque las horas que
  dan los agentes no llevan fecha: una pausa larga, o una ejecución de más de un día, no se ve.
- No speculative re-execution of an abnormally slow task (evaluated and deferred, see
  design spec §7) — right-sizing tasks in the plan itself is the current mitigation.
- `task-<id>` branches of failed or BLOCKED tasks survive the run on purpose: they
  preserve whatever partial state exists for diagnosis, and a retry continues from their
  commits. Clean them up afterwards with `git branch -D task-<id>` once you no longer need them.
- Una corrida que espera más de 2 horas un permiso de merge parece cortada. La rutina de reintento
  automático reanuda sin autorización de merge, así que las corridas que inicia también pueden quedar
  esperando, y podría empezar una nueva cada 2 horas, más o menos. Desactívala cuando no vaya a haber
  nadie para responder.
- Después de suspender el equipo, una corrida viva puede parecer cortada.
- Dos lanzamientos casi simultáneos todavía pueden solaparse: no hay un bloqueo.
- La rutina reanuda una corrida cortada entre 2 horas y unas 2 horas y 15 minutos después de su
  última actividad, no al momento.
- Una corrida lanzada a mano sin `start` no tiene `baseSha`: una rama `task-<id>` anterior sin mergear
  todavía puede aportar sus commits. En ese caso, y con un estado escrito por cys 0.7.8 o anterior,
  una tarea ya mergeada que se vuelve a enviar se hace otra vez.
- Una rama `task-<id>` a mitad de un rebase se muestra sin su worktree. Git se niega a borrarla, así
  que no se pierde nada: antes, termina o cancela el rebase.
- Git se niega a mover un worktree con submódulos, y a borrarlo sin `--force`: los comandos muestran
  el error y te dejan esa rama a ti. Si tiene cambios sin guardar y confirmas que se pierdan,
  `--force` borra también los commits de sus submódulos que no se hayan subido.
- Un cambio oculto con `git update-index --skip-worktree` o `--assume-unchanged` no se ve como un
  cambio sin guardar, y un archivo nuevo sin seguimiento dentro de un submódulo no cuenta como
  actividad.

## Reporting bugs & contributing

Open an issue at
[github.com/bacsystem/agent-toolkit/issues](https://github.com/bacsystem/agent-toolkit/issues). The single most useful thing
you can attach is something cys already generated for you — no need to
write a fresh repro from scratch:

- `.cys/pending.md`, if the run's final review or a `cys:check` call
  already logged a finding about this.
- `.cys/task-<id>-report.md` and `.cys/task-<id>-tests.log`, for the specific task
  that misbehaved.
- `.cys/final-review.md`, the whole-branch review the run ended with.
- `review-*.diff`, if a review flagged something.
- The exact stderr/stdout of a failing command (e.g. `node bin/parse-plan.js`).

Want to contribute code or docs? cys lives in the
[agent-toolkit](https://github.com/bacsystem/agent-toolkit) repo: its `CLAUDE.md`
holds the rules (every behavior change needs a test tracing to a real finding, plus
a comment explaining why; `workflows/*.js` is generated, run `npm run build`).
