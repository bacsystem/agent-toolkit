import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const flat = (file) => read(file).replace(/\s+/g, ' ');
const FLOW = read('commands/flow.md');
const step = (n) => {
  const start = FLOW.indexOf(`\n${n}. **`);
  assert.ok(start >= 0, `step ${n}`);
  const next = FLOW.indexOf(`\n${n + 1}. **`, start);
  const end = next < 0 ? FLOW.indexOf('\n## ', start) : next;
  return FLOW.slice(start, end).replace(/\s+/g, ' ');
};
const closeOfLight = () => {
  const text = flat('skills/light/SKILL.md');
  return text.slice(text.indexOf('## Close'));
};

test('/cys:flow shows that every argument is optional', () => {
  assert.ok(FLOW.includes('argument-hint: [repo-path] [idea, story, #issue or entry file]'));
});

test('step 1 resolves the folder and says which one it is', () => {
  const text = step(1);
  assert.match(text, /existing folder[^.]*repo/);
  assert.match(text, /looks like a path.{0,80}does not exist[^.]*stop/);
  assert.match(text, /without a slash[^.]*only if[^.]*root of a git repo/);
  assert.ok(text.includes('starts with `/`, `~`, `./` or `../`'), '.NET is an idea');
  assert.ok(text.includes('never take it as an idea'));
  assert.match(text, /current folder/);
  assert.match(text, /say which folder/i);
});

test('step 2 asks where to start only when there is no entry', () => {
  const text = step(2);
  const entry = text.slice(text.indexOf('**Read the entry**'), text.indexOf('Decide the **`base-branch`**'));
  for (const part of ['skills/design/references/start.md', 'idea', 'user stories', 'GitHub issue']) {
    assert.ok(entry.includes(part), part);
  }
  assert.match(entry, /already wrote the entry[^.]*do not ask/i);
});

test('the repo is checked first, then come the questions, the branch, the file and the design', () => {
  const order = [
    'rev-parse', '**Read the entry**', 'Decide the **`base-branch`**', '**Create the integration branch',
    '**Write the entry file**', '**Design**: invoke',
  ].map((part) => FLOW.indexOf(part));
  assert.ok(order.every((at) => at >= 0), String(order));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('step 2 helps with unsaved changes and stops without a commit', () => {
  const text = step(2);
  assert.match(text, /dirty[^.]*show the files[^.]*command/i);
  const noCommit = text.slice(text.indexOf('at least one commit'), text.indexOf('**Read the entry**'));
  assert.match(noCommit, /start\.md/);
  assert.match(noCommit, /stop/);
});

test('step 2 does not talk about the context file in a repo without code', () => {
  assert.match(step(2), /no context file \([^)]*\) and it already has code/);
});

test('step 4 names the branch after the first story and commits the file only there', () => {
  const text = step(4);
  assert.match(text, /first story/);
  assert.match(text, /entry file[^.]*commit[^.]*<integration-branch>/);
  assert.match(text, /never on `<base-branch>`/);
  assert.match(text, /sees the entry file and agrees before its commit/);
});

// In a real run with three stories nobody saw the command of the second one.
test('step 4 shows how to go on right after it saves several stories', () => {
  const text = step(4);
  const saved = text.slice(text.indexOf('**Write the entry file**'));
  assert.match(saved, /more than one story[^.]*right after the commit[^.]*merge the PR of this one first/);
  assert.ok(saved.includes('/cys:flow <repo> docs/cys/stories/'));
});

// In a real run, a story of an unmerged branch was copied to the new one.
test('step 4 does not start from an entry file that the base branch lacks', () => {
  const text = step(4);
  const check = text.indexOf('cat-file -e');
  assert.ok(check >= 0 && check < text.indexOf('branch --no-track'));
  assert.match(text, /path of the file, relative to the root of the repo>/);
  assert.match(text, /not in `<base-branch>`[^.]*never copy it/);
  assert.match(text, /merge that PR first[^.]*stop/);
});

test('step 5 hands the entry file to the design', () => {
  assert.match(step(5), /entry file/);
});

test('both endings name the next story and the merge that it needs', () => {
  const runPlan = flat('commands/run-plan.md');
  for (const text of [step(15), closeOfLight(), runPlan]) {
    assert.match(text, /lowest higher number that no spec names in its `\*\*Source:\*\*` line/);
    assert.match(text, /next story once they merge the PR of this one and update their local base branch/);
    assert.ok(text.includes('/cys:flow <repo> docs/cys/stories/'));
  }
});

test('a parallel run repeats the notice of the next story when it finishes', () => {
  for (const text of [step(15), flat('commands/run-plan.md')]) {
    assert.match(text, /in parallel mode, repeat it when you report that the run finished/i);
  }
});

test('step 4 refuses the base branch as the integration branch', () => {
  const text = step(4);
  const rule = text.indexOf('equal to `<base-branch>`, refuse it');
  assert.ok(rule >= 0 && rule < text.indexOf('branch --no-track'));
});

test('step 4 compares the entry file of a branch that already exists', () => {
  assert.match(step(4), /already exists[^.]*diff <base-branch> <integration-branch> -- '<path of the file>'/);
  assert.match(step(4), /If they differ or it is missing there, show it and ask which one to use before going on/);
});

test('step 4 tells a merged PR from a local base that is behind', () => {
  assert.match(step(4), /already merged it, their local `<base-branch>` is behind: offer to update it/);
  assert.match(step(4), /merge the PR of this one first, update the local base branch/);
});

// `git pull` updates the current branch: after a merge the user is often still on the old one.
test('step 4 updates the base branch, not the branch where the user is', () => {
  assert.match(step(4), /`git -C <repo-path> switch <base-branch>` and then `git -C <repo-path> pull --ff-only`/);
});

test('step 4 commits the chosen copy before the design', () => {
  assert.match(step(4), /switching to the integration branch, commit there the copy that they chose, before the design/);
});

test('cys:light finds the next story from the plan', () => {
  const text = closeOfLight();
  const order = ['`**Spec:**`', '`**Source:**`', 'lowest higher number'].map((part) => text.indexOf(part));
  assert.ok(order.every((at) => at >= 0), String(order));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('cys:guide lists the entries that nobody designed yet', () => {
  const text = flat('skills/guide/SKILL.md');
  assert.match(text, /When asked what is left, list the entries without a spec/);
  for (const folder of ['docs/cys/ideas/', 'docs/cys/stories/', 'docs/cys/issues/']) assert.ok(text.includes(folder), folder);
  assert.match(text, /no spec[^.]*`\*\*Source:\*\*`/);
});
