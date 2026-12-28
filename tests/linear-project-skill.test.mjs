// The linear-project skill writes to a tracker other people read and can load
// without being asked. It is prose, so these tests pin the sentences whose loss
// would do harm: the ask before creating, the public-repo comment-setting check,
// the two traps a live test and the docs showed, and the stop on a partial create.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RAW = readFileSync(join(HERE, '..', 'plugins', 'house', 'skills', 'linear-project', 'SKILL.md'), 'utf8');
// Line breaks in the prose are not part of the claim, so collapse them.
const SKILL = RAW.replace(/\s+/g, ' ');
const FRONTMATTER = RAW.split(/^---$/m)[1];

test('the skill stays model-invocable, since a CLAUDE.md line and wrap-up send Claude to it', () => {
  assert.match(FRONTMATTER, /^name: linear-project$/m);
  assert.doesNotMatch(FRONTMATTER, /disable-model-invocation/);
});

test('a cloud session is sent to the claude.ai connectors, and the CLI command is for the person\'s own machine (#1035)', () => {
  assert.match(SKILL, /In a cloud session, the person adds Linear at https:\/\/claude\.ai\/customize\/connectors and starts a new session\./);
  assert.match(SKILL, /On their own machine, they run `claude mcp add --transport http linear-server https:\/\/mcp\.linear\.app\/mcp`/);
});

test('nothing is created before the person says yes', () => {
  assert.match(SKILL, /Show the whole draft and ask once, and create nothing before a yes\./);
});

test('a public repo has the comment setting checked before any pull request is linked', () => {
  assert.match(SKILL, /`gh api repos\/<owner>\/<repo> --jq \.visibility`/, 'a cloud session refuses gh repo view (#1045)');
  assert.match(SKILL, /check that the \*\*Public repositories\*\* switch under \*\*Comments in GitHub\*\* is off/);
  assert.match(SKILL, /a pull request, commit or GitHub issue is linked, Linear can comment on it/);
  assert.match(SKILL, /link nothing in that repo until they confirm/);
  assert.match(SKILL, /keep the issue's ID and URL out of the repo's branches, commits, pull requests and issues/);
  assert.match(SKILL, /In a public repo this waits for the switch check above/);
  assert.match(SKILL, /put no link to its pull requests or issues in a Linear issue or a comment on one/);
});

test('a blocker is judged by its statusType, because a finished one still reads as a blocker', () => {
  assert.match(SKILL, /Judge a blocker by its `statusType`, not by the relation/);
});

test('cancelling an issue is flagged as closing its pull requests', () => {
  assert.match(SKILL, /Cancelling an issue or marking it duplicate closes its open linked pull requests/);
  assert.match(SKILL, /read its `pullRequests` first/);
});

test('a create that fails partway stops, and the set is never rerun', () => {
  assert.match(SKILL, /stop and list what exists/);
  assert.match(SKILL, /Never rerun the whole set, which duplicates it/);
});

test('"linear issue" beside an ID is named as a closing word', () => {
  assert.match(SKILL, /`linear issue ENG-123` is a closing word too/);
});

test('a draft pull request is named as not starting the issue (#947)', () => {
  assert.match(SKILL, /a draft pull request did not move it in a test, so until then it looks free/);
});

test('an issue whose pull request was not linked is still finished by hand', () => {
  assert.match(SKILL, /After a merge, read the issue's status\./);
  assert.match(SKILL, /set it Done yourself once the work is finished/);
});
