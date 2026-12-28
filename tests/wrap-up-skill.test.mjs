// #621, #622: the wrap-up skill reads two CLAUDE.md settings and one repo
// extension file, and keeps merge safety fixed under all of them. The skill is
// prose, so these tests pin that each decided behavior is stated and that the
// safety rules the settings must not touch are still there.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
// Line breaks in the prose are not part of the claim, so collapse them.
const SKILL = readFileSync(join(HERE, '..', 'plugins', 'house', 'skills', 'wrap-up', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
const LIVE_FILE = readFileSync(join(HERE, '..', 'plugins', 'house', 'skills', 'wrap-up', 'references', 'current-md.md'), 'utf8').replace(/\s+/g, ' ');
const REVISE = readFileSync(join(HERE, '..', 'plugins', 'house', 'skills', 'revise-docs', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
const HANDBOOK = readFileSync(join(HERE, '..', 'docs', 'handbook', 'github.md'), 'utf8').replace(/\s+/g, ' ');

test('the Handoff: CURRENT.md setting writes the whole handoff to the live file', () => {
  assert.match(SKILL, /`Handoff: CURRENT\.md`/);
  assert.match(SKILL, /no tracker comment and no PR `## Handoff` section/);
  assert.match(LIVE_FILE, /SessionStart handoff pointer names a non-empty gitignored\s+`CURRENT\.md`/);
  assert.match(SKILL, /read `references\/current-md\.md` \(in this skill's folder\) before writing any of it/);
  assert.match(SKILL, /`git check-ignore <dir>\/<work>\/CURRENT\.md` confirms is ignored; if it is not, stop and say so/, 'the ignore check stays in the body');
});

test('the split Tracker setting is read from either CLAUDE.md, and its project work goes to Linear', () => {
  assert.match(SKILL, /`Tracker: GitHub, larger projects in Linear`/);
  assert.match(SKILL, /may sit in the user's own CLAUDE\.md instead, and the repo's wins/);
  assert.match(SKILL, /An item that serves a Linear project becomes an issue there/);
  assert.match(SKILL, /for any Linear issue the session's work belongs to/);
});

test('the tracker step after a merge carries the cancel hazard', () => {
  const step = SKILL.slice(SKILL.indexOf('## 7. Tracker, after the merge'), SKILL.indexOf('## 8. Worktree cleanup'));
  assert.match(step, /Cancelling an issue or marking it duplicate closes its open linked pull requests/);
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
  // #1002: another session's worktrees and merges must not send a read-only session down the full path.
  assert.match(path, /holds no compaction or rewind summary, its own history\s+decides/);
  assert.match(path, /first check below passing for the worktree it\s+stands in/, 'a rewind keeps the edits and drops them from the history');
  assert.match(path, /After a compaction, or when unsure, check and do not recall/);
});

test('wrap-up sorts lessons by the bar before the merge and asks the owner nothing about them', () => {
  assert.match(SKILL, /Lessons come before any merge/, 'lessons are sorted before the merge');
  assert.match(SKILL, /none of them asks the owner anything/, 'no lesson asks the owner a question');
  assert.match(SKILL, /sort each by the bar in `\/house-rules:revise-docs` \("Earn the text first"\)/, 'wrap-up uses the one bar in revise-docs');
  assert.match(SKILL, /a lesson never holds a merge or asks its own question/, 'a lesson never holds a merge');
  assert.match(SKILL, /\*\*Text another repo owns or this repo ships\*\*: a correction or guidance for something house ships goes upstream as one issue/, 'a correction to vendored or shipped text is an issue too, not an in-place edit that fails the tamper check');
  assert.match(SKILL, /`plugins\/house\/` becomes one issue there instead of an edit/, 'in house-rules, shipped text becomes an issue');
  assert.match(SKILL, /filed upstream by the same test when it is in something house ships/, 'a defect in a house file goes upstream');
  assert.match(SKILL, /An item about something house ships goes upstream instead/, 'a next-cycle item about a house file goes upstream');
  assert.match(SKILL, /skipped lessons in one line/, 'skipped lessons are named in one line of the report');
  assert.doesNotMatch(SKILL, /lesson[^.]*only on the owner's yes/, 'no lesson waits for a yes');
  assert.doesNotMatch(SKILL, /hold the merge for/, 'no lesson asks whether to hold the merge');
  assert.doesNotMatch(SKILL, /at most \d+ lessons/i, 'no cap on lessons');
});

test('revise-docs holds the bar a lesson must clear before it becomes rule text', () => {
  assert.match(REVISE, /## Earn the text first/, 'the bar section exists');
  for (const lead of ['A session got it wrong without it', 'It will recur', 'Nothing already says it', 'It has no cheaper home']) {
    assert.ok(REVISE.includes(lead), `the bar names the criterion: ${lead}`);
  }
  assert.match(REVISE, /not to a new rule file or heading made for it/, 'no new rule file for a lesson nothing covers');
  assert.match(REVISE, /a wrap-up counts as told/, 'a wrap-up lets revise-docs edit without showing first');
  assert.match(REVISE, /in a wrap-up, file that question as an issue and name it in the report instead of asking/, 'a contradiction found at wrap-up asks nothing');
  assert.match(REVISE, /in a wrap-up, skip the learning instead/, 'a repo with no archive asks nothing at wrap-up');
});

test('revise-docs says when a learning goes upstream to house-rules and when it stays local', () => {
  assert.match(REVISE, /## Upstream or local/, 'the test has its own section');
  assert.match(REVISE, /would hold in any repo that adopts house/, 'upstream when it holds for any adopter');
  assert.match(REVISE, /holds only because of this repo's code, stack, vendors, data or owner/, 'local when it holds only here');
  assert.match(REVISE, /That repo is public: write the issue in general terms/, 'an upstream issue names nothing private to the adopter');
  assert.match(REVISE, /record a deviation in `house\.json` with its reason, and its line in the root file's `## Deviations from house` section \(the one root-file line this skill writes\), instead of forking the file/, 'a repo-specific exception is a deviation, not a fork');
  assert.match(REVISE, /\*\*Both\.\*\*/, 'a general gap with a local case splits');
  assert.match(REVISE, /A correction to wrong or stale text is made wherever the text sits, the root file included, since it adds nothing, except in what house ships/, 'a correction never edits a house file in place');
  assert.match(REVISE, /A wrap-up names such a deviation in its report and does not record it/, 'a wrap-up never sets a house rule aside unasked');
  assert.match(SKILL, /written in general terms with none of this repo's scripts, commands, data, vendors or purpose/, 'wrap-up itself carries the public-issue guard');
  assert.match(SKILL, /outside what house ships: commit it in the pull request/, 'a doc update never covers a house file');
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
  assert.match(LIVE_FILE, /leave the worktree first \(keep it\)/, 'an isolated session leaves the worktree before writing the live file');
  assert.match(LIVE_FILE, /The directory is in the main checkout, never inside a worktree/, 'the live file is not written in a worktree');
});

test('the handbook documents both settings and the extension file', () => {
  assert.match(HANDBOOK, /`Handoff: CURRENT\.md`/);
  assert.match(HANDBOOK, /`Merge: explicit`/);
  assert.match(HANDBOOK, /`\.claude\/wrap-up\.md`/);
});

test('every path ends by naming the session: a /rename command, copied as the last tool call and printed as the last thing in the reply', () => {
  assert.match(SKILL, /## 10\. Verify, report, and name the session/);
  assert.match(SKILL, /`\/rename <name>`/, 'the command is the built-in rename');
  assert.match(SKILL, /alone in its own fenced code block/, 'the command is printed in a fenced block');
  assert.match(SKILL, /`pbcopy`.*`wl-copy`.*`xclip -selection clipboard`.*`clip\.exe`/s, 'the clipboard tools per platform are named');
  assert.match(SKILL, /Claude cannot run the command itself/);
  assert.match(SKILL, /clipboard write the last tool call of the wrap-up/, 'the clipboard write is the last tool call, since it replaces what was copied');
  assert.match(SKILL, /The clipboard write ends the tool calls, not the reply\./, 'the report and the block still come after it, in the final reply');
  assert.match(SKILL, /A reply that only says the command is on the clipboard\s+has dropped the report/, 'a reply with no report is named as a miss');
  assert.match(SKILL, /the report above in full/, 'the final reply repeats the whole report');
  assert.match(SKILL, /nothing after the block/, 'the fenced block ends the reply');
  assert.match(SKILL, /A general preference to leave the clipboard alone does not cover this write/, 'the step asks for the write, so the preference does not stop it');
  const path = SKILL.slice(SKILL.indexOf('## Default path'), SKILL.indexOf('## 1. Stop'));
  assert.match(path, /says so in one line, names\s+the session as step 10 does \(the clipboard write, then the fenced block\), and stops/, 'the read-only stop names the session where the short path is decided');
  assert.match(SKILL, /The read-only stop names the session too, with its one line in place\s+of the report/, 'step 10 agrees with the short path');
});

test('the continuing path ends its report with a To continue section before the rename block', () => {
  const step = SKILL.slice(SKILL.indexOf('## 10. Verify, report, and name the session'));
  const section = step.indexOf('**To continue**');
  assert.ok(section > -1, 'the section is named');
  assert.ok(section < step.indexOf('Then name the session'), 'it comes before the rename block');
  assert.match(step, /To continue.*when.*where.*what to say.*how it closes/i, 'it has the four parts');
  assert.match(step, /merge path and the read-only stop skip it/, 'only the continuing path gets it');
});

test('a public repo gets the comment-switch check before a Linear issue is named there', () => {
  assert.match(SKILL, /Before anything in a public repo names a Linear issue, or a Linear issue or comment links to a public repo's pull request or issue, make the comment-switch check/);
  assert.match(SKILL, /Until the person confirms the switch is off, write neither\./);
  assert.match(SKILL, /with no ID or link, and the report gives the ID/, 'the handoff pointer does not leak past the check');
});

test('a Linear comment links nothing in a public repo before the comment switch is confirmed off (#1035)', () => {
  assert.match(SKILL, /Put no link to a public repo's pull request or issue in it, or in a handoff comment \(step 9\), until the person confirms the comment switch is off \(step 4\)/);
});

test('the handoff pointer cannot finish an open Linear issue at merge', () => {
  assert.match(SKILL, /such as `Full handoff: part of ENG-123`/);
  assert.match(SKILL, /Never write `Linear issue ENG-123` there/);
});

test('a Linear status the automation did not move is set by hand', () => {
  assert.match(SKILL, /where the pull request was not linked or the status did not move, set it yourself/);
});

// The skill reads its references on demand, so a file the body does not name is
// never read, and a name with no file sends the session nowhere.
function referenceFindings(skillDir) {
  const body = readFileSync(join(skillDir, 'SKILL.md'), 'utf8');
  const named = new Set([...body.matchAll(/references\/[\w./-]*\.md/g)].map((m) => m[0]));
  const dir = join(skillDir, 'references');
  const files = existsSync(dir) ? readdirSync(dir).map((f) => `references/${f}`) : [];
  return [
    ...files.filter((f) => !named.has(f)).map((f) => `${f}: not named in SKILL.md`),
    ...[...named].filter((n) => !files.includes(n)).map((n) => `${n}: named in SKILL.md, no such file`),
  ];
}

test('every wrap-up reference file is named in the body, and every file the body names exists', () => {
  const dir = join(HERE, '..', 'plugins', 'house', 'skills', 'wrap-up');
  assert.ok(existsSync(join(dir, 'references')), 'the skill has a references folder');
  assert.deepEqual(referenceFindings(dir), []);
});

test('the reference check fails on an unnamed file and on a broken name (negative control)', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'house-wrap-ref-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'references'));
  writeFileSync(join(dir, 'references', 'kept.md'), 'x\n');
  writeFileSync(join(dir, 'SKILL.md'), 'read `references/gone.md`\n');
  assert.deepEqual(referenceFindings(dir), [
    'references/kept.md: not named in SKILL.md',
    'references/gone.md: named in SKILL.md, no such file',
  ]);
});

test('the body itself keeps the two guards on the live file and the ban on copied verdicts', () => {
  assert.match(SKILL, /The file goes in the main checkout, never inside a worktree, and an existing one moves to `<dir>\/<work>\/archive\/` first/, 'a session that skips the reference still loses no handoff');
  assert.match(SKILL, /Never copy in a gate verdict or a count table/, 'a copied verdict is stale once the tree moves');
});

// #1045: a cloud session refuses the GraphQL commands the steps name.
const GRAPHQL_COMMAND = /`gh (?:pr (?!diff)|issue |label |project |repo view)[^`]*`/g;
const CLOUD_CALLS = {
  'gh pr list': '/pulls?head=',
  'gh pr create': '-F draft=true',
  'gh pr ready': '/ccr/ready_for_review',
  'gh pr checks': '/check-runs?per_page=100',
  'gh pr view': '--jq .body',
  'gh pr edit': '/labels',
  'gh issue list': 'is:issue is:open',
  'gh issue create': "'repos/{owner}/{repo}/issues' -f title=",
  'gh issue close': 'state_reason=not_planned',
};
const cloudFile = () => readFileSync(join(HERE, '..', 'plugins', 'house', 'skills', 'wrap-up', 'references', 'cloud-github.md'), 'utf8').replace(/\s+/g, ' ');
const uncovered = (/** @type {string} */ skill, /** @type {string} */ cloud) =>
  [...new Set([...skill.matchAll(GRAPHQL_COMMAND)].map((m) => m[0].slice(1, -1).split(' ').slice(0, 3).join(' ')))].filter(
    (c) => !(c in CLOUD_CALLS) || !cloud.includes(CLOUD_CALLS[/** @type {keyof typeof CLOUD_CALLS} */ (c)]),
  );

test('every command a cloud session refuses has its gh api call in cloud-github.md', () => {
  assert.ok([...SKILL.matchAll(GRAPHQL_COMMAND)].length > 5, 'the pattern still finds the commands');
  assert.deepEqual(uncovered(SKILL, cloudFile()), []);
  assert.deepEqual(uncovered('`gh pr reopen <N>` and `gh pr ready <N>`', 'no calls'), ['gh pr reopen', 'gh pr ready'], 'negative control');
});

test('a cloud session is sent to the calls before the first step, and told what it cannot do', () => {
  assert.ok(SKILL.indexOf('`references/cloud-github.md`') < SKILL.indexOf('## Default path'));
  assert.match(cloudFile(), /`git push --delete` and `gh api -X DELETE` are both refused/);
  assert.match(cloudFile(), /-f merge_method=squash -f sha=<sha>/, 'the merge is tied to the commit whose checks were read');
  assert.match(cloudFile(), /the count is above zero/, 'no checks is not green');
});
