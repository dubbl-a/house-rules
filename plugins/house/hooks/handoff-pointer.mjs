#!/usr/bin/env node
// SessionStart hook (startup|clear): point a new session at the open handoffs
// on the user's own pull requests.
//
// /house-rules:wrap-up writes a `## Handoff` section into the description of
// the pull request whose work continues (a Linear repo keeps the note on the
// issue and leaves a one-line pointer in that section). A new session in the
// same repo has no way to know that note exists, so this hook lists the open
// pull requests the user authored whose body carries the heading, with the
// worktree each branch lives in, and tells the session to read the note and
// run its resume checks before new work on it. It also lists the live CURRENT.md
// files a repo with `Handoff: CURRENT.md` keeps (found by handoff-files.mjs with
// one local git call, no network, inside what is left of a 4.5 s budget after
// gh), and ends with a line the user can give a fresh session. A handoff
// written as a comment on a tracker issue is not found: it has no fixed marker
// to match and no single call bounds the lookup.
//
// Sessions usually start in the main checkout, so the branch of each pull
// request is mapped to a path through `git worktree list --porcelain`, which
// lists every worktree of the repo from wherever it runs. The one gh call has
// its own timeout (HOUSE_HANDOFF_POINTER_TIMEOUT_MS, default 3000) inside the
// hook's five seconds, so a slow network costs a session nothing but the line.
//
// HOUSE_HANDOFF_POINTER=0 disables the hook. A pointer hook must never cost a
// session anything: no git repo, no gh, offline, a timeout, a malformed
// answer, or any error emits nothing and exits 0. Stdout is the only channel
// the harness reads, and only a JSON object is hook output, so the text is
// carried under hookSpecificOutput.additionalContext (a top-level
// additionalContext is ignored).
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { liveHandoffFiles, mainCheckout, startLine } from './handoff-files.mjs';

const MAX_LINES = 5;
const MAX_FILE_LINES = 3;
const DEFAULT_TIMEOUT_MS = 3000;
const GIT_TIMEOUT_MS = 1500; // each git call; gh's 3 s and the CURRENT.md lookup draw on one 4.5 s budget
const HOOK_BUDGET_MS = 4500; // inside the hook's 5 s, so no call can run the hook out
const HANDOFF_HEADING = /^## Handoff[ \t]*$/m;

function run(cmd, args, cwd, timeout) {
  const res = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] });
  if (res.error || res.status !== 0) throw new Error(`${cmd} failed`);
  return res.stdout;
}

// Branch name to worktree path, from the porcelain blocks.
function worktreesByBranch(porcelain) {
  const map = new Map();
  for (const block of porcelain.split(/\n\n+/)) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
    if (path && branch) map.set(branch, path);
  }
  return map;
}

const oneLine = (s, max) => String(s).replace(/\s+/g, ' ').trim().slice(0, max);

try {
  if (process.env.HOUSE_HANDOFF_POINTER !== '0') {
    let cwd = process.cwd();
    try {
      const input = JSON.parse(readFileSync(0, 'utf8'));
      if (input && typeof input.cwd === 'string' && input.cwd) cwd = input.cwd;
    } catch { /* no payload: the process's own directory */ }
    const override = Number.parseInt(process.env.HOUSE_HANDOFF_POINTER_TIMEOUT_MS, 10);
    const ghTimeout = override > 0 ? Math.min(override, DEFAULT_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;

    const started = Date.now();
    const porcelain = run('git', ['worktree', 'list', '--porcelain'], cwd, GIT_TIMEOUT_MS);
    const worktrees = worktreesByBranch(porcelain);
    let withHandoff = [];
    try {
      const prs = JSON.parse(run('gh', ['pr', 'list', '--author', '@me', '--state', 'open',
        '--json', 'number,title,headRefName,body', '--limit', '100'], cwd, ghTimeout));
      if (Array.isArray(prs)) withHandoff = prs.filter((pr) => pr && Number.isInteger(pr.number) && typeof pr.body === 'string' && HANDOFF_HEADING.test(pr.body));
    } catch { /* no gh or no network: a live CURRENT.md can still be named */ }
    // The local lookup gets what is left of the hook's budget, at most GIT_TIMEOUT_MS.
    const left = HOOK_BUDGET_MS - (Date.now() - started);
    const main = mainCheckout(porcelain);
    const files = main && left > 0 ? liveHandoffFiles(main, Math.min(GIT_TIMEOUT_MS, left)) : [];

    const sections = [];
    if (withHandoff.length > 0) {
      const lines = withHandoff.slice(0, MAX_LINES).map((pr) => {
        const path = worktrees.get(pr.headRefName);
        return `- PR #${pr.number} (${oneLine(pr.title, 80)}) has a handoff; worktree: ${path || 'none'}.`;
      });
      const more = withHandoff.length - lines.length;
      sections.push('Pull requests of yours with a handoff written by /house-rules:wrap-up. For one you are about to work on, read it with `gh pr view <N>`, ' +
        'follow any Linear issue it points to, and run its resume checks before new work on it; the note describes a past tree, so verify it first.\n' +
        lines.join('\n') + (more > 0 ? `\n- and ${more} more (gh pr list --author @me).` : ''));
    }
    if (files.length > 0) {
      const lines = files.slice(0, MAX_FILE_LINES).map((file) => `- ${file}`);
      const more = files.length - lines.length;
      sections.push('Live handoff files (CURRENT.md) written by /house-rules:wrap-up. For one you are about to work on, read it and run its resume checks before new work on it; ' +
        'the note describes a past tree, so verify it first.\n' +
        lines.join('\n') + (more > 0 ? `\n- and ${more} more CURRENT.md in this repo.` : ''));
    }
    if (sections.length > 0) {
      const first = withHandoff.length > 0 ? `PR #${withHandoff[0].number}` : files[0];
      sections.push(`To start a fresh session on one, give it a line such as ${startLine(first)}`);
      const additionalContext = `<house-handoff>\n${sections.join('\n')}\n</house-handoff>`;
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }) + '\n');
    }
  }
} catch {
  // Never block or noise a session over a missing tool, a slow network or a bad answer.
}
process.exit(0);
