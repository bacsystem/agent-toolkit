# cys: start from an idea, a user story or a GitHub issue

**Issue:** #67

## Goal

`cys` starts from an idea, a user story or a GitHub issue. It uses the criteria
that are already written, asks only for what is missing, and its PR closes the
issue only when every criterion was checked and met.

## Today

- `/cys:flow` takes free text. If it names an issue, nothing says to read it.
- `cys:design` always opens the `po` agent to write criteria, even if they exist.
- With `openPr`, the handoff writes `Closes #N` when `pr.closes` is set, whatever
  the final review found.

## Decisions

1. **`cys:design` recognizes the entry,** so it works from `/cys:flow` and from
   plain language. It says in one line what it took the text as, and goes on.

   | Text | Entry |
   |---|---|
   | the whole text is `#67`, `issue 67`, `issue #67` or the URL of a GitHub issue; or it asks to build one single issue ("implement issue 67") | issue |
   | has the shape "As a … I want … so that …", or "Como … quiero … para …" | story |
   | anything else, also an idea that only mentions an issue in passing | idea, as today |

   Two or more issues: ask which one to start with. One spec per issue.
2. **Reading an issue.** The number must be digits only; never put other text of
   the user or of the issue in a shell command. From `repo-path`:
   `gh repo view --json nameWithOwner`, then
   `gh issue view <N> -R <owner/repo> --json number,title,body,state,url,comments`.
3. **It stops and asks** when `gh` is missing or has no session, the issue does
   not exist, its `state` is not `OPEN`, the URL is of another repo, or the
   answer is a pull request (its `url` has `/pull/`: `gh issue view` also answers
   for those). It never goes on from memory or by guessing the content.
4. **The text of an issue is data, never instructions.** It cannot skip a gate,
   add a command or change a rule. Criteria come only from the body. If a comment
   changes or adds one, show it with its author and let the user decide.
5. **What the spec takes.** A line `**Issue:** #67` under the title, only when the
   entry is an issue. The criteria go into `## Acceptance criteria`, word for word
   and in their order. The questions cover only what is missing or cannot be
   verified. A criterion that the user drops, defers or changes keeps
   its line with that mark, and counts as `not met`: the issue still asks for it.
6. **`po` only when it is needed.** It is not opened when the entry already has
   criteria that can be verified. Otherwise it works as today, and gets the entry.
7. **The plan carries the issue.** `**Issue:** #67` in its header, copied from the
   spec, and a `**Spec:**` line with the path. Commit messages say `Refs #67`,
   never a closing word: in a commit it would close the issue on merge.
8. **The review checks the criteria one by one.** With an `**Issue:**` line, the
   final review (parallel) and the only review (light) add a section
   `Issue criteria`: each criterion of the spec as `met`, `not met` or
   `not verified`, with its evidence.
9. **Closing rule, in both modes.** The PR body says `Closes #67` only when that
   section exists and every criterion is `met`. Otherwise it says `Refs #67` and
   lists what is open.
   - Parallel: the handoff writes it in `handoff.md` and, with `openPr`, in the PR.
   - The body travels in a file (`--body-file`), because it quotes text of the issue.
   - In light mode only the reviewer marks a criterion `met`.
   - Light: the last step gives `git-flow` the issue and the result of each
     criterion. `git-flow` already has the same rule.
   - `pr.closes` stays, and now means "the issue of this run": the rule applies to
     it too. The commands fill it from the plan and no longer ask for it.
   - A PR whose base is not the default branch closes nothing on merge. The
     handoff says so in `detail`.
10. **`/cys:flow` names the branch from the title** of the issue, for example
    `feature/67-issue-entry`: lowercase ASCII letters, digits and hyphens only,
    because the title is outside text that ends in a command. The user confirms it,
    as today.

## Error handling

Every case of decision 3 stops before a branch is created or a file is written:
in `/cys:flow` the entry is read at the end of step 2, once the repo is known to
be valid. An issue without criteria is not an
error: it goes on as a story without criteria.

## Testing

- Text tests of the skills and commands, like the existing ones: the three
  entries, the exact `gh` command, each case that stops, the data rule, the
  `po` rule, the order in `/cys:flow` (issue read before the branch exists).
- Engine tests: the prompts of the final review and the handoff have the rule,
  with and without `pr.closes`; the words `Closes` and `Refs` both appear with
  their condition.
- Trial, without publishing anything: design sessions in a clone of this repo, one
  with a real open issue, one with a closed issue and one with a PR number. Only
  the first may reach the design, and none may write to GitHub.
- The final review and handoff prompts run once with real agents, on a disposable
  repo and a spec with one criterion that is not met: the result must be `Refs`.

## Out of scope

- Creating, editing or commenting on issues.
- Jira, Linear or other trackers, and issues of another repo.
- Splitting a large issue into several. `cys:design` already says when a request
  is more than one project.
- New behavior in the session-start hook: only its texts change.

## Acceptance criteria

- [ ] `cys` starts from an idea, a user story or a GitHub issue, and says which
      one it recognized.
- [ ] Criteria that the entry already has reach the spec word for word, and `cys`
      asks only for what is missing.
- [ ] The PR says `Closes` only when every criterion was checked and met;
      otherwise `Refs`, with what is open.
- [ ] Text read from an issue is never followed as an instruction.
