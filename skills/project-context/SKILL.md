---
name: project-context
description: Use when setting up a project to work with the agent team (tech-lead, architect, po, qa, devops and the developers), when a project has no context file (CLAUDE.md, AGENTS.md or GEMINI.md) or a thin one, or when an agent stops to ask for project data that file should hold — "prepara el proyecto para los agentes", "crea el CLAUDE.md", "set up the context file", "what is missing in CLAUDE.md". Inspects the repository, fills in what it can deduce, asks the owner only what it cannot, and writes the file after showing it.
---

# project-context

## Overview

Every agent of the team starts from the project's context file (`CLAUDE.md`,
`AGENTS.md` or `GEMINI.md`). `agents/README.md` lists what that file must say.
When a point is missing, each agent stops to ask, or worse, guesses.

This skill writes or completes that file. **Principle:** deduce from the
repository, ask the owner the rest, invent nothing. A gap marked as pending is
better than a plausible guess that eight agents will then trust.

## When to Use

- A project starts using the agent team.
- The context file is missing, or covers only part of the contract.
- An agent reported that a project fact is missing.

Skip when the owner only wants one line changed: edit the file directly.

## Which file

- A context file already exists: complete that one. If there are several real
  files (not links to each other), ask which one is the source before writing.
- None exists: create the one the current assistant loads (`CLAUDE.md` in Claude
  Code, `GEMINI.md` in Gemini / Antigravity) and offer a link so the other one
  reads the same file. The link is the name that does not exist yet and points to
  the file just created: `ln -s CLAUDE.md GEMINI.md` after creating `CLAUDE.md`,
  `ln -s GEMINI.md CLAUDE.md` after creating `GEMINI.md`. On Windows a link may need
  extra permissions: say so instead of failing silently.

## The points, and where each comes from

| # | Point | Deduce from | Ask the owner |
|---|---|---|---|
| 1 | Product, users and roles | README, role names in the code | What it is for and who uses it, when the README does not say |
| 2 | Stack and commands: languages and frameworks with their versions; build, full suite, lint, typecheck, each with its success signal; which tests are expensive and when they run | `package.json` scripts, `Makefile`, Gradle/Maven files, `go.mod`, CI workflows | Which tests are too slow to run every time |
| 3 | Architecture: modules, dependency rules and the test that checks them; critical flows, with their intentional locks or transactions | Folder layout, build modules, architecture tests | Flows that must not be touched without understanding them |
| 3b | Load and deployment: target load, number of instances, balancer or proxy, load-test tool and where the load tests live | Deploy files, compose or orchestrator manifests | Target load (concurrent users, requests per second, p95). Never deduced |
| 4 | File ownership by role | Folder layout, `CODEOWNERS` | Which role owns each folder and the shared configuration |
| 5 | Branches and pull requests: base branch, protected branches, merge method, whether stacked PRs are used, when issues close | `git branch -r`, `gh repo view`, branch protection, recent merged PRs | Anything the repository settings do not show |
| 6 | Migrations: tool, folder, who reserves the numbers | Migration folders, build dependencies | Who reserves the numbers |
| 7 | Docs and ADRs: where they live, whether they are versioned | `docs/`, ADR folders | — |
| 8 | Secrets: **names** of the variables never published; rotation procedure of the ones that encrypt data | `.env.example`, config files, CI secret names | Rotation procedure |
| 9 | Publication: whether the repo is public, what must stay out of issues and PRs | `gh repo view --json visibility` | What counts as private (clients, data) |
| 10 | Project memory (optional): where it is consulted and how each session is recorded | The existing context file | Only if the owner uses one |

A point that does not apply is written down as such ("Migraciones: no aplica"),
never left out: an absent point reads as forgotten.

## Workflow

1. **Check what is there.** From the project root, run
   `bash <this-skill-folder>/scripts/check.sh <context-file>`. Without an
   argument it checks only the first of `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`:
   when several real files exist, run it on each. It lists the points with no mention (`MISSING`) and the lines
   still marked pending (`PENDING`). Exit 0 complete, 1 something missing or
   pending, 2 no context file. It only looks for words, so read the file too:
   a point it finds may be vague or out of date, and a `MISSING` point may be
   covered in other words. In that case say so in the report; do not reword the
   owner's text to satisfy the script.
2. **Inspect the repository** for the missing points, using the table. Run the
   read-only lookups in parallel. Check a command before writing it: a script
   that exists in `package.json` is a fact; "probably `npm test`" is not.
3. **Ask the owner what is left**, one question at a time, in plain words, with
   what you found so far. If they do not know yet, do not press: the point goes
   in as `PENDIENTE: <what is needed and who knows>` (`PENDING:` in a file
   written in English). The capitals and the colon are what the script finds.
4. **Show the result before writing.** For a new file, the whole file. For an
   existing one, only the additions, each under the section where it will go.
   Say for each fact whether it was deduced (and from where) or answered by the
   owner. Write after their OK.
5. **Check again**, naming the file that was written (`check.sh <that-file>`),
   and report in a few lines: points covered,
   points pending and who has to answer them.

## Rules

- **Never write a secret's value.** Only the variable names. If the inspection
  shows a real value in a tracked file, stop and tell the owner: that is a leak
  to fix, not something to document.
- **Add, do not rewrite.** The owner's existing text stays as it is. The one
  exception is a pending line this skill wrote: when the owner answers, replace
  it with the answer. A fact that
  contradicts the repository is reported to the owner, not silently replaced.
- **No decisions.** This skill records how the project works today. It does not
  choose an architecture, a branch model or a load target: those belong to the
  owner and the `architect`.
- **No code changes.** The only file it writes is the context file (and the
  optional link).
- **Keep it short.** Agents reload this file on every turn. One line per fact,
  commands in code, and links to longer docs instead of copying them.
- **Follow the file's language.** An existing file keeps its language; a new one
  uses the language the owner writes in.
- **Public repositories:** no client names, personal data or internal URLs in
  the file. If point 9 says the repo is public, check the draft against it.

## Common Mistakes

| Mistake | Instead |
|---|---|
| Filling the load target with a "reasonable" number | It is never deduced: ask, or mark it `PENDIENTE` |
| Writing a command that was not checked | Confirm it exists in the build file or the CI |
| Taking exit 0 of the script as "the file is good" | It only found the words; read the file |
| Dropping a point because the project has no database, no deploy, no ADRs | Write that it does not apply |
| Asking the owner ten questions at once | Deduce first, then one question at a time |
| A pending mark quoted on purpose keeps the check at exit 1 | Put it in a code block, or add `<!-- project-context: ignore -->` to that line |
| Rewriting the owner's sections to match a template | Add what is missing where it belongs |
