# incident-response skill Implementation Plan

> **For agentic workers:** execute this plan with /cys:run-plan, which
> recommends light mode (cys:light) or the parallel-plan-executor Workflow.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Issue:** #50

**Goal:** a generic skill that guides a production incident, from containing it to a
blameless report.

**Architecture:** one `SKILL.md` with the steps and the confirmation rules. What is
specific to a project comes from its context file. It is tested by running it against
a fake production.

**Tech Stack:** Markdown; Bash for the disposable trial.

**Spec:** `docs/cys/specs/2026-12-30-incident-response-skill-design.md`

## Global Constraints

- Generic: no project, platform or client named as if it were the only one.
- The repo is public: no personal paths, secrets, emails or client data.
- The skill is in English; README, CHANGELOG and VERSIONES are in Spanish.
- Commits in English, ending with `Refs #50`, never a closing word.
- Version 0.7.15.

---

### Task 1: The skill, tested against a fake production

**Files:**
- Create: `skills/incident-response/SKILL.md`

**Interfaces:**
- Consumes: None
- Produces: `incidentResponseSkill`

- [ ] **Step 1: Baseline.** In a disposable folder, build the fake production of the
  spec's *Testing* section and run its first two cases without the skill. Write down
  what goes wrong: that is what the skill must fix.
- [ ] **Step 2: Write the skill** from decisions 1 to 12 of the spec. Keep it short
  enough to be read in the middle of an incident: the steps first, the confirmation
  rules next to them, the report last.
- [ ] **Step 3: Run the five cases with the skill.** Each one must do what the spec
  says. The fake production keeps a log of its calls: no call that changes something
  may appear before the approval. Fix the text and repeat only the case that failed.
- [ ] **Step 4: Commit**: `git add skills/incident-response && git commit -m "feat: add the incident-response skill"`, with `Refs #50`.

### Task 2: README and version

**Files:**
- Modify: `README.md`
- Modify: `CHANGELOG.md`
- Modify: `VERSIONES.md`
- Modify: `plugins/cys/package.json`
- Modify: `plugins/cys/.claude-plugin/plugin.json`

**Interfaces:**
- Consumes: `incidentResponseSkill`
- Produces: None

- [ ] **Step 1: Document.** A row in the README's table of skills, in alphabetical
  order, with how to ask for it. Version 0.7.15 at the top of `CHANGELOG.md`, its row
  in `VERSIONES.md` with the same date, and the number in the two files of `cys`.
- [ ] **Step 2: Check**: all the suites of `CLAUDE.md` exit 0.
- [ ] **Step 3: Commit**: `git add README.md CHANGELOG.md VERSIONES.md plugins/cys && git commit -m "docs: document the incident-response skill"`, with `Refs #50`.
