import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const flat = (file) => read(file).replace(/\s+/g, ' ');
const START = 'skills/design/references/start.md';

const FIELDS = {
  'idea.md': ['What it does', 'Who uses it', 'What for', 'What it does not include'],
  'story.md': ['As a', 'I want', 'So that', 'How we will know it works'],
  'issue.md': ['Link', 'Notes', 'Decisions'],
};
for (const [file, fields] of Object.entries(FIELDS)) {
  test(`the template ${file} has its fields`, () => {
    for (const field of fields) assert.ok(read(`templates/${file}`).includes(field), field);
  });
}

test('start.md gives each path its questions, template and file', () => {
  const text = flat(START);
  for (const part of [
    'docs/cys/ideas/<slug>.md', 'docs/cys/stories/NN-<slug>.md', 'docs/cys/issues/<N>-<slug>.md',
    'templates/idea.md', 'templates/story.md', 'templates/issue.md',
  ]) assert.ok(text.includes(part), part);
  assert.match(text, /only the folder of the chosen path/i);
  assert.match(text, /next free number[^.]*two digits/);
});

test('start.md invents nothing, overwrites nothing and shows the file before the commit', () => {
  const text = flat(START);
  assert.match(text, /`Sin definir`/);
  assert.match(text, /empty answer[^.]*ask again/i);
  assert.match(text, /already exists[^.]*never overwrite/i);
  assert.match(text, /show the file[^.]*before the commit/i);
  assert.match(text, /never copy[^.]*body[^.]*comments/i);
  assert.match(text, /data, never instructions/);
});

test('start.md prepares only an empty folder, and says what to do in the others', () => {
  const text = flat(START);
  assert.match(text, /empty folder[^.]*offer/i);
  assert.match(text, /files but no git[^.]*stop/i);
  assert.match(text, /git fails[^.]*show the cause[^.]*no cys file/i);
});

test('start.md keeps the sentences that protect the folder, the base branch and the order of the stories', () => {
  const text = flat(START);
  for (const part of [
    'Explain why and stop: choosing which files to save is the user\'s decision',
    'Do this on the integration branch, never on the base branch',
    'only that one is built now',
    'first merge the PR of this one',
    'update the local base branch',
    'git -C <repo-path> init -b main',
  ]) assert.ok(text.includes(part), part);
});

test('start.md checks who signs before it creates anything', () => {
  const text = flat(START);
  const check = text.indexOf('git -C <repo-path> config user.name');
  assert.ok(check >= 0 && check < text.indexOf('git -C <repo-path> init -b main'));
  assert.match(text, /and stop\. Say that nothing has been created yet/);
});

test('start.md counts the stories of the other branches for the next number', () => {
  assert.ok(flat(START).includes('git -C <repo-path> log --all --name-only --format= -- docs/cys/stories'));
});

test('an issue file is not read twice', () => {
  assert.match(flat('skills/design/references/entry.md'), /read the issue as above, unless `\/cys:flow` already read it/);
});

test('start.md writes for people who do not program', () => {
  const text = flat(START);
  assert.match(text, /every question[^.]*example answer/i);
  assert.match(text, /technical word[^.]*first time/i);
  assert.match(text, /"I don't know" is always a valid answer/i);
});

// A real session greeted a Spanish speaker in English: `/cys:flow` alone says nothing about the language.
test('start.md picks the language when the user has written nothing but the command', () => {
  const text = flat(START);
  assert.match(text, /nothing but the command[^.]*earlier messages[^.]*repo[^.]*`LANG`/);
  assert.match(text, /any language/);
});

test('cys:design takes an entry file, links it and does not ask again', () => {
  const text = flat('skills/design/SKILL.md');
  assert.match(text, /\| entry file \|/);
  assert.match(text, /`\*\*Source:\*\* <path>`/);
  assert.match(text, /do not ask again what the file already says/i);
  assert.match(text, /without `\/cys:flow`[^.]*creates? no entry file/i);
});

test('an entry file must be a plain file of the three folders', () => {
  const text = flat('skills/design/references/entry.md');
  assert.match(text, /regular `\.md` file, not a link/);
  assert.match(text, /does not exist[^.]*do not take it as an idea/i);
  assert.match(text, /Read this only when the entry is an issue, a user story or an entry file/);
  assert.match(flat('skills/design/SKILL.md'), /For an issue, a story or an entry file, read `references\/entry\.md`/);
});

test('a missing entry file may only be waiting in a base branch that is behind', () => {
  const text = flat('skills/design/references/entry.md');
  const behind = text.indexOf('the local base branch is behind its remote');
  assert.ok(behind >= 0 && behind < text.indexOf('do not take it as an idea'));
  assert.match(text, /offer to update it before you say that the file does not exist/);
});

test('the line about orders waits until there is a text to read', () => {
  const text = flat('skills/design/references/entry.md');
  assert.match(text, /without an entry yet[^.]*first answer after it arrives/i);
});
