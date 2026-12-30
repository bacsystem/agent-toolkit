# cys: the minor findings of the agent team

**Issue:** #68

## Goal

Close the six minor findings that PR #66 left open, without new features.

## Today (checked on v0.7.15)

- A retried implementer already reuses the branch, but not a worktree that is still
  there: `git worktree add` fails. The ledger says "unavailable" for any failure.
- `qa` as reviewer gets no translation of its contract. The prompt even tells it to
  follow `pr-review`, which runs suites and mutations.
- Ownership counts files per role name, not per agent.
- `listInstalledAgents()` reads only the top level. Claude Code 2.1.358 also loads
  agents from subfolders at any depth, hidden folders and linked folders, copes with a
  link that points to its own parent, and ignores `.MD`. Checked with a real session.

## Decisions

1. **Reuse the worktree.** `implement()` and `fix()` share one text: if git refuses
   because the path exists or the branch is checked out elsewhere, find it with
   `git worktree list` and work there. The implementer also checks the uncommitted
   changes it finds against the brief: nobody approved them, and they are not discarded
   unread.
2. **Say what happened.** "unavailable" only when the launch error says that the agent
   does not exist. Another error, or `null` (it died, or the user skipped it), says
   "gave no result". Both end in "ran generic", still with one retry.
3. **The reviewer only reads.** With any reviewer, the prompt forbids editing files,
   committing and switching branches in the shared repo, creating worktrees, and running
   suites or mutations. The evidence is the diff package and the implementer's test log.
   Mutations stay with the implementer and with the review of the PR.
   A team reviewer also gets the translation of its contract: the issue is the brief,
   the delivery is the diff package, the report is the answer; no messages, no PR
   comments. `pr-review`, when the project requires it, gives the criteria only.
4. **Votes per agent.** Roles that resolve to the same agent add their files; a file
   that two of them own counts once. The reason names the roles:
   `context file: backend-dev, backend-dev-2 own 4/7 files`. With one role, the text
   does not change.
5. **`backend-dev*` stays mapped to `java-dev`.** The READMEs say to write `go-dev` in a
   Go project.
6. **`agents/README.md`** says that a new agent needs its entry in
   `plugins/cys/agents.json`, and that `test-agentes.sh` fails without it.
7. **Subfolders** are read as Claude Code does, links included. Each real folder is read
   once, nearest first, and at most 200 per base: the search runs at session start in
   any repo, and a link may point to a whole disk.

## Testing

- Each code fix has a test that fails first.
- One real session as the reviewer, in a disposable repo whose context file requires
  `pr-review`: the repo must end with the same branch, commits, worktrees and files.
- One real session as the retried implementer, with a worktree left with uncommitted work.

## Out of scope

- Choosing the agent of `backend-dev` by stack.
- Agents in `.claude/agents/` of nested project folders, or from plugins.

## Acceptance criteria

- [ ] **Retry after an agent dies mid-work** (`workflows-src/parallel-plan-executor.template.js`, `implement()` and `launchWithFallback()`). The task worktree may already exist, and the implement prompt does not say to reuse it, unlike `fix()`. The ledger also says "unavailable", which is not true in that case.
- [ ] **The reviewer gets no contract translation** (same file, `review()`). `qa` expects an issue and may follow `pr-review`, which runs suites and mutations. The prompt does not forbid editing files or switching branches in the shared repo checkout.
- [ ] **Two roles that map to one agent split their votes** (`src/agent-assigner.js`, `assignByOwnership()`). `backend-dev` with 2 files plus `backend-dev-2` with 2 files lose to `devops` with 3.
- [ ] **`agents/README.md` does not say that a new agent needs an entry in `plugins/cys/agents.json`.** `test-agentes.sh` fails without one.
- [ ] **`backend-dev*` always maps to `java-dev`** (`agents.json`), so a Go project that uses that role name gets the Java agent. The README should say to write `go-dev`.
- [ ] **Agents in subfolders are not found** (`src/installed-agents.js`, `listInstalledAgents()`). It reads only the top level of `.claude/agents/`, but Claude Code also scans its subfolders. An agent in `.claude/agents/team/` is reported as not installed and its task runs generic. Reproduced with `go-dev` in a subfolder: only the top-level agent was listed. Found in the re-review of #66.

The issue writes its criteria as defects: each one is met when the defect is gone.
