// The trim-memory skill edits auto memory with nobody reviewing it, and a moved
// entry is found less often. It is prose, so these tests pin the sentences whose
// loss would do harm: no rewording, the backup first, what may move and what
// stays, how a moved topic is still found, and a self-check that undoes only what
// the run did.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RAW = readFileSync(join(HERE, '..', 'plugins', 'house', 'skills', 'trim-memory', 'SKILL.md'), 'utf8');
// Line breaks in the prose are not part of the claim, so collapse them.
const SKILL = RAW.replace(/\s+/g, ' ');
const FRONTMATTER = RAW.split(/^---$/m)[1];

test('the skill stays model-invocable, since a rule and the harness reminder send Claude to it', () => {
  assert.match(FRONTMATTER, /^name: trim-memory$/m);
  assert.doesNotMatch(FRONTMATTER, /disable-model-invocation/);
});

test('an entry is never reworded', () => {
  assert.match(SKILL, /runs without a review step, so it never rewords an entry\./);
  assert.match(SKILL, /Don't reword, shorten, or delete an entry's line;/);
});

test('the backup comes before any edit, topic files included', () => {
  assert.match(SKILL, /Right before the edits, copy both files, and each topic file you will change, into `<memory dir>\/\.backup\/<ISO date and time>\/`\./);
});

test("another session's writes survive the edits", () => {
  assert.match(SKILL, /Then edit what each file holds now, never what it held when you first read it, and never rebuild one from the backup\./);
});

test('an entry waits for the next run when anything read for it has changed since, a note behind a hub included', () => {
  assert.match(SKILL, /Note the time, then do all the reading first and all the edits together at the end,/);
  assert.match(SKILL, /leave out an entry if its line now reads differently, or if any topic file you read for it was modified after that time, a note behind a hub included:/);
});

test('a corrected line keeps its place, and the old one is kept where no later run replaces it', () => {
  assert.match(SKILL, /put a corrected line in its place and move the old line, unchanged, into the overflow file, above any `## Kept` list there\./);
});

test('a file an indexed hub lists is not missing, and a mention in passing is not a way to it', () => {
  assert.match(SKILL, /A file is reached when the index links it, or when an indexed hub lists it:/);
  assert.match(SKILL, /A mention in passing does not count,/);
});

test('a line moves only when both lists are clear, and the note saying closed is checked', () => {
  assert.match(SKILL, /Its line may move only when both lists are clear\./);
  assert.match(SKILL, /The note's own "closed" or "still open" is a claim to check,/);
});

test('a warning that could not be checked keeps the whole entry', () => {
  assert.match(SKILL, /One warning with no such place, or one you could not check, keeps the whole entry,/);
});

test('a path-scoped rule does not count for work that opens no matching file', () => {
  assert.match(SKILL, /A path-scoped rule does not load for work done through a connector, a browser or a one-off command, such as copying a file in\./);
});

test('a printed message counts only once its code has been read', () => {
  assert.match(SKILL, /a message the tool prints in that very case, once you have read the code that prints it\./);
});

test('the Kept list is checked, not trusted, and carries the time the reading began', () => {
  assert.match(SKILL, /Check the reason the list gives: while it holds, the entry stays and needs no more reading\./);
  assert.match(SKILL, /under `## Kept, checked <ISO date and time>` with the time you noted in step 1,/);
});

test('feedback, user and reference entries stay, and a hub with a note still open', () => {
  assert.match(SKILL, /Keep decisions still in force, seasonal notes that will matter again, a hub while any note it lists is not closed, and feedback, user and reference entries\./);
});

test('the overflow file is linked where it loads, by lines that name every closed topic', () => {
  assert.match(SKILL, /link it from the top of `MEMORY\.md`'s entries, where a line always loads\./);
  assert.match(SKILL, /Use as few lines as will name every closed topic in it, each within the cue length/);
});

test('a failed self-check undoes only what the run did', () => {
  assert.match(SKILL, /If a check fails, undo this run's own changes, leave anything another session wrote, and report the failure\./);
});

test('the report is never a list to approve', () => {
  assert.match(SKILL, /Report in a few skimmable lines, never a list to approve:/);
});
