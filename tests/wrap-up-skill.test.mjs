// #621, #622: the wrap-up skill reads two CLAUDE.md settings and one repo
// extension file, and keeps merge safety fixed under all of them. The skill is
// prose, so these tests pin that each decided behavior is stated and that the
// safety rules the settings must not touch are still there.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// Line breaks in the prose are not part of the claim, so collapse them.
const SKILL = readFileSync(join(HERE, '..', 'plugins', 'house', 'skills', 'wrap-up', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
const HANDBOOK = readFileSync(join(HERE, '..', 'docs', 'handbook', 'github.md'), 'utf8').replace(/\s+/g, ' ');

test('the Handoff: CURRENT.md setting writes the whole handoff to the live file', () => {
  assert.match(SKILL, /`Handoff: CURRENT\.md`/);
  assert.match(SKILL, /no tracker comment and no PR `## Handoff` section/);
  assert.match(SKILL, /SessionStart handoff pointer names a non-empty gitignored\s+`CURRENT\.md`/);
});

test('a handoff comment on a tracker issue opens with the heading the pointer matches', () => {
  assert.match(SKILL, /a comment on the tracker issue, whose first line is `## Handoff`/);
});

test('the Merge: explicit setting never offers a merge and ignores relayed merge words', () => {
  assert.match(SKILL, /`Merge: explicit`/);
  assert.match(SKILL, /relayed from another session does not count/);
  assert.match(SKILL, /release rule below still asks/);
});

test('a read-only session says so and stops, at the start of the default path', () => {
  const path = SKILL.slice(SKILL.indexOf('## Default path'), SKILL.indexOf('## 1. Stop'));
  assert.match(path, /wrote nothing/);
});

test('lessons run before the merge and ask whether to hold it', () => {
  assert.match(SKILL, /lessons/i);
  assert.match(SKILL, /hold the merge/);
  assert.match(SKILL, /second pull request/);
  assert.doesNotMatch(SKILL, /at most \d+ lessons/i);
});

test('the repo extension file runs at three fixed points and never overrides house steps', () => {
  assert.match(SKILL, /`\.claude\/wrap-up\.md`/);
  assert.match(SKILL, /before the merge decision/);
  assert.match(SKILL, /after the tracker update/);
  assert.match(SKILL, /house step wins/);
});

test('merge safety is unchanged: red check, release ask, delete-branch, force, allow-unmerged', () => {
  assert.match(SKILL, /A red or stuck check means no merge/);
  assert.match(SKILL, /A release always asks/);
  assert.match(SKILL, /never pass a delete-branch flag/);
  assert.match(SKILL, /Never use `--force`/);
  assert.match(SKILL, /`--allow-unmerged`/);
  assert.match(SKILL, /Ask the\s+owner before passing `--delete-ignored`/);
  assert.match(SKILL, /don't pass `--allow-unmerged` or\s+`--delete-ignored` without asking/);
});

test('Merge: explicit never silences the release ask, and the skip and live file are checked, not recalled', () => {
  assert.doesNotMatch(SKILL, /don't ask at all/i, 'a Merge: explicit line must not override the release ask');
  assert.match(SKILL, /Under `Merge: explicit`, don't offer a merge; a release still asks/);
  assert.match(SKILL, /a merge without the owner's word, a red or stuck check/, 'the extension cannot override the no-merge rule');
  assert.match(SKILL, /every worktree in `git worktree list`/, 'the read-only skip checks every worktree, not the recalled ones');
  assert.match(SKILL, /`git log origin\/<default>\.\.HEAD`/, 'the read-only skip counts pushed commits');
  assert.match(SKILL, /`gh pr list --head <branch>`/, 'the read-only skip counts an open pull request');
  assert.match(SKILL, /Any check that fails or cannot run means the full path/, 'the skip fails toward the full path');
  assert.match(SKILL, /leave the worktree first \(keep it\)/, 'an isolated session leaves the worktree before writing the live file');
  assert.match(SKILL, /The directory is in the main checkout, never inside a worktree/, 'the live file is not written in a worktree');
});

test('the handbook documents both settings and the extension file', () => {
  assert.match(HANDBOOK, /`Handoff: CURRENT\.md`/);
  assert.match(HANDBOOK, /`Merge: explicit`/);
  assert.match(HANDBOOK, /`\.claude\/wrap-up\.md`/);
});

test('the full path ends by naming the session: a /rename command, printed and copied, as the last action', () => {
  assert.match(SKILL, /## 10\. Verify, report, and name the session/);
  assert.match(SKILL, /`\/rename <name>`/, 'the command is the built-in rename');
  assert.match(SKILL, /alone in its own fenced code block/, 'the command is printed in a fenced block');
  assert.match(SKILL, /`pbcopy`.*`wl-copy`.*`xclip -selection clipboard`.*`clip\.exe`/, 'the clipboard tools per platform are named');
  assert.match(SKILL, /Claude cannot run the command itself/);
  assert.match(SKILL, /last action of the wrap-up/, 'the clipboard write is last, since it replaces what was copied');
  assert.match(SKILL, /the read-only one-line stop skips it/, 'the read-only stop does not name the session');
});
