// Black-box tests for the SessionStart handoff-pointer hook
// (plugins/house/hooks/handoff-pointer.mjs).
//
// The hook is advisory: every case asserts exit 0, a pointer is a JSON
// hookSpecificOutput.additionalContext on stdout, and silence is empty stdout.
// gh is a stub script on PATH that prints a fixed pull request list, so no case
// touches the network; git is real, run against a throwaway repo with a second
// worktree.

import './tmp-sandbox.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, chmodSync, symlinkSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOOK_PATH = join(HERE, '..', 'plugins', 'house', 'hooks', 'handoff-pointer.mjs');

const DEFAULT_LIMIT_MS = 3000; // the hook's DEFAULT_TIMEOUT_MS, which the override only lowers
const TIMED_OUT = /handoff lookup timed out/;
const GIT = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
let root;
let repo;
let worktree;

const PRS = [
  { number: 41, title: 'Add the export', headRefName: 'feat-export', body: 'Summary\n\n## Handoff\nGoal: ship it\n' },
  { number: 42, title: 'No note here', headRefName: 'feat-plain', body: 'Summary only, mentions ## Handoff inline' },
  { number: 43, title: 'Note, no worktree', headRefName: 'feat-gone', body: '## Handoff\nPointer: ENG-12' },
];

function git(cwd, ...args) {
  const r = spawnSync(GIT, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' },
  });
  assert.equal(r.status, 0, r.stderr);
}

// A directory holding a gh stub that runs `body` (a shell snippet), plus git.
function stubBin(name, body) {
  const bin = join(root, `bin-${name}`);
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\n${body}\n`);
  chmodSync(join(bin, 'gh'), 0o755);
  symlinkSync(GIT, join(bin, 'git'));
  return bin;
}

before(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'house-handoff-pointer-')));
  repo = join(root, 'repo');
  worktree = join(root, 'repo-feat-export');
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'init');
  git(repo, 'worktree', 'add', '-q', '-b', 'feat-export', worktree);
});

after(() => rmSync(root, { recursive: true, force: true }));

function run(bin, { cwd = repo, env = {}, timeout = 15000, nodeArgs = [] } = {}) {
  const childEnv = { ...process.env, PATH: bin, ...env };
  delete childEnv.HOUSE_HANDOFF_POINTER;
  Object.assign(childEnv, env);
  const t0 = Date.now();
  const res = spawnSync(process.execPath, [...nodeArgs, HOOK_PATH], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd }),
    encoding: 'utf8',
    env: childEnv,
    timeout,
  });
  return { status: res.status, stdout: res.stdout, ms: Date.now() - t0 };
}

// On a loaded machine a gh stub can take longer to start than the default limit, and the hook then
// says so (#975). That line is an answer only from a run that lasted as long as the limit.
const timedOutUnderLoad = (r) => r.ms >= DEFAULT_LIMIT_MS && TIMED_OUT.test(r.stdout);

/** Nothing printed, or under load the timeout line and nothing beside it. */
function assertSilent(r, message) {
  if (timedOutUnderLoad(r)) assert.equal(ctxOf(r).split('\n').length, 3, message);
  else assert.equal(r.stdout, '', message);
}

const listing = (prs) => `/bin/cat <<'JSON'\n${JSON.stringify(prs)}\nJSON`;

test('names each open PR with a handoff heading, with its worktree or none', () => {
  const r = run(stubBin('match', `[ "$1" = pr ] && echo "$@" > "${join(root, 'gh-args')}"\n${listing(PRS)}`));
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
  const ctx = out.hookSpecificOutput.additionalContext;
  assert.match(ctx, new RegExp(`PR #41 \\(Add the export\\) has a handoff; worktree: ${worktree}\\.`));
  assert.match(ctx, /PR #43 \(Note, no worktree\) has a handoff; worktree: none\./);
  assert.doesNotMatch(ctx, /#42/);
  assert.match(ctx, /gh pr view/);
  assert.match(ctx, /Linear/);
  assert.match(ctx, /resume checks/);
});

test('asks gh for the open PRs authored by the user, with the fields it reads', () => {
  const args = readFileSync(join(root, 'gh-args'), 'utf8');
  assert.match(args, /pr list --author @me --state open --json number,title,headRefName,body --limit 100$/m);
});

test('works from the main checkout and from a linked worktree', () => {
  const bin = stubBin('both', listing(PRS));
  for (const cwd of [repo, worktree]) {
    const r = run(bin, { cwd });
    if (!timedOutUnderLoad(r)) assert.match(r.stdout, /PR #41/, cwd);
  }
});

test('caps the list and says how many more there are', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ number: 100 + i, title: `t${i}`, headRefName: `b${i}`, body: '## Handoff' }));
  const ctx = JSON.parse(run(stubBin('many', listing(many))).stdout).hookSpecificOutput.additionalContext;
  assert.equal((ctx.match(/has a handoff/g) || []).length, 5);
  assert.match(ctx, /and 3 more/);
});

test('stays silent when no PR carries a handoff heading', () => {
  const r = run(stubBin('none', listing([PRS[1]])));
  assert.equal(r.status, 0);
  assertSilent(r);
});

test('stays silent when gh is not installed', () => {
  const bin = join(root, 'bin-nogh');
  mkdirSync(bin, { recursive: true });
  symlinkSync(GIT, join(bin, 'git'));
  const r = run(bin);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('stays silent when gh fails, as offline or signed out', () => {
  const r = run(stubBin('fail', 'echo "could not resolve host" >&2\nexit 1'));
  assert.equal(r.status, 0);
  assertSilent(r);
});

test('stays silent when gh answers with something that is not JSON', () => {
  const r = run(stubBin('junk', 'echo "not json"'));
  assert.equal(r.status, 0);
  assertSilent(r);
});

test('stays silent outside a git repo', () => {
  const r = run(stubBin('norepo', listing(PRS)), { cwd: root });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('stays silent when disabled with HOUSE_HANDOFF_POINTER=0', () => {
  const r = run(stubBin('off', listing(PRS)), { env: { HOUSE_HANDOFF_POINTER: '0' } });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('gives up on a slow gh at its own timeout, well inside the hook timeout, and says so in one line', () => {
  const t0 = Date.now();
  // The stub ignores SIGTERM, so only a forced kill ends it before the sleep does.
  const r = run(stubBin('slow', `trap '' TERM\nexec /bin/sleep 20`), { env: { HOUSE_HANDOFF_POINTER_TIMEOUT_MS: '300' } });
  assert.equal(r.status, 0);
  const lines = ctxOf(r).split('\n').slice(1, -1);
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], TIMED_OUT);
  assert.match(lines[0], /`gh pr list --author @me`.*`gh issue list --state open`/);
  assert.ok(Date.now() - t0 < 5000, 'returned before the 5 s hook timeout');
});

test('still runs when the payload is empty, using its own directory', () => {
  const bin = stubBin('nopayload', listing(PRS));
  const res = spawnSync(process.execPath, [HOOK_PATH], { input: '', encoding: 'utf8', cwd: repo, env: { ...process.env, PATH: bin } });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /PR #41/);
});

// Issue-comment handoffs: one `gh api graphql` call, answered here by the stub
// (the pull request list answers any other gh call).
const comment = (login, body) => ({ author: { login }, body });
const issue = (number, title, ...comments) => ({ number, title, comments: { nodes: comments } });
const graphql = (nodes, me = 'aaron') => ({ data: { viewer: { login: me }, repository: { issues: { nodes } } } });
const ISSUES = graphql([
  issue(7, 'Research the export', comment('aaron', 'older chatter'), comment('aaron', '## Handoff\nGoal: ship it\n')),
  issue(8, 'Handoff by someone else', comment('mallory', '## Handoff\nGoal: not mine\n')),
  issue(9, 'Heading only inline', comment('aaron', 'mentions ## Handoff inline')),
]);
const graphqlBin = (name, answer, prs = []) => stubBin(name,
  `if [ "$1" = api ]; then echo "$@" > "${join(root, `gh-api-${name}`)}"\n${answer}\nelse\n${listing(prs)}\nfi`);
const json = (value) => `/bin/cat <<'JSON'\n${JSON.stringify(value)}\nJSON`;

test('names an open issue where the user wrote a handoff comment, and only that one', () => {
  const r = run(graphqlBin('issue-hit', json(ISSUES)));
  assert.equal(r.status, 0);
  const ctx = ctxOf(r);
  assert.match(ctx, /Issue #7 \(Research the export\) has a handoff comment\./);
  assert.doesNotMatch(ctx, /#8|#9/);
  assert.match(ctx, /gh issue view <N> --comments/);
  assert.match(ctx, /resume checks/);
  assert.ok(ctx.includes('"Continue from the handoff in issue #7; read it and run its resume checks first."'), ctx);
});

test('asks for open issues of this repo with the last few comments of each, in one call', () => {
  const args = readFileSync(join(root, 'gh-api-issue-hit'), 'utf8');
  assert.match(args, /^api graphql -F owner=\{owner\} -F name=\{repo\} -f query=/);
  assert.match(args, /states: OPEN/);
  assert.match(args, /first: 20/);
  assert.match(args, /comments\(last: 3\)/);
});

test('lists issue and pull request handoffs together, the pull request first in the start line', () => {
  const ctx = ctxOf(run(graphqlBin('issue-and-pr', json(ISSUES), PRS)));
  assert.match(ctx, /PR #41 \(Add the export\) has a handoff/);
  assert.match(ctx, /Issue #7 \(Research the export\) has a handoff comment/);
  assert.ok(ctx.includes('"Continue from the handoff in PR #41;'), ctx);
});

test('caps the issue list and says how many more there are', () => {
  const many = graphql(Array.from({ length: 8 }, (_, i) => issue(200 + i, `t${i}`, comment('aaron', '## Handoff'))));
  const ctx = ctxOf(run(graphqlBin('issue-many', json(many))));
  assert.equal((ctx.match(/has a handoff comment/g) || []).length, 5);
  assert.match(ctx, /and 3 more/);
});

test('stays silent when no comment of the user carries the heading', () => {
  const r = run(graphqlBin('issue-none', json(graphql([ISSUES.data.repository.issues.nodes[1], ISSUES.data.repository.issues.nodes[2]]))));
  assert.equal(r.status, 0);
  assertSilent(r);
});

// Comments arrive oldest to newest (comments(last: 3)), so a handoff is live only while it is the
// viewer's newest comment on the issue; a later comment of the viewer's retires it.
test('a later comment of the user without the heading retires the handoff, one by someone else does not', () => {
  const nodes = [
    issue(31, 'Newest is the handoff', comment('aaron', 'working on it'), comment('aaron', '## Handoff\nGoal: ship it\n')),
    issue(32, 'Picked up since', comment('aaron', '## Handoff\nGoal: ship it\n'), comment('aaron', 'picked this up, tests pass')),
    issue(33, 'Others commented since', comment('aaron', '## Handoff\nGoal: ship it\n'), comment('mallory', 'thanks, will look')),
  ];
  const ctx = ctxOf(run(graphqlBin('issue-retired', json(graphql(nodes)))));
  assert.match(ctx, /Issue #31 /);
  assert.doesNotMatch(ctx, /#32/);
  assert.match(ctx, /Issue #33 /);
});

test('a failing, junk or slow issue lookup leaves the pull request lines and the exit code as they were', () => {
  for (const [name, answer] of [['fail', 'exit 1'], ['junk', 'echo "not json"'], ['shape', json({ data: null })]]) {
    const ctx = ctxOf(run(graphqlBin(`issue-${name}`, answer, PRS)));
    assert.match(ctx, /PR #41/, name);
    assert.doesNotMatch(ctx, /Issue #/, name);
    assertSilent(run(graphqlBin(`issue-${name}-quiet`, answer)), name);
  }
  // The override is the limit of each gh call, the pull request call included (#857), so it must leave a
  // stub that is slow to start under load, here 0.5 s on purpose, well inside the pull request call's limit.
  const t0 = Date.now();
  const slow = stubBin('issue-slow', `if [ "$1" = api ]; then exec /bin/sleep 20; fi\n/bin/sleep 0.5\n${listing(PRS)}`);
  const r = run(slow, { env: { HOUSE_HANDOFF_POINTER_TIMEOUT_MS: '2000' } });
  assert.equal(r.status, 0);
  assert.match(ctxOf(r), /PR #41/);
  assert.match(ctxOf(r), TIMED_OUT);
  assert.ok(Date.now() - t0 < 5000, 'returned before the 5 s hook timeout');
});

// Each stub marks that it started and answers only once the other has, so a hook that waits for one
// call before it starts the other never gets the first answer.
test('runs the two gh calls at the same time', () => {
  const started = (call) => `"${join(root, 'started-')}${call}"`;
  const meet = (me, other, answer) => `: > ${started(me)}\nwhile [ ! -e ${started(other)} ]; do /bin/sleep 0.05; done\n${answer}`;
  const bin = stubBin('overlap',
    `if [ "$1" = api ]; then\n${meet('api', 'pr', json(ISSUES))}\nelse\n${meet('pr', 'api', listing(PRS))}\nfi`);
  const ctx = ctxOf(run(bin));
  assert.match(ctx, /PR #41/);
  assert.match(ctx, /Issue #7/);
  assert.doesNotMatch(ctx, TIMED_OUT);
});

// The other direction, a slow issue call, is in the failing, junk or slow case above.
test('a slow or failing pull request lookup leaves the issue lines, with the full timeout for the issue call', () => {
  const t0 = Date.now();
  const slow = stubBin('pr-slow', `if [ "$1" = api ]; then /bin/sleep 1.5\n${json(ISSUES)}\nelse exec /bin/sleep 20; fi`);
  const ctx = ctxOf(run(slow));
  assert.match(ctx, /Issue #7/);
  assert.match(ctx, TIMED_OUT);
  assert.ok(Date.now() - t0 < 5000, 'returned before the 5 s hook timeout');
  for (const [name, answer] of [['fail', 'exit 1'], ['junk', 'echo "not json"']]) {
    const r = run(stubBin(`pr-${name}`, `if [ "$1" = api ]; then\n${json(ISSUES)}\nelse\n${answer}\nfi`));
    assert.match(ctxOf(r), /Issue #7/, name);
    assert.doesNotMatch(ctxOf(r), /PR #/, name);
  }
});

// CURRENT.md handoffs: a gitignored file in the main checkout, found with a
// local git call. Each case builds its own repo so none inherits another's files.
function repoWith(name, files, ignore = 'handoffs/\n') {
  const dir = join(root, name);
  mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(join(dir, '.gitignore'), ignore);
  git(dir, 'add', '.gitignore');
  git(dir, 'commit', '-q', '-m', 'init');
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

const NOTE = 'Updated 2026-12-14 at abc123\nGoal: ship it\n';
const none = listing([]);
const ctxOf = (r) => JSON.parse(r.stdout).hookSpecificOutput.additionalContext;

test('names a live CURRENT.md with the line to give a fresh session, when no PR has a handoff', () => {
  const dir = repoWith('cur-only', { 'handoffs/export/CURRENT.md': NOTE });
  const r = run(stubBin('cur-only', none), { cwd: dir });
  assert.equal(r.status, 0);
  const ctx = ctxOf(r);
  const file = join(dir, 'handoffs', 'export', 'CURRENT.md');
  assert.ok(ctx.includes(`- ${file}`), ctx);
  assert.ok(ctx.includes(`"Continue from the handoff in ${file}; read it and run its resume checks first."`), ctx);
  assert.doesNotMatch(ctx, /has a handoff/);
});

test('lists pull request handoffs and CURRENT.md files together', () => {
  const dir = repoWith('cur-and-pr', { 'handoffs/a/CURRENT.md': NOTE });
  const ctx = ctxOf(run(stubBin('cur-and-pr', listing(PRS)), { cwd: dir }));
  assert.match(ctx, /PR #41 \(Add the export\) has a handoff/);
  assert.ok(ctx.includes(join(dir, 'handoffs', 'a', 'CURRENT.md')), ctx);
});

test('finds the main checkout CURRENT.md from a linked worktree', () => {
  const dir = repoWith('cur-wt', { 'handoffs/a/CURRENT.md': NOTE });
  const linked = join(root, 'cur-wt-linked');
  git(dir, 'worktree', 'add', '-q', '-b', 'side', linked);
  const ctx = ctxOf(run(stubBin('cur-wt', none), { cwd: linked }));
  assert.ok(ctx.includes(join(dir, 'handoffs', 'a', 'CURRENT.md')), ctx);
});

test('still names a CURRENT.md when gh fails, as offline or signed out', () => {
  const dir = repoWith('cur-offline', { 'handoffs/a/CURRENT.md': NOTE });
  const r = run(stubBin('cur-offline', 'exit 1'), { cwd: dir });
  assert.equal(r.status, 0);
  assert.match(ctxOf(r), /handoffs\/a\/CURRENT\.md/);
});

test('caps the CURRENT.md list and says how many more there are', () => {
  const files = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((w) => [`handoffs/${w}/CURRENT.md`, NOTE]));
  const dir = repoWith('cur-many', files);
  const ctx = ctxOf(run(stubBin('cur-many', none), { cwd: dir }));
  assert.equal((ctx.match(/^- .*CURRENT\.md$/gm) || []).length, 3);
  assert.match(ctx, /and 2 more CURRENT\.md/);
});

test('stays silent when the handoff directory holds no CURRENT.md', () => {
  const dir = repoWith('cur-absent', { 'handoffs/a/notes.md': NOTE });
  const r = run(stubBin('cur-absent', none), { cwd: dir });
  assert.equal(r.status, 0);
  assertSilent(r);
});

test('stays silent on an empty CURRENT.md', () => {
  const dir = repoWith('cur-empty', { 'handoffs/a/CURRENT.md': '  \n\n' });
  assertSilent(run(stubBin('cur-empty', none), { cwd: dir }));
});

test('stays silent on an archived CURRENT.md and one that is not gitignored', () => {
  const dir = repoWith('cur-archived', { 'handoffs/a/archive/CURRENT.md': NOTE, 'docs/CURRENT.md': NOTE });
  const r = run(stubBin('cur-archived', none), { cwd: dir });
  assert.equal(r.status, 0);
  assertSilent(r);
});

test('a failing CURRENT.md lookup costs the pull request lines nothing, and silence otherwise', () => {
  const dir = repoWith('cur-lookup-fails', { 'handoffs/a/CURRENT.md': NOTE });
  const lsFailsBin = (name, ghBody) => {
    const bin = stubBin(name, ghBody);
    rmSync(join(bin, 'git'));
    writeFileSync(join(bin, 'git'), `#!/bin/sh\nif [ "$1" = ls-files ]; then exit 1; fi\nexec "${GIT}" "$@"\n`);
    chmodSync(join(bin, 'git'), 0o755);
    return bin;
  };
  const ctx = ctxOf(run(lsFailsBin('cur-lookup-fails', listing(PRS)), { cwd: dir }));
  assert.match(ctx, /PR #41/);
  assert.doesNotMatch(ctx, /CURRENT\.md/);
  assertSilent(run(lsFailsBin('cur-lookup-fails-quiet', none), { cwd: dir }));
});
