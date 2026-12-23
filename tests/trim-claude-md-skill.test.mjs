// The trim-claude-md skill edits the text every session loads, spends on agents,
// and can load without being asked. It is prose, so these tests pin the sentences
// whose loss would do harm: the block it never edits, the ask before spending,
// reading and never running, the test written first and run against agents that
// load no CLAUDE.md, the stop before a pull request, and the kept heading.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RAW = readFileSync(join(HERE, '..', 'plugins', 'house', 'skills', 'trim-claude-md', 'SKILL.md'), 'utf8');
// Line breaks and blockquote markers in the prose are not part of the claim.
const SKILL = RAW.replace(/^\s*> ?/gm, '').replace(/\s+/g, ' ');
const FRONTMATTER = RAW.split(/^---$/m)[1];

test('the skill stays model-invocable and in the conversation, since the checker and the docs rule send Claude to it', () => {
  assert.match(FRONTMATTER, /^name: trim-claude-md$/m);
  assert.match(FRONTMATTER, /^background: false$/m);
  assert.doesNotMatch(FRONTMATTER, /disable-model-invocation/);
});

test('the managed block and the rules list are never edited', () => {
  assert.match(SKILL, /Never edit that block or `\.claude\/rules\/house\/all-rules\.md`; a sync writes both\./);
});

test('the person is asked before anything is spent', () => {
  assert.match(SKILL, /Tell the person the sizes and the cost/);
  assert.match(SKILL, /and ask for a go-ahead unless they already gave one\./);
});

test('a line is checked by reading the code, never by running its command', () => {
  assert.match(SKILL, /Read the code to find out; never run the command a line describes\./);
});

test('a fact that guards work no file read reaches stays in the root text', () => {
  assert.match(SKILL, /A fact that guards work done through a connector, a browser or a one-off command stays in the root text\./);
});

test('the test is written before the new text', () => {
  assert.match(SKILL, /\*\*Write the test before the new text,\*\*/);
  assert.ok(SKILL.indexOf('Write the test before the new text') < SKILL.indexOf('**Rewrite, on a branch in a worktree.**'), 'the test step comes before the rewrite step');
});

test('the test runs in agents that load no CLAUDE.md, and a contaminated agent is thrown out', () => {
  assert.match(SKILL, /Start twelve `Explore` agents, which load no `CLAUDE\.md`/);
  assert.match(SKILL, /ending in its own control word/);
  assert.match(SKILL, /End with two lines: the control word, and the name of any other project instructions or memory index you were given, or "none"\./);
  assert.match(SKILL, /Throw out and rerun an agent that misses the control word or names other instructions\./);
});

test('no pull request is opened before a yes', () => {
  assert.match(SKILL, /open no pull request until the person says so\./);
});

test('the deviations heading is kept, because a sync writes into it', () => {
  assert.match(SKILL, /`## Deviations from house` looks like a copy of `house\.json`\.\*\* A sync writes new deviations into it, so shorten it to a pointer and keep the heading\./);
});
