// Not a hook: the local handoff lookup and the one sentence about it, shared by
// handoff-pointer.mjs (SessionStart), resume-cost.mjs (SessionStart) and
// idle-cache-hold.mjs (UserPromptSubmit), so the three cannot word it apart.
//
// /house-rules:wrap-up under `Handoff: CURRENT.md` writes the whole handoff to a
// gitignored `<dir>/<work>/CURRENT.md` in the main checkout, one live file per
// workstream, older ones moved to `archive/`. The directory is the repo's own
// choice, so the lookup asks git for ignored, untracked files named CURRENT.md
// and reads nothing else: a local call, no network. The skill gives the file no
// fixed heading, so a non-empty regular file counts as a handoff and an empty
// one does not.
//
// Every failure (not a git repo, no git, a timeout, an unreadable file) yields
// an empty list, never an error.
import { readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BYTES = 1 << 20;
// Dependency and build folders are gitignored too, and a CURRENT.md inside one is not a handoff.
const SKIP_SEGMENTS = new Set(['archive', 'node_modules', '.venv', 'vendor', 'dist', 'build', 'target']);

function run(args, cwd, timeout) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] });
  if (res.error || res.status !== 0) throw new Error('git failed');
  return res.stdout;
}

// The main checkout is the first block of `git worktree list --porcelain`.
export function mainCheckout(porcelain) {
  return /^worktree (.+)$/m.exec(porcelain.split(/\n\n+/)[0] || '')?.[1] || null;
}

// Absolute paths of the live CURRENT.md files under `main`, newest first.
export function liveHandoffFiles(main, timeout) {
  try {
    const names = run(['ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', ':(glob)**/CURRENT.md'], main, timeout).split('\0');
    const found = [];
    for (const name of names) {
      const parts = name.split('/');
      if (parts.at(-1) !== 'CURRENT.md' || parts.some((p) => SKIP_SEGMENTS.has(p)) || name.startsWith('.claude/worktrees/')) continue;
      try {
        const path = join(main, name);
        const st = statSync(path);
        if (st.isFile() && st.size > 0 && st.size <= MAX_BYTES && readFileSync(path, 'utf8').trim()) found.push({ path, mtime: st.mtimeMs });
      } catch { /* unreadable: not a handoff */ }
    }
    return found.sort((a, b) => b.mtime - a.mtime).map((f) => f.path);
  } catch {
    return [];
  }
}

// The same lookup from any directory of the repo, for a hook that has not
// already listed the worktrees.
export function findLiveHandoffs(cwd, timeout) {
  try {
    const main = mainCheckout(run(['worktree', 'list', '--porcelain'], cwd, timeout));
    return main ? liveHandoffFiles(main, timeout) : [];
  } catch {
    return [];
  }
}

export const startLine = (where) => `"Continue from the handoff in ${where}; read it and run its resume checks first."`;

const DIGEST_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'transcript-digest.mjs');
const shellQuote = (s) => `'${s.replaceAll("'", `'\\''`)}'`;

// With no live CURRENT.md, a session that left no handoff can still be read back
// from its transcript, so offer the line that does it. The handoff is only the
// subagent's report into the new session: it is written to no file or comment.
function returnPath(transcriptPath) {
  try {
    const st = statSync(transcriptPath);
    if (!st.isFile() || st.size === 0) return '';
  } catch {
    return '';
  }
  const command = `node ${shellQuote(DIGEST_SCRIPT)} ${shellQuote(resolve(transcriptPath))}`;
  return ' If this session left no handoff, give the new session this line instead: ' +
    `"Have a Sonnet subagent run \`${command}\`, read the file it names, and report back a handoff under 1,000 words: ` +
    'goal, state, decisions and why, what failed, exact values, next step. Check it against the repo before you continue from it." ' +
    'That costs far less than resuming, but loses some exact details.';
}

// The sentence the two stale-session messages end their /clear advice with.
export function handoffSentence(files, transcriptPath) {
  if (files.length > 0) {
    const more = files.length > 1 ? ` (${files.length - 1} more CURRENT.md in this repo)` : '';
    return `A handoff is in ${files[0]}${more}; after /clear, tell the new session ${startLine(files[0])}`;
  }
  return 'After /clear, a new session is pointed at handoffs on your open pull requests, in your newest comment on an open issue, and in live CURRENT.md files; to name one yourself, tell it ' +
    `${startLine('<the pull request, issue or CURRENT.md that holds it>')}` + returnPath(transcriptPath);
}
