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
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, symlinkSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOOK_PATH = join(HERE, '..', 'plugins', 'house', 'hooks', 'handoff-pointer.mjs');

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

function run(bin, { cwd = repo, env = {}, timeout = 15000 } = {}) {
  const childEnv = { ...process.env, PATH: bin, ...env };
  delete childEnv.HOUSE_HANDOFF_POINTER;
  Object.assign(childEnv, env);
  const res = spawnSync(process.execPath, [HOOK_PATH], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd }),
    encoding: 'utf8',
    env: childEnv,
    timeout,
  });
  return { status: res.status, stdout: res.stdout };
}

const listing = (prs) => `/bin/cat <<'JSON'\n${JSON.stringify(prs)}\nJSON`;

test('names each open PR with a handoff heading, with its worktree or none', () => {
  const r = run(stubBin('match', `echo "$@" > "${join(root, 'gh-args')}"\n${listing(PRS)}`));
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
  const args = spawnSync('cat', [join(root, 'gh-args')], { encoding: 'utf8' }).stdout;
  assert.match(args, /pr list --author @me --state open --json number,title,headRefName,body --limit 100$/m);
});

test('works from the main checkout and from a linked worktree', () => {
  const bin = stubBin('both', listing(PRS));
  assert.match(run(bin, { cwd: repo }).stdout, /PR #41/);
  assert.match(run(bin, { cwd: worktree }).stdout, /PR #41/);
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
  assert.equal(r.stdout, '');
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
  assert.equal(r.stdout, '');
});

test('stays silent when gh answers with something that is not JSON', () => {
  const r = run(stubBin('junk', 'echo "not json"'));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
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

test('gives up on a slow gh at its own timeout, well inside the hook timeout', () => {
  const t0 = Date.now();
  const r = run(stubBin('slow', `exec /bin/sleep 20`), { env: { HOUSE_HANDOFF_POINTER_TIMEOUT_MS: '300' } });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.ok(Date.now() - t0 < 5000, 'returned before the 5 s hook timeout');
});

test('still runs when the payload is empty, using its own directory', () => {
  const bin = stubBin('nopayload', listing(PRS));
  const res = spawnSync(process.execPath, [HOOK_PATH], { input: '', encoding: 'utf8', cwd: repo, env: { ...process.env, PATH: bin } });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /PR #41/);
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
  assert.equal(r.stdout, '');
});

test('stays silent on an empty CURRENT.md', () => {
  const dir = repoWith('cur-empty', { 'handoffs/a/CURRENT.md': '  \n\n' });
  assert.equal(run(stubBin('cur-empty', none), { cwd: dir }).stdout, '');
});

test('stays silent on an archived CURRENT.md and one that is not gitignored', () => {
  const dir = repoWith('cur-archived', { 'handoffs/a/archive/CURRENT.md': NOTE, 'docs/CURRENT.md': NOTE });
  const r = run(stubBin('cur-archived', none), { cwd: dir });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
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
  assert.equal(run(lsFailsBin('cur-lookup-fails-quiet', none), { cwd: dir }).stdout, '');
});
