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
});

test('step 5 hands the entry file to the design', () => {
  assert.match(step(5), /entry file/);
});

test('both endings name the next story and the merge that it needs', () => {
  for (const text of [step(15), closeOfLight()]) {
    assert.match(text, /next story[^.]*merge/);
    assert.ok(text.includes('/cys:flow <repo> docs/cys/stories/'));
  }
});

test('cys:light finds the next story from the plan', () => {
  const text = closeOfLight();
  const order = ['`**Spec:**`', '`**Source:**`', 'next number'].map((part) => text.indexOf(part));
  assert.ok(order.every((at) => at >= 0), String(order));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('cys:guide lists the stories that nobody designed yet', () => {
  const text = flat('skills/guide/SKILL.md');
  assert.match(text, /stories without a spec/);
  assert.match(text, /no spec[^.]*`\*\*Source:\*\*`/);
});
