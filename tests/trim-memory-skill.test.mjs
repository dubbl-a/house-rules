// The trim-memory skill edits auto memory with nobody reviewing it, and a moved
// entry is found less often. It is prose, so these tests pin the sentences whose
// loss would do harm: no rewording, the backup first, what may move and what
// stays, how a moved topic is still found, and the self-check that restores.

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
  assert.match(SKILL, /`<memory dir>\/\.backup\/<ISO date and time>\/` before any edit, and a topic file too before you change it\./);
});

test('a file reached through an indexed file is not missing, so it gets no new line', () => {
  assert.match(SKILL, /so a file reached that way is not missing\./);
});

test('a line moves only when both lists are clear, and the note saying closed is checked', () => {
  assert.match(SKILL, /Its line may move only when both lists are clear\./);
  assert.match(SKILL, /The note's own "closed" or "still open" is a claim to check,/);
});

test('a warning that could not be checked keeps the whole entry', () => {
  assert.match(SKILL, /One warning with no such place, or one you could not check, keeps the whole entry,/);
});

test('a path-scoped rule does not count for work that opens no matching file', () => {
  assert.match(SKILL, /A path-scoped rule does not load for work done through a connector, a browser or a one-off command\./);
});

test('a printed message counts only once its code has been read', () => {
  assert.match(SKILL, /a message the tool prints in that very case, once you have read the code that prints it\./);
});

test('feedback, user and reference entries stay', () => {
  assert.match(SKILL, /Keep decisions still in force, seasonal notes that will matter again, and feedback, user and reference entries\./);
});

test('the overflow file is linked with one line per subject that names every closed topic', () => {
  assert.match(SKILL, /link that file from `MEMORY\.md` with one line per subject, each within the cue length\. Between them the lines name every closed topic in it,/);
});

test('a failed self-check restores the backup', () => {
  assert.match(SKILL, /If any check fails, restore the backup,/);
});

test('the report is never a list to approve', () => {
  assert.match(SKILL, /Report in a few skimmable lines, never a list to approve:/);
});
