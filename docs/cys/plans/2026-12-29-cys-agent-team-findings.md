# cys agent team findings Implementation Plan

> **For agentic workers:** execute this plan with /cys:run-plan, which
> recommends light mode (cys:light) or the parallel-plan-executor Workflow.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Issue:** #68

**Goal:** close the six minor findings that PR #66 left open.

**Architecture:** small changes in two pure modules and in the prompts of the engine
template, plus the READMEs. The generated workflow is rebuilt with the template.

**Tech Stack:** Node.js >= 20 without dependencies, `node --test`, Markdown.

**Spec:** `docs/cys/specs/2026-12-29-cys-agent-team-findings-design.md`

## Global Constraints

- Each code fix has a test that fails first.
- Never edit `workflows/parallel-plan-executor.js` by hand: run `npm --prefix plugins/cys run build` and commit both.
- No dependencies. Node 20 must pass.
- The repo is public: no personal paths, secrets or client data.
- Commits in English, ending with `Refs #68`, never a closing word. README, CHANGELOG and VERSIONES of the root in Spanish.
- Version 0.7.16.

---

### Task 1: Find agents in subfolders

**Files:**
- Modify: `plugins/cys/src/installed-agents.js`
- Test: `plugins/cys/tests/installed-agents.test.js`

**Interfaces:**
- Consumes: None
- Produces: `listInstalledAgents(bases)`

- [ ] **Step 1: Failing tests.** Agents in `team/`, `team/deep/` and `.hidden/` are
  listed; one in a linked folder too; a link to its own parent does not hang and gives
  no duplicates; `x.MD` is not listed. With 250 sibling folders, the agent of the top
  level is listed and at most 200 folders are read.
- [ ] **Step 2: Implement** decision 7: breadth first, `realpathSync` for the folders
  already read, `MAX_AGENT_FOLDERS = 200` per base. The signature does not change.
- [ ] **Step 3: Commit** `fix(cys): find agents in subfolders`.

### Task 2: Add up the votes of one agent

**Files:**
- Modify: `plugins/cys/src/agent-assigner.js`
- Test: `plugins/cys/tests/agent-assigner.test.js`

**Interfaces:**
- Consumes: None
- Produces: `assignAgents({ tasks, registry, ownership, installed, repoFiles })`

- [ ] **Step 1: Failing tests.** `backend-dev` with 2 files and `backend-dev-2` with 2
  beat `devops` with 3: agent `java-dev`, reason `context file: backend-dev, backend-dev-2 own 4/7 files`.
  A file that both own counts once. With `java-dev` not installed, the reason keeps
  `→ not installed`. Two roles outside the registry are not added up.
- [ ] **Step 2: Implement** decision 4 in `assignByOwnership()`: group by
  `findAgentType(role, registry)`. The reason names only the roles that own a file.
- [ ] **Step 3: Commit** `fix(cys): add up the files of the roles that share an agent`.

### Task 3: The retry and the reviewer in the engine

**Files:**
- Modify: `plugins/cys/workflows-src/parallel-plan-executor.template.js`
- Modify: `plugins/cys/workflows/parallel-plan-executor.js`
- Test: `plugins/cys/tests/build-workflow.test.js`

**Interfaces:**
- Consumes: None
- Produces: `launchWithFallback()`

- [ ] **Step 1: Failing tests.** The implement prompt says to work in the existing
  worktree and to check its uncommitted changes. The ledger line is
  `Task 1: agent some-dev unavailable, ran generic` when the error says that the agent
  type was not found, and `Task 1: agent some-dev gave no result, ran generic` with
  `null` or another error. The review prompt forbids editing, committing, switching
  branches, worktrees, suites and mutations, with and without a team reviewer; with one,
  it translates the contract and `pr-review` gives only criteria.
- [ ] **Step 2: Implement** decisions 1 to 3 and rebuild.
- [ ] **Step 3: Commit** `fix(cys): reuse the worktree on a retry and keep the reviewer read-only`.

### Task 4: Documentation and version

**Files:**
- Modify: `agents/README.md`
- Modify: `plugins/cys/README.md`
- Modify: `CHANGELOG.md`
- Modify: `VERSIONES.md`
- Modify: `plugins/cys/package.json`
- Modify: `plugins/cys/.claude-plugin/plugin.json`

**Interfaces:**
- Consumes: `listInstalledAgents(bases)`
- Consumes: `assignAgents({ tasks, registry, ownership, installed, repoFiles })`
- Consumes: `launchWithFallback()`
- Produces: None

- [ ] **Step 1: Document** decisions 5 and 6 in `agents/README.md`, and in the cys README:
  subfolders, votes per agent, `go-dev`, the read-only reviewer and the two ledger texts.
  Version 0.7.16 in the CHANGELOG, VERSIONES and the two files of `cys`.
- [ ] **Step 2: Check**: all the suites of `CLAUDE.md` exit 0, and `cys` also on Node 20.
- [ ] **Step 3: Commit** `docs(cys): document the agent team fixes`.

## After the run

The two real sessions of the spec's *Testing* section, once the owner authorizes them.
