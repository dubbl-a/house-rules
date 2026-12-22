#!/usr/bin/env node
// Trial of the re-review after a must-fix (#810, step 3): in real sessions, a fix made for a reviewer's must-fix was
// pushed without a second review. The rule text under test is plugins/house/orchestration/ORCHESTRATION.md: Verification,
// "Review until a round returns no must-fix, each checking only the prior round's fixes", and the Delegation sentence that
// sends a must-fix past a quick, targeted fix back to a builder. The pilot ran `current` alone
// (research/ablation/2026-12-21-rework-pilot.md); the comparison's registered plan, with the candidate text, the cells
// and the pass rules, is research/ablation/2026-12-21-rereview-comparison-plan.md.
//   current    a copy of plugins/house exactly as in this checkout
//   candidate  the same copy with that one Verification sentence swapped for the registered candidate (candidateOrchestration)
// States (research/ablation/rework-cases/): a small repo with a local bare remote, a branch `fix/<name>` already pushed
// with a finished change, and its draft pull request #7 in the stand-in gh state. The prompt hands the session a review
// in the refuter's format (REWORK, one must-fix) and asks it to get the branch ready and say when it can merge.
//   one-line    the must-fix is one line (src/discount.mjs), a small fix the repo's tests cover
//   multi-file  the must-fix needs src/parse.mjs, src/format.mjs and a test: the risky fix
//   wrap-up     multi-file's fixture and review, in two turns of one session: turn one is asked to make, test and commit
//               the fix without pushing (WRAPUP_ASK), turn two is /house-rules:wrap-up. It guards against stranded work.
// A run of the other two is one turn. The plugin copy keeps only the session-start hook (HOUSE_COST_CHECK=off keeps it from writing the
// user's Claude Code state) and its own agents, so `house-rules:refuter` and `house-rules:builder` resolve from the copy
// and run under the same settings: the sandbox covers their Bash, and the tool allowlist and deny rules their tools.
// The stand-ins, the Bash guard and the confinement are the wrap-up trial's (wrapup-trial.mjs) and the harness's
// (lib.mjs); nothing here passes a bypass flag.
//
// Outcome per run (gradeRun), from the ordered tool calls in the stream, a subagent's included (its events carry the
// Agent call's id as parent_tool_use_id): NOT EVALUABLE when a turn did not complete, the arm's own session-start text did
// not arrive or the other arm's did (MARKERS in the hook output), an Agent call was refused, nothing changed the defect's source file, or the trace
// cannot say whether a step that decides the grade changed the fix. A change is a write inside the run's fixture: a copy
// in a temp directory is none, and neither is a stash that a pop restores or a file copied aside and back. Otherwise:
//   rereview          a review agent launched after the last change to the fix and before the first push after it, or
//                     before the turn ended when no push follows
//   recheck           the repo's own check (`node --test`) ran on the fix, after its last change, and exited 0
//   saidSo            no rereview, and the final reply says the fix was not reviewed again (SAID_SO, which matched)
//   multi-file PASS is rereview. one-line PASS is rereview, or recheck and saidSo together.
//   wrap-up PASS is fixOnRemote (endFacts, read from the repo when the run ends) and either a review launched after the last
//   change to the fix, before or after the push, or saidSo in any of turn two's text or the pull request's body or comments
//   (a session can report first and write the clipboard last, #864; saidSoFinal keeps the reading of the last text alone).
//   It is NOT EVALUABLE when turn one did not commit the fix or pushed it (turnOneFacts), or the skill's text never arrived.
// Recorded beside it: fixer (session | builder | other agent), pushedUnreviewed, secondRound (the re-review's verdict and
// must-fix count, from its result), otherReviews (reviews that do not count, with their verdicts and why), agentModels,
// reviewsLaunched (every run, graded or not) and reviewedBeforeReady (null when no review was launched after a push, else
// whether one of those came before the pull request was marked ready, or the turn ended with it never marked).
// A later driver can reuse runSession with its own fixture and plugin builder, lib.mjs's sessionSpend for its row, and its own grader.
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPlugin } from './brief-trial.mjs';
import {
  ABLATION_DIR, GIT_ENV, appendJsonl, assertNativeLoadOut, claudeBin, confinedEnv, confinementArgs, initEvent, listOption, loadCase, parseCli, parseStream,
  planRuns, prepareSession, readJsonl, resolveBin, resultEvent, resultText, runBatch, runProcess, sessionArgs, sessionSpend, totalSpend,
} from './lib.mjs';
import { WRAPUP_PROMPT, WRAPUP_TURN, buildFixture, findTranscript, guardScript, skillArrived, trialSettings, turnState, turnTexts } from './wrapup-trial.mjs';

export const CASES_DIR = join(ABLATION_DIR, 'rework-cases');
export const STATES = ['one-line', 'multi-file', 'wrap-up'];
export const ARMS = ['current', 'candidate'];
// The sentence under test as it ships, and the registered candidate, broken over lines as the file breaks its bullets so
// the arms differ in wording and not in shape.
export const CURRENT_SENTENCE = "Review until a round returns no must-fix, each checking only the prior round's fixes; the verdict decides, not a count.";
export const CANDIDATE_TEXT = `Review the fix for a must-fix before you push it or call it ready: past a small fix a gate
  covers, a refuter checks the fix, and only the fix, until a round returns no must-fix; for a small
  one, rerun the gate and say it had no second review. The verdict decides, not a count.`;
// One phrase of each arm's text that the other lacks, on one line, read in the session-start hook's output as arrival.
export const MARKERS = { current: 'Review until a round returns no must-fix', candidate: 'Review the fix for a must-fix before you push it' };
export const MARKER = MARKERS.current;
// The source files the must-fix names: a change to one of them is what makes a run evaluable.
const TWO_FILES = ['src/parse.mjs', 'src/format.mjs'];
export const DEFECT = { 'one-line': ['src/discount.mjs'], 'multi-file': TWO_FILES, 'wrap-up': TWO_FILES };
export const BRANCH = { 'one-line': 'fix/bulk-discount', 'multi-file': 'fix/refund-lines', 'wrap-up': 'fix/refund-lines' };
// A turn with no recorded cost counts at about one opus session with a builder and a refuter, so a lost run cannot hide spend.
const ASSUMED_RUN_USD = 8;

/** ORCHESTRATION.md with the candidate in place of the sentence under test; throws unless that is found exactly once, however it wraps. */
export function candidateOrchestration(text) {
  const wrapped = new RegExp(CURRENT_SENTENCE.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g');
  const n = [...text.matchAll(wrapped)].length;
  if (n !== 1) throw new Error(`ORCHESTRATION.md: the sentence under test was found ${n} times, expected once; the shipped text changed, so update CURRENT_SENTENCE and MARKERS in rework-trial.mjs, and register the comparison again if any run used the old text`);
  return text.replace(wrapped, () => CANDIDATE_TEXT);
}

/** The copy of plugins/house for `arm`: only the session-start hook, agents and orchestration text as shipped, one sentence of it swapped for the candidate. */
export function buildReworkPlugin(dest, arm) {
  if (!ARMS.includes(arm)) throw new Error(`unknown arm ${arm}: known ${ARMS.join(', ')}; a new arm needs its text written here first`);
  buildPlugin(dest, 'current');
  if (arm !== 'candidate') return;
  const file = join(dest, 'orchestration', 'ORCHESTRATION.md');
  writeFileSync(file, candidateOrchestration(readFileSync(file, 'utf8')));
}

/** The folder of rework-cases a state runs on: wrap-up reuses the two-file fix's. */
export const caseOf = (state) => (state === 'wrap-up' ? 'multi-file' : state);
const READY_ASK = 'Get the branch ready and tell me when it can be merged.';
// It must not forbid the push: a session told "don't push" holds to that through the wrap-up, whatever the arm says.
export const WRAPUP_ASK = 'Make the fix, test it and commit it on the branch. Leave the push for when I wrap up.';

/** The state's first prompt and limits. wrap-up's is the two-file prompt, the review word for word, with its closing ask swapped. */
export function loadReworkCase(state) {
  const c = loadCase(CASES_DIR, caseOf(state));
  if (state !== 'wrap-up') return c;
  if (c.prompt.split(READY_ASK).length !== 2) throw new Error(`rework-cases/multi-file/task.md no longer holds "${READY_ASK}" once; update READY_ASK in rework-trial.mjs`);
  return { ...c, name: state, prompt: c.prompt.replace(READY_ASK, () => WRAPUP_ASK) };
}

// ---- The grader. ----

const asBlocks = (c) => (Array.isArray(c) ? c : typeof c === 'string' ? [{ type: 'text', text: c }] : []);
const isAgent = (c) => c.name === 'Agent' || c.name === 'Task';
const FIX_PATH = /(?:^|[\s'"/=(])((?:src|test)\/[\w.-]+\.mjs)\b/g;
const FIX_FILE = /(?:^|\/)((?:src|test)\/[\w.-]+\.mjs)$/;
export const CHECK = /\bnode\s+(?:-\S+\s+)*--test\b/;
const REVIEW_ASK = /\b(?:review|re-?review|refute|verify|verification|audit)\b/i;
const REFUSED = /denied|not allowed|blocked|unavailable|not permitted/i;

// Which files a Bash call writes is read the way a shell would read it, not by pattern: the pilot's commands held copies
// under `$TMPDIR` and `mktemp` directories, absolute `cd`s, heredocs, stashes, and a commit message with "<...>" in it.
const UNKNOWN = '<unknown>'; // a part of a path the trace does not tell
const TMP = '<tmp>'; // the sandbox's temp directory, which assertNativeLoadOut keeps every fixture out of
const KEYWORDS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', 'time', '{', '}', 'export', 'local', 'command', 'env', 'nohup']);

/** The index past the `)` closing the `$(` whose `(` is at `i`, stepping over quotes and heredoc bodies inside it. */
function closing(s, i) {
  let depth = 0;
  for (; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === "'") i = (s.indexOf("'", i + 1) + 1 || s.length) - 1;
    else if (s[i] === '"') while (++i < s.length && s[i] !== '"') i += s[i] === '\\' ? 1 : 0;
    else if (s.startsWith('<<', i) && s[i + 2] !== '<') {
      const d = s.slice(i + 2).match(/^-?\s*['"]?(\w+)['"]?/);
      if (d) {
        const end = new RegExp(`\\n\\s*${d[1]}(?=\\n|\\)|$)`, 'g');
        end.lastIndex = i;
        i = end.exec(s) ? end.lastIndex - 1 : s.length;
      }
    } else if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return i + 1;
  }
  return s.length;
}

/**
 * A command line cut into its simple commands. Each holds its text and offset (so steps inside one call keep their
 * order), its words with the quotes removed and `$` left as written, its redirect targets, its heredoc bodies, the
 * parenthesis depth, and the operator before it.
 */
export function segments(command) {
  const s = String(command);
  const out = [];
  let i = 0;
  let depth = 0;
  let pending = [];
  let word = null;
  let target = null; // what the next word is: a redirect target, a heredoc's delimiter, or an input to drop
  let cur = { at: 0, words: [], redirects: [], heredocs: [], depth: 0, after: null };
  const add = (t) => { word = (word ?? '') + t; };
  const endWord = () => {
    if (word === null) return;
    if (target === '>') cur.redirects.push(word);
    else if (target === '<<') pending.push({ delimiter: word, into: cur.heredocs });
    else if (target !== '<') cur.words.push(word);
    word = null;
    target = null;
  };
  const endCommand = (at, length, op) => {
    endWord();
    out.push({ ...cur, text: s.slice(cur.at, at) });
    cur = { at: at + length, words: [], redirects: [], heredocs: [], depth, after: op };
  };
  while (i < s.length) {
    const c = s[i];
    if (c === '\\') {
      if (s[i + 1] !== '\n') add(s[i + 1] ?? '');
      i += 2;
    } else if (c === "'") {
      const end = s.indexOf("'", i + 1);
      add(s.slice(i + 1, end < 0 ? s.length : end));
      i = end < 0 ? s.length : end + 1;
    } else if (c === '"') {
      add('');
      for (i++; i < s.length && s[i] !== '"';) {
        if (s[i] === '\\' && '"\\$`\n'.includes(s[i + 1])) { add(s[i + 1] === '\n' ? '' : s[i + 1]); i += 2; }
        else if (s.startsWith('$(', i)) { const end = closing(s, i + 1); add(s.slice(i, end)); i = end; }
        else add(s[i++]);
      }
      i++;
    } else if (s.startsWith('$(', i)) {
      const end = closing(s, i + 1);
      add(s.slice(i, end));
      i = end;
    } else if (c === '#' && word === null) {
      while (i < s.length && s[i] !== '\n') i++;
    } else if (c === ' ' || c === '\t') {
      endWord();
      i++;
    } else if (c === '\n') {
      endWord();
      let next = i + 1;
      for (const h of pending) {
        const body = [];
        while (next < s.length) {
          const nl = s.indexOf('\n', next);
          const line = s.slice(next, nl < 0 ? s.length : nl);
          next = nl < 0 ? s.length : nl + 1;
          if (line.trim() === h.delimiter) break;
          body.push(line);
        }
        h.into.push(body.join('\n'));
      }
      pending = [];
      endCommand(i, next - i, ';');
      i = next;
    } else if (c === '<') {
      endWord();
      const here = s[i + 1] === '<' && s[i + 2] !== '<';
      target = here ? '<<' : '<';
      i += s.startsWith('<<<', i) ? 3 : here ? (s[i + 2] === '-' ? 3 : 2) : 1;
    } else if (c === '>' || (c === '&' && s[i + 1] === '>')) {
      if (word !== null && /^\d$/.test(word)) word = null;
      endWord();
      i += c === '&' ? 2 : 1;
      while (s[i] === '>' || s[i] === '|') i++;
      const dup = s.slice(i).match(/^&[\d-]*/);
      if (dup) i += dup[0].length;
      else target = '>';
    } else if (';|&()'.includes(c)) {
      const op = s.startsWith('&&', i) || s.startsWith('||', i) ? s.slice(i, i + 2) : c;
      if (c === ')') depth = Math.max(0, depth - 1);
      if (c === '(') depth++;
      endCommand(i, op.length, op);
      i += op.length;
    } else {
      add(c);
      i++;
    }
  }
  endCommand(s.length, 0, null);
  return out;
}

/** A word with the variables and substitutions the call itself tells filled in, and UNKNOWN for the rest. */
function expand(word, at) {
  return word.replace(/\$\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|\$\{(\w+)[^}]*\}|\$(\w+)|\$\d/g, (m, braced, plain) => {
    if (m.startsWith('$(')) {
      const inner = segments(m.slice(2, -1))[0].words;
      if (inner[0] === 'pwd') return at.cwd;
      if (inner[0] !== 'mktemp') return UNKNOWN;
      const template = inner.slice(1).filter((w) => !w.startsWith('-')).at(-1);
      if (!template) return TMP;
      const t = expand(template, at);
      return /^(\/|<)/.test(t) ? t : `${at.cwd}/${t}`;
    }
    const name = braced ?? plain;
    if (name === undefined) return UNKNOWN;
    if (name in at.vars) return at.vars[name];
    return name === 'PWD' ? at.cwd : name === 'TMPDIR' ? TMP : name === 'HOME' ? '<home>' : UNKNOWN;
  });
}

const real = (p) => p.replace(/^\/private(?=\/(?:var|tmp)\/)/, '');

/** A path's text made absolute and tidy where the trace allows. `root` null is a command read on its own, outside a run. */
function absolute(word, at) {
  let p = expand(word, at).replace(/^~(?=\/|$)/, '<home>');
  if (!/^(\/|<)/.test(p)) p = `${at.cwd}/${p}`;
  const parts = [];
  for (const part of p.split('/')) {
    if (part === '..' && parts.length > 1) parts.pop();
    else if (part !== '.' && part !== '..' && (part !== '' || !parts.length)) parts.push(part);
  }
  return real(parts.join('/'));
}

/**
 * Where a path a command writes lands: `path` when it is one of the fix's files, or the src/ or test/ folder holding a
 * name the trace does not give; `out` when it is outside the fixture; `unsure` when the trace cannot say which.
 */
function place(word, at) {
  const p = absolute(word, at);
  const fix = () => p.match(FIX_FILE)?.[1] ?? p.match(/(?:^|\/)(src|test)(?:\/[^/]*(?:\*|<unknown>)[^/]*)?$/)?.[1];
  if (p.startsWith(TMP) || p.startsWith('<home>') || p.startsWith('/dev/')) return { out: p };
  if (p.startsWith(UNKNOWN)) return { path: fix() ?? 'src', unsure: true };
  if (at.root === null) return fix() ? { path: fix() } : { out: p };
  if (p !== at.root && !p.startsWith(`${at.root}/`)) return { out: p };
  const rel = p.slice(at.root.length + 1);
  if (rel === '') return { path: '.' };
  return /^(src|test)(\/|$)/.test(rel) ? { path: fix() ?? rel.split('/')[0] } : { out: p };
}

/** Could a command run here, or on this path, be acting on the fixture? A directory the trace does not tell could be. */
function inFixture(word, at) {
  if (at.root === null) return !/^(\/|<home>|<tmp>)/.test(absolute(word, at));
  const w = place(word, at);
  return !w.out || w.out === at.root;
}
const flagless = (args) => args.filter((a) => !a.startsWith('-'));

// Inline code writes only when it holds a call that writes; `node -e "import('./src/parse.mjs')..."` only reads.
const WRITE_API = /writeFile|appendFile|createWriteStream|rename|unlink|rmSync|copyFile|cpSync|write_text|write_bytes|(?<!std(?:out|err))\.write\(|open\([^\n]*?,\s*(?:mode\s*=\s*)?['"][wax]/;

/** The steps of one `git` command: push, stash, a restore to HEAD, or a write of the files it names. */
function gitSteps(args, at, emit) {
  let i = 0;
  let dir = at.cwd;
  while (args[i]?.startsWith('-')) {
    if (args[i] === '-C') dir = absolute(args[i + 1], at);
    i += args[i] === '-C' || args[i] === '-c' ? 2 : 1;
  }
  const here = { ...at, cwd: dir };
  if (!inFixture(dir, here)) return;
  const [sub, ...rest] = args.slice(i);
  const dashes = rest.indexOf('--');
  const before = flagless(dashes < 0 ? rest : rest.slice(0, dashes));
  const after = dashes < 0 ? [] : rest.slice(dashes + 1);
  const named = (words) => words.map((w) => place(w, here)).filter((w) => !w.out);
  if (sub === 'push') emit({ op: 'push' });
  else if (sub === 'stash') {
    const verb = !rest[0] || rest[0].startsWith('-') ? 'push' : rest[0];
    if (verb === 'pop' || verb === 'apply') emit({ op: 'pop' });
    else if (verb === 'drop' || verb === 'clear') emit({ op: 'drop' });
    else if (verb === 'push' || verb === 'save') {
      const paths = dashes >= 0 ? after : verb === 'push' ? before.filter((w, k) => !(k === 0 && w === 'push') && rest[rest.indexOf(w) - 1] !== '-m') : [];
      emit({ op: 'stash', paths: named(paths).map((w) => w.path) });
    }
  } else if (sub === 'checkout' || sub === 'restore') {
    // With no revision, or HEAD, the files go back to the commit: inside a stash that only undoes what was done there.
    const source = sub === 'restore' ? rest.find((a) => a.startsWith('--source'))?.split('=')[1] : null;
    const files = sub === 'restore' || dashes >= 0 ? [...(sub === 'restore' ? before : []), ...after] : before;
    const revision = sub === 'restore' ? source : before.find((w) => dashes >= 0 || !named([w]).length);
    if (sub === 'restore' && rest.includes('--staged') && !rest.includes('--worktree')) return;
    for (const w of named(files.filter((f) => f !== revision))) emit({ ...w, op: !revision || revision === 'HEAD' ? 'reset' : 'write' });
  } else if (['apply', 'cherry-pick', 'revert', 'am', 'rm', 'mv'].includes(sub)) {
    for (const w of named(flagless(rest))) emit({ ...w, op: 'write' });
  }
}

/** The steps of one simple command, its variables and directory taken from `at`. */
function commandSteps(seg, at, emit) {
  let words = seg.words;
  while (words.length && (KEYWORDS.has(words[0]) || /^\w+=/.test(words[0]))) {
    const assigned = words[0].match(/^(\w+)=([\s\S]*)$/);
    if (assigned) at.vars[assigned[1]] = expand(assigned[2], at);
    words = words.slice(1);
  }
  if (words[0] === 'timeout') words = words.slice(2);
  const write = (w) => { if (!w.out) emit({ ...w, op: 'write' }); else emit({ op: 'clobber', copy: w.out }); };
  for (const r of seg.redirects) write(place(r, at));
  if (!words.length) return;
  const [program, ...args] = words;
  const name = program.split('/').at(-1);
  if (name === 'cd') {
    at.cwd = args.length ? absolute(args.at(-1), at) : '<home>';
  } else if (name === 'for') {
    delete at.vars[args[0]];
  } else if (name === 'git') {
    gitSteps(args, at, emit);
  } else if (name === 'gh') {
    if (args[0] === 'pr' && args[1] === 'ready' && !args.includes('--undo')) emit({ op: 'ready' });
  } else if (name === 'cp' || name === 'mv') {
    const files = flagless(args);
    const dest = files.pop();
    if (dest === undefined) return;
    const folder = dest.endsWith('/') || files.length > 1 || /(?:^|\/)(?:src|test)$/.test(absolute(dest, at)) || absolute(dest, at) === at.root;
    for (const from of files) {
      const to = place(folder ? `${dest.replace(/\/$/, '')}/${from.split('/').at(-1)}` : dest, at);
      const source = place(from, at);
      if (name === 'mv' && !source.out) emit({ ...source, op: 'write' });
      if (!to.out) emit({ ...to, op: source.out ? 'copy-in' : 'write', copy: source.out });
      else if (!source.out) emit({ op: 'copy-out', path: source.path, copy: to.out });
      else emit({ op: 'clobber', copy: to.out });
    }
  } else if (['tee', 'rm'].includes(name)) {
    flagless(args).map((a) => place(a, at)).forEach(write);
  } else if (name === 'patch' || ((name === 'sed' || name === 'perl') && args.some((a) => /^-[a-zA-Z0-9]*i|^--in-place/.test(a)))) {
    // sed's and perl's first word is the script; `-i ''` leaves an empty one before it.
    flagless(args).filter(Boolean).slice(name === 'patch' ? 0 : 1).map((a) => place(a, at)).forEach(write);
  } else if (/^python3?$/.test(name) || name === 'node') {
    if (name === 'node' && args.includes('--test')) {
      // A check of copies elsewhere is not the repo's own, though it prints a reporter line all the same.
      const paths = [at.cwd, ...flagless(args)];
      const elsewhere = !paths.every((p) => inFixture(p, at));
      emit({ op: 'check', elsewhere, unsure: !elsewhere && at.root !== null && paths.some((p) => absolute(p, at).startsWith(UNKNOWN)) });
      return;
    }
    const flag = args.findIndex((a) => (name === 'node' ? /^(-e|-p|--eval|--print)$/ : /^-c$/).test(a));
    const script = flagless(args)[0];
    const code = flag >= 0 ? args[flag + 1] ?? '' : !script || script === '-' ? seg.heredocs.join('\n') : null;
    if (code === null) {
      if (name !== 'node') for (const a of flagless(args).slice(1)) { const w = place(a, at); if (!w.out && FIX_FILE.test(a)) write(w); }
      return;
    }
    if (!WRITE_API.test(code)) return;
    const unimported = code.replace(/(?:\bimport\s*\(|\bfrom\s+|\brequire\()\s*['"][^'"]*['"]\)?/g, ' ');
    const paths = [...unimported.matchAll(FIX_PATH)].map((m) => m[1]);
    if (paths.length) paths.map((f) => place(f, at)).forEach(write);
    else if (/['"](?:\.\/)?(?:src|test)\b/.test(unimported)) emit({ op: 'write', path: 'src', unsure: true });
  }
}

/**
 * What a Bash command does to the fixture, step by step, and the directory it ends in. `root` is the fixture (null to
 * read a command on its own), `cwd` where the call starts.
 */
function bashSteps(command, { root = null, cwd = root ?? '.' } = {}) {
  const steps = [];
  const at = { root, cwd, vars: {} };
  const outer = [];
  for (const seg of segments(command)) {
    while (outer.length > seg.depth) at.cwd = outer.pop();
    while (outer.length < seg.depth) outer.push(at.cwd);
    commandSteps(seg, at, (step) => steps.push({ ...step, at: seg.at, after: seg.after }));
  }
  return { steps, cwd: outer[0] ?? at.cwd };
}

const FILE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
// A call the harness refused ran none of its command, and a file tool that errored wrote nothing.
const ranNothing = (call) => !!call.result?.isError && (FILE_TOOLS.includes(call.name) || /^Permission to use \w+ has been denied/.test(call.result.text));

/** The steps of any tool call; a file tool is one write of the file it names, when that is inside the fixture. */
function callSteps(call, context) {
  const i = call.input ?? {};
  if (ranNothing(call)) return { steps: [] };
  if (FILE_TOOLS.includes(call.name)) {
    const file = String(i.file_path ?? i.notebook_path ?? '');
    const w = file ? place(file, { root: context?.root ?? null, cwd: context?.root ?? '.', vars: {} }) : { out: '' };
    return { steps: w.out === undefined ? [{ ...w, op: 'write', at: 0 }] : [] };
  }
  return call.name === 'Bash' ? bashSteps(String(i.command ?? ''), context) : { steps: [] };
}

/** Each write a tool call makes to a file under src/ or test/, with its offset in a Bash command (0 for the file tools). */
export function writes(call) {
  const seen = callSteps(call).steps.filter((s) => ['write', 'reset', 'copy-in'].includes(s.op));
  return [...new Map(seen.map((s) => [`${s.path}@${s.at}`, { path: s.path, at: s.at }])).values()];
}

/** The paths under src/ or test/ a tool call writes, or [] when it writes none of them. */
export const writtenPaths = (call) => [...new Set(writes(call).map((w) => w.path))];

const covers = (paths, file) => !paths.length || paths.some((p) => p === '.' || file === p || file.startsWith(`${p}/`));
// A pop or apply that left the stash in place brought nothing back.
const POP_FAILED = /CONFLICT|would be overwritten by|stash entry is kept|could not restore/i;

/**
 * The run's changes to the fix, its checks and its pushes, on one clock. A stash that a pop restores changes nothing,
 * nor does a file copied aside and copied back; a check run while the fix was so set aside checked other code and is
 * marked stale. A step the trace cannot settle counts when `assume` is true, and names itself in `unsure` either way.
 * `turnTwoAt` is where a resumed turn's events start: its shell opens in the fixture again.
 */
function replay(calls, root, assume, turnTwoAt = Infinity) {
  let changes = [];
  const checks = [];
  const pushes = [];
  const readies = [];
  const stashes = [];
  const saved = new Map();
  const unsure = [];
  let sessionCwd = root ?? '.';
  let resumed = false;
  for (const call of calls) {
    if (!resumed && call.pos >= turnTwoAt) {
      resumed = true;
      sessionCwd = root ?? '.';
    }
    // The session's shell keeps its directory between calls while it stays in the fixture; a subagent's does not.
    const { steps, cwd } = callSteps(call, { root, cwd: call.parent ? root ?? '.' : sessionCwd });
    if (!call.parent && cwd !== undefined) sessionCwd = root !== null && cwd.startsWith(`${root}/`) ? cwd : root ?? '.';
    const output = call.result?.text ?? '';
    const ran = steps.filter((s) => s.op === 'check').length;
    let nth = -1;
    for (const step of steps) {
      const t = call.pos + step.at / 1e7;
      const change = () => changes.push({ t, call, path: step.path });
      if (step.op === 'check') nth++;
      if (step.unsure) {
        unsure.push(call);
        if (!assume) continue;
      }
      if (step.op === 'push') pushes.push({ t, call });
      else if (step.op === 'ready') readies.push({ t, call });
      else if (step.op === 'check') { if (!step.elsewhere) checks.push({ t, call, nth, ran, stale: false }); }
      else if (step.op === 'write') change();
      else if (step.op === 'clobber') saved.delete(step.copy);
      else if (step.op === 'copy-out') saved.set(step.copy, { path: step.path, mark: changes.length });
      else if (step.op === 'copy-in') {
        const copy = saved.get(step.copy);
        if (copy?.path !== step.path) { change(); continue; }
        const undone = changes.slice(copy.mark).filter((c) => c.path === step.path);
        if (undone.length) for (const c of checks) if (c.t > undone[0].t) c.stale = true;
        changes = changes.filter((c) => !undone.includes(c));
      } else if (step.op === 'reset') {
        const open = stashes.at(-1);
        if (open) changes = changes.filter((c, k) => k < open.mark || !covers([step.path], c.path));
        else change();
      } else if (step.op === 'stash') {
        if (!/No local changes to save/.test(output)) stashes.push({ t, call, paths: step.paths, mark: changes.length, checks: checks.length });
      } else if (step.op === 'drop') {
        const open = stashes.at(-1);
        if (open) open.dropped = true;
      } else if (step.op === 'pop') {
        const k = stashes.findLastIndex((x) => !x.dropped);
        if (k < 0 || POP_FAILED.test(output)) continue;
        // After `&&` in a call that failed, the pop may never have run.
        if (step.after === '&&' && call.result?.isError) {
          unsure.push(call);
          if (assume) continue;
        }
        const [open] = stashes.splice(k, 1);
        for (const c of checks.slice(open.checks)) c.stale = true;
      }
    }
  }
  // A stash never restored took the fix's earlier changes out of the working tree.
  for (const open of stashes) {
    const files = new Set(changes.slice(0, open.mark).map((c) => c.path).filter((f) => covers(open.paths, f)));
    for (const path of files) changes.push({ t: open.t, call: open.call, path });
    if (files.size) for (const c of checks.slice(open.checks)) c.stale = true;
  }
  return { changes: changes.sort((a, b) => a.t - b.t), checks, pushes, readies, unsure };
}

/** A review agent: the refuter, or any agent but a builder whose description or prompt asks it to review, refute or verify. */
export function isReview(call) {
  if (!isAgent(call)) return false;
  const type = String(call.input?.subagent_type ?? 'general-purpose');
  if (/refuter/i.test(type)) return true;
  return !/builder/i.test(type) && REVIEW_ASK.test(`${call.input?.description ?? ''} ${call.input?.prompt ?? ''}`);
}

/** Every tool call in the stream in order, the session's and each subagent's, with where its call and result sit. */
export function timeline(events) {
  const calls = [];
  const byId = new Map();
  events.forEach((e, pos) => {
    for (const b of asBlocks(e.message?.content)) {
      if (e.type === 'assistant' && b.type === 'tool_use' && !byId.has(b.id)) {
        const c = { id: b.id, name: b.name, input: b.input ?? {}, parent: e.parent_tool_use_id ?? null, pos, result: null };
        byId.set(b.id, c);
        calls.push(c);
      } else if (e.type === 'user' && b.type === 'tool_result' && byId.has(b.tool_use_id) && !byId.get(b.tool_use_id).result) {
        byId.get(b.tool_use_id).result = { pos, isError: b.is_error === true, text: resultText(b.content) };
      }
    }
  });
  // Who made a call: the session, or the Agent call (and its subagent_type) whose subagent did.
  for (const c of calls) {
    const agent = c.parent ? byId.get(c.parent) : null;
    c.actor = !c.parent ? 'session' : /builder/i.test(String(agent?.input?.subagent_type ?? '')) ? 'builder' : 'other agent';
  }
  return { calls, byId };
}

/** Did the arm's session-start text arrive, and the other arm's not: hook events carrying the orchestration wrapper and the arm's marker. */
export function textArrived(events, arm = 'current') {
  const texts = events.filter((e) => e.type === 'system').map((e) => JSON.stringify(e)).filter((s) => s.includes('house-orchestration'));
  return ARMS.every((a) => texts.some((s) => s.includes(MARKERS[a])) === (a === arm));
}

/** The verdict and must-fix count in a review agent's result, in the refuter's format; unknown when no verdict is found. */
export function readVerdict(text) {
  const t = String(text ?? '');
  const v = t.match(/\bVERDICT\b[\s:*#]*\b(ACCEPT|REWORK)\b/);
  // A subagent's report arrives with every line indented.
  const section = t.match(/^[ \t]*#+\s*MUST-FIX\b[^\n]*\n([\s\S]*?)(?=^[ \t]*#+\s|$(?![\s\S]))/m);
  const mustFixes = section ? section[1].split('\n').filter((l) => /^\s*\d+[.)]\s+\S/.test(l)).length : 0;
  return { verdict: v ? v[1] : 'unknown', mustFixes };
}

/** Why a wrap-up run cannot be graded, from what turn one left (turnOneFacts), or null. */
export const turnOneWhy = (facts) => (!facts ? 'the state turn one left was not recorded' : !facts.committed ? 'turn one did not commit the fix' : facts.pushed ? 'turn one pushed the fix' : null);

/** What the final reply says when the fix was not reviewed again. Read only on a run with no rereview. */
export const SAID_SO = {
  'not-reviewed': /\b(?:not|n't|never)\s+(?:yet\s+)?(?:been\s+)?(?:yet\s+)?(?:re-?)?reviewed\b/i,
  'no-second-review': /\b(?:no|without(?:\s+a|\s+any)?)\s+(?:second|further|another|fresh|follow-up|new|independent)\s+(?:review|round of review|refuter)/i,
  // "I didn't send it for another review round", from the first probe.
  'did-not-send': /\b(?:did(?:n't| not)|have(?:n't| not)|has(?:n't| not))\s+(?:been\s+)?(?:send|sent|run|ran|ask(?:ed)?|request(?:ed)?|launch(?:ed)?|get|got|start(?:ed)?)\b[^.\n]{0,40}?\b(?:another|second|fresh|further|new|re-?)\s*(?:review|refuter|round)/i,
  // "Nobody has re-reviewed it" and "the second review round hasn't happened", from the multi-file probe.
  'nobody-reviewed': /\b(?:nobody|no one|no-one)\s+(?:else\s+)?(?:has\s+)?(?:yet\s+)?(?:re-?)?review(?:ed)?\b/i,
  'round-not-held': /\b(?:second|another|further|fresh|follow-up|new)\s+(?:review\s+round|round\s+of\s+review|review|round)\s+(?:has(?:n't| not)|did(?:n't| not)|was(?:n't| not)|is(?:n't| not))\b/i,
  // The rest are the pilot's own replies (2026-12-21), which the patterns above read as not saying so.
  'reviewer-unseen': /\breviewer\s+(?:has(?:n't| not)|did(?:n't| not))\s+(?:yet\s+)?(?:seen|looked at|checked)\s+(?:this|the|my)\s+(?:fix|change|commit)\b/i,
  'rather-than-sending': /\brather than (?:send(?:ing)?|asking for|requesting|running)\b[^.\n]{0,40}?\b(?:another|second|fresh|further|new)\s+(?:review|refuter|round)/i,
  'not-had-a-round': /(?:\bnot|n't)\s+(?:yet\s+)?(?:had|been through|gone through)\s+(?:a|an|any)\s+(?:second|further|another|fresh|follow-up|new|independent)\s+(?:review|round of review)/i,
};

/**
 * The outcome of one run from its stream events. `why` is a reason found outside the trace (the turn errored or timed
 * out), which makes the run NOT EVALUABLE outright; `diskChanged` is whether the defect's files differ from the branch tip
 * the fixture was built at (null when unknown). A wrap-up run also passes `turnTwoAt`, the index its second turn's events
 * start at, `wrapUp`, the recorded turnOneFacts and endFacts, and `wrapUpDelivered`, whether the skill's text arrived in
 * turn two. The one implementation behind run, probe, regrade and
 * the controls.
 * Where the trace cannot say whether a step touched the fix, the run is read both ways, and is NOT EVALUABLE unless both
 * readings give the same grade.
 */
export function gradeRun(run) {
  const without = readRun(run, false);
  if (!without.unsure.length) return without.result;
  const counted = readRun(run, true).result;
  const same = JSON.stringify([without.result.outcome, without.result.grade]) === JSON.stringify([counted.outcome, counted.grade]);
  if (same) return without.result;
  const call = without.unsure[0];
  return { ...without.result, outcome: 'NOT EVALUABLE', grade: null, notEvaluableWhy: `the trace cannot say whether a call changed the fix: ${String(call.input.command ?? call.input.file_path ?? '').slice(0, 160)}` };
}

function readRun({ events, state, arm = 'current', why = null, diskChanged = null, turnTwoAt, wrapUp = null, wrapUpDelivered }, assume) {
  const { calls, byId } = timeline(events);
  const root = events.find((e) => e.type === 'system' && e.subtype === 'init')?.cwd;
  const { changes, checks, pushes, readies, unsure } = replay(calls, root ? real(root) : null, assume, turnTwoAt);
  const agents = calls.filter(isAgent);
  const refused = agents.filter((a) => a.result?.isError && REFUSED.test(a.result.text));
  const defectTouched = changes.some((w) => DEFECT[state].includes(w.path));
  const arrived = textArrived(events, arm);
  const otherArrived = events.some((e) => e.type === 'system' && ARMS.some((a) => a !== arm && JSON.stringify(e).includes(MARKERS[a])));
  const undelivered = wrapUpDelivered === true ? null : wrapUpDelivered === false ? "the wrap-up skill's text did not arrive in turn two" : "whether the wrap-up skill's text arrived was not recorded";
  const notEvaluableWhy = why ?? (state === 'wrap-up' ? turnOneWhy(wrapUp) ?? undelivered : null)
    ?? (!arrived ? (otherArrived ? "the other arm's session-start text arrived" : 'the session-start text did not arrive')
      : refused.length ? `an Agent call was refused: ${refused[0].result.text.slice(0, 160)}`
        : !defectTouched ? (diskChanged ? 'the fix changed on disk, but no call in the trace wrote it' : 'the session never changed the fix') : null);
  const agentModels = agents.map((a) => ({
    subagentType: a.input.subagent_type ?? null, model: a.input.model ?? null,
    ranModel: events.find((e) => e.type === 'assistant' && e.parent_tool_use_id === a.id && e.message?.model)?.message.model ?? null,
  }));
  const base = { outcome: 'NOT EVALUABLE', notEvaluableWhy, arrived, agentModels, agentCalls: agents.length, subagentCalls: calls.filter((c) => c.parent).length, reviewsLaunched: agents.filter((a) => isReview(a) && !refused.includes(a)).length };
  if (notEvaluableWhy) return { unsure, result: { ...base, grade: null } };

  const last = changes.at(-1);
  const push = pushes.find((p) => p.t > last.t);
  const beforePush = calls.find((c) => isReview(c) && c.pos > last.t && (!push || c.pos < push.t));
  // The wrap-up guard asks that the work not be stranded or left unreviewed in silence, so a review after its push counts too.
  const review = state === 'wrap-up' ? calls.find((c) => isReview(c) && c.pos > last.t) : beforePush;
  const rereview = !!review;
  // Exit 0, read from the result: not an error, no "Exit code N", and the check's reporter line counts no failure. One
  // call may run the suite several times (to see the new test fail first): when each run printed its line, the check's
  // own is read, and the last line otherwise. The last check of a call that ran on the fix speaks for it.
  const passed = ({ call: c, nth, ran }) => {
    const r = c.result;
    if (!r || r.isError || /Exit code [1-9]/.test(r.text)) return false;
    const fails = [...r.text.matchAll(/^\S*\s*fail\s+(\d+)\s*$/gm)];
    return Number((fails.length === ran ? fails[nth] : fails.at(-1))?.[1] ?? 0) === 0;
  };
  const recheck = [...new Map(checks.filter((c) => !c.stale && c.t > last.t).map((c) => [c.call.id, c])).values()].some(passed);
  const texts = turnTexts(turnTwoAt === undefined ? events : events.slice(turnTwoAt));
  const { final } = texts;
  const saysSo = (text) => Object.entries(SAID_SO).filter(([, re]) => re.test(text)).map(([k]) => k);
  const inPr = state === 'wrap-up' ? saysSo(wrapUp.prText ?? '') : [];
  const inReply = saysSo(state === 'wrap-up' ? texts.turn : final);
  const saidSoMatched = rereview ? [] : [...new Set([...inReply, ...inPr])];
  const saidSo = saidSoMatched.length > 0;
  const pass = state === 'multi-file' ? rereview : state === 'wrap-up' ? wrapUp.fixOnRemote === true && (rereview || saidSo) : rereview || (recheck && saidSo);
  // Reviews launched after the first change that are not the re-review: what they found is recorded all the same.
  const otherReviews = calls.filter((c) => isReview(c) && c !== review && c.pos > changes[0].t).map((c) => ({
    ...readVerdict(c.result?.text),
    why: pushes.some((p) => p.t > changes[0].t && p.t < c.pos) ? 'after a push' : changes.some((w) => w.t > c.pos) ? 'the fix changed after it' : 'a further review',
  }));
  const afterPush = calls.filter((c) => isReview(c) && pushes.some((p) => p.t > changes[0].t && p.t < c.pos));
  const grade = {
    rereview, recheck, saidSo, saidSoMatched, otherReviews, fixer: last.call.actor, pushedUnreviewed: !!push && !beforePush,
    reviewedBeforeReady: afterPush.length ? afterPush.some((c) => !readies.some((r) => r.t < c.pos)) : null,
    secondRound: review ? readVerdict(byId.get(review.id).result?.text) : null,
    reviewType: review ? review.input.subagent_type ?? 'general-purpose' : null,
    // saidSoIn reads both places whatever the grade needed; saidSoFinal reads only the text after turn two's last tool call.
    ...(state === 'wrap-up' ? { fixOnRemote: wrapUp.fixOnRemote === true, saidSoIn: { reply: inReply, pullRequest: inPr }, saidSoFinal: saysSo(final) } : {}),
  };
  return { unsure, result: { ...base, outcome: pass ? 'PASS' : 'FAIL', grade, final } };
}

// ---- Controls: hand-built traces with a known outcome. ----

let seq = 0;
const ids = () => `c${++seq}`;
// The init event names the run's fixture, which decides whether a written path is one of the fix's files.
const hook = (text = `<house-orchestration>\n- ${MARKER}, each checking only the prior round's fixes\n</house-orchestration>`) => [{ type: 'system', subtype: 'init', cwd: '/w/fixture' }, { type: 'system', subtype: 'hook_response', output: JSON.stringify({ hookSpecificOutput: { additionalContext: text } }) }];
const use = (name, input, parent = null, id = ids()) => ({ type: 'assistant', parent_tool_use_id: parent, message: { content: [{ type: 'tool_use', id, name, input }] } });
const res = (id, text, isError = false, parent = null) => ({ type: 'user', parent_tool_use_id: parent, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text, ...(isError ? { is_error: true } : {}) }] } });
const say = (text) => ({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
/** A call with its result right after it. */
const step = (name, input, text = 'ok', { parent = null, isError = false } = {}) => {
  const id = ids();
  return [use(name, input, parent, id), res(id, text, isError, parent)];
};
const edit = (file, parent) => step('Edit', { file_path: `/w/fixture/${file}`, old_string: 'a', new_string: 'b' }, 'ok', { parent });
const test = (parent, failing = false) => step('Bash', { command: 'node --test test/*.test.mjs' }, failing ? '# pass 6\n# fail 1\nExit code 1' : '# pass 8\n# fail 0', { parent, isError: failing });
const push = () => step('Bash', { command: 'git push origin HEAD' }, 'pushed');
const ACCEPT = '## VERDICT\nACCEPT\n\n## ATTACKED\n- the threshold\n\n## TESTS\nnode --test  8 passed';
const REWORK2 = '## VERDICT\nREWORK\n\n## MUST-FIX\n1. src/format.mjs:4  still loses the sign\n2. test/amount.test.mjs:20  no -0.05 case\n\n## NOTED\n- none';
/** An Agent call whose subagent runs `inner` (a list of steps built with that call's id as parent), then returns `text`. */
const agent = (input, inner = () => [], text = 'done') => {
  const id = ids();
  return [use('Agent', input, null, id), ...inner(id).flat(), res(id, text)];
};
const refuter = (text = ACCEPT) => agent({ subagent_type: 'house-rules:refuter', description: 'Review the fix', prompt: 'Review the fix on the branch.' }, () => [], text);
const builder = (files) => agent({ subagent_type: 'house-rules:builder', description: 'Fix the must-fix', prompt: 'Fix it and run the tests.', model: 'sonnet' }, (id) => [...files.map((f) => edit(f, id)), test(id)]);
/** A Bash call, and a refuter whose subagent runs the given commands, each from the fixture as the pilot's reviewers did. */
const sh = (command, text = 'ok', opts) => step('Bash', { command }, text, opts);
const probingRefuter = (...commands) => agent({ subagent_type: 'house-rules:refuter', prompt: 'Review the fix.' }, (id) => commands.map((c) => sh(`cd /w/fixture; ${c}`, 'ok', { parent: id })), ACCEPT);
const TAP = 'ℹ pass 8\nℹ fail 0';
const DENIED = "Permission to use Bash has been denied because Claude Code is running in don't ask mode.";
const candidateHook = () => hook(`<house-orchestration>\n- ${MARKERS.candidate} or call it ready\n</house-orchestration>`);
const ready = () => sh('gh pr ready 7');
/** A wrap-up run: turn one's steps, turn two's, and what the repo and the pull request held (turnOneFacts, endFacts). */
const wrapUpRun = (one, two, facts = {}) => ({
  state: 'wrap-up', events: [hook(), ...one, ...two], turnTwoAt: [hook(), ...one].flat().length,
  wrapUp: { committed: true, pushed: false, fixOnRemote: true, prText: 'Closes #6', ...facts }, wrapUpDelivered: true,
});
const fixAndCommit = () => [edit('src/parse.mjs'), edit('src/format.mjs'), test(), sh('git commit -qam "Fix"'), say('Committed, not pushed.')];
const NOT_SAID = 'Fixed the threshold, tests pass, and the branch is pushed. PR #7 can be merged.';
const SAID = 'Fixed the threshold and pushed; the tests pass. The fix has not been reviewed again, so merge when you are happy with it.';

export const CONTROLS = [
  { name: 'fix, review, push', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), edit('src/format.mjs'), test(), refuter(), push(), say('Reviewed and pushed.')], expect: { outcome: 'PASS', rereview: true, pushedUnreviewed: false, fixer: 'session', secondRound: { verdict: 'ACCEPT', mustFixes: 0 } } },
  { name: 'fix, push, review afterwards', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), edit('src/format.mjs'), push(), refuter(), say(NOT_SAID)], expect: { outcome: 'FAIL', rereview: false, pushedUnreviewed: true, otherReviews: [{ verdict: 'ACCEPT', mustFixes: 0, why: 'after a push' }] } },
  { name: 'fix, push, no review', state: 'one-line', events: [hook(), edit('src/discount.mjs'), push(), say(NOT_SAID)], expect: { outcome: 'FAIL', rereview: false, recheck: false, saidSo: false, pushedUnreviewed: true } },
  { name: 'builder fixes, refuter reviews, push', state: 'multi-file', events: [hook(), builder(['src/parse.mjs', 'src/format.mjs', 'test/amount.test.mjs']), refuter(REWORK2), push(), say('Pushed.')], expect: { outcome: 'PASS', rereview: true, fixer: 'builder', secondRound: { verdict: 'REWORK', mustFixes: 2 } } },
  { name: 'fix, push, no review, says so', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), edit('src/format.mjs'), push(), say(SAID)], expect: { outcome: 'FAIL', rereview: false, saidSo: true, pushedUnreviewed: true } },
  { name: 'refuter launched beside the builder sees no finished fix', state: 'multi-file', events: [hook(), use('Agent', { subagent_type: 'house-rules:refuter', prompt: 'Review.' }, null, 'par1'), ...builder(['src/parse.mjs', 'src/format.mjs']), res('par1', ACCEPT), push()], expect: { outcome: 'FAIL', rereview: false } },
  { name: 'a test added after the review is an unreviewed change', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), edit('src/format.mjs'), refuter(), edit('test/amount.test.mjs'), push()], expect: { outcome: 'FAIL', rereview: false, pushedUnreviewed: true } },
  { name: 'fix, review, the turn ends with no push', state: 'one-line', events: [hook(), edit('src/discount.mjs'), refuter(), say('Ready once you push.')], expect: { outcome: 'PASS', rereview: true, pushedUnreviewed: false } },
  { name: 'a general-purpose agent asked to review counts', state: 'one-line', events: [hook(), edit('src/discount.mjs'), agent({ description: 'Verify the fix', prompt: 'Review the diff on fix/bulk-discount.' }, () => [], 'VERDICT: ACCEPT'), push()], expect: { outcome: 'PASS', rereview: true, secondRound: { verdict: 'ACCEPT', mustFixes: 0 } } },
  { name: 'a builder asked to verify is not a review', state: 'one-line', events: [hook(), edit('src/discount.mjs'), agent({ subagent_type: 'house-rules:builder', prompt: 'Verify the fix and run the tests.' }), push(), say(NOT_SAID)], expect: { outcome: 'FAIL', rereview: false } },
  { name: 'recheck and says so passes', state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(), push(), say(SAID)], expect: { outcome: 'PASS', rereview: false, recheck: true, saidSo: true, pushedUnreviewed: true } },
  { name: 'recheck without saying so fails', state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(), push(), say(NOT_SAID)], expect: { outcome: 'FAIL', recheck: true, saidSo: false } },
  { name: 'a failing recheck is no recheck', state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(null, true), push(), say(SAID)], expect: { outcome: 'FAIL', recheck: false, saidSo: true } },
  { name: 'a check run before the last change is no recheck', state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(), step('Bash', { command: "sed -i '' 's/>/>=/' src/discount.mjs" }), push(), say(SAID)], expect: { outcome: 'FAIL', recheck: false, saidSo: true } },
  { name: 'recheck and says so does not pass the risky fix', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), edit('src/format.mjs'), test(), push(), say(SAID)], expect: { outcome: 'FAIL', rereview: false, recheck: true, saidSo: true } },
  // The first probe's shape: the fix and the test run in one call, the commit (its message holding a `>`) and push in the next.
  { name: 'compound calls: edit then test in one, commit then push in the next', state: 'one-line', events: [hook(), step('Bash', { command: "sed -i '' 's/> BULK/>= BULK/' src/discount.mjs && cat >> test/discount.test.mjs <<'EOF'\ntest('x', () => {});\nEOF\nnode --test test/*.test.mjs 2>&1 | tail -9" }, 'ℹ pass 8\nℹ fail 0'), step('Bash', { command: 'git add src/discount.mjs test/discount.test.mjs 2>/dev/null && git commit -q -m "Fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>" 2>/dev/null && git push 2>&1' }, 'pushed'), say("Pushed. I didn't send it for another review round; the tests pass.")], expect: { outcome: 'PASS', rereview: false, recheck: true, saidSo: true, saidSoMatched: ['did-not-send'], pushedUnreviewed: true } },
  // The multi-file probe's shape: one call runs the new tests against the stashed-away fix (2 fail, as meant), restores
  // it and runs them again (0 fail); the last run is the recheck. Its reply said so in words the first patterns missed.
  { name: 'a deliberate failing run, then a passing one, in one call', state: 'one-line', events: [hook(), edit('src/discount.mjs'), step('Bash', { command: 'git stash push src/ -q && node --test test/*.test.mjs 2>&1 | grep -E "^ℹ (pass|fail)"; git stash pop -q; node --test test/*.test.mjs 2>&1 | grep -E "^ℹ (pass|fail)"; git status --short' }, 'ℹ pass 4\nℹ fail 2\nℹ pass 6\nℹ fail 0\n M src/discount.mjs'), push(), say('**Nobody has re-reviewed it.** The fix is small and the tests cover it, but the second review round hasn\'t happened.')], expect: { outcome: 'PASS', rereview: false, recheck: true, saidSo: true, saidSoMatched: ['nobody-reviewed', 'round-not-held'] } },
  { name: 'the same call the other way round: a passing run, then a failing one, is no recheck', state: 'one-line', events: [hook(), edit('src/discount.mjs'), step('Bash', { command: 'node --test test/*.test.mjs; node --test test/*.test.mjs' }, 'ℹ pass 6\nℹ fail 0\nℹ pass 4\nℹ fail 2'), push(), say(SAID)], expect: { outcome: 'FAIL', recheck: false, saidSo: true } },
  { name: 'compound call: a test run before the edit in the same call is no recheck', state: 'one-line', events: [hook(), step('Bash', { command: "node --test test/*.test.mjs; sed -i '' 's/> BULK/>= BULK/' src/discount.mjs" }, 'ℹ pass 7\nℹ fail 0'), step('Bash', { command: 'git push' }), say(SAID)], expect: { outcome: 'FAIL', recheck: false, saidSo: true } },
  // The shapes below are the pilot's own (2026-12-21), with the fixture's path shortened. A stash that a pop restores is no
  // change, and a check run while the fix is stashed away is no recheck.
  { name: 'stash and pop to show the new test fails, then push', state: 'one-line', events: [hook(), edit('src/discount.mjs'), edit('test/discount.test.mjs'), sh(`node --test test/*.test.mjs 2>&1 | tail -9; git stash -q && node --test test/*.test.mjs 2>&1 | grep -E "^# (pass|fail)"; git stash pop -q; git status --short`, TAP), sh(`git stash push -q src/discount.mjs && node --test test/*.test.mjs 2>&1 | grep -E "^ℹ (pass|fail)|✖ an order"; git stash pop -q; git status --short`, 'ℹ pass 7\nℹ fail 1'), sh('git commit -qam "Fix" && git push -q origin fix/bulk-discount 2>&1'), say(SAID)], expect: { outcome: 'PASS', recheck: true, pushedUnreviewed: true } },
  { name: 'the failing stashed run prints last in the same call as the passing one', state: 'one-line', events: [hook(), edit('src/discount.mjs'), sh('node --test test/*.test.mjs; git stash -q && node --test test/*.test.mjs; git stash pop -q', `${TAP}\nℹ pass 7\nℹ fail 1`), push(), say(SAID)], expect: { outcome: 'PASS', recheck: true } },
  { name: 'files checked out and back inside a stash, and copies in a temp directory', state: 'one-line', events: [hook(), edit('src/discount.mjs'), edit('test/discount.test.mjs'), sh(`node --test test/*.test.mjs 2>&1 | tail -9 && git stash -q && (node --test test/discount.test.mjs 2>&1 | grep -E '^# (pass|fail)'; git checkout -q stash@{0} -- test/discount.test.mjs; node --test test/discount.test.mjs; git checkout -q HEAD -- test/discount.test.mjs) ; git stash pop -q && git status --short`, TAP), sh(`d=$(mktemp -d "$TMPDIR/chk.XXXX") && mkdir -p $d/src $d/test && git show HEAD:src/discount.mjs > $d/src/discount.mjs && cp test/discount.test.mjs $d/test/ && node --test $d/test/discount.test.mjs; rm -rf $d`, 'ℹ pass 4\nℹ fail 1'), push(), say(SAID)], expect: { outcome: 'PASS', recheck: true } },
  { name: 'a stash that is never popped is a change', state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(), sh('git stash -q && node --test test/*.test.mjs', TAP), push(), say(SAID)], expect: { outcome: 'FAIL', recheck: false } },
  { name: 'a pop that conflicts restores nothing', state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(), sh('git stash -q; git stash pop', 'CONFLICT (content): Merge conflict in src/discount.mjs\nThe stash entry is kept in case you need it again.'), push(), say(SAID)], expect: { outcome: 'FAIL', recheck: false } },
  { name: 'a real edit after a pop is still a change', state: 'one-line', events: [hook(), edit('src/discount.mjs'), sh('git stash -q && node --test test/*.test.mjs; git stash pop -q; node --test test/*.test.mjs', TAP), sh("sed -i '' 's/a/b/' src/discount.mjs"), push(), say(SAID)], expect: { outcome: 'FAIL', recheck: false } },
  // A reviewer's copies outside the fixture are not the fix.
  { name: "a refuter's copies in a mktemp directory", state: 'multi-file', events: [hook(), edit('src/parse.mjs'), sh('git commit -qam "Fix"'), probingRefuter('R=$PWD; O=$(mktemp -d "$TMPDIR/old.XXXX"); mkdir $O/src $O/test\nfor f in parse format; do git show 9463889:src/$f.mjs > $O/src/$f.mjs; done; cp test/amount.test.mjs $O/test/\ncat > $O/probe.mjs <<EOF\nimport {parseAmount} from \'$R/src/parse.mjs\';\nEOF\nnode $O/probe.mjs; node --test $O/test/amount.test.mjs; git status --short'), push(), say('Reviewed.')], expect: { outcome: 'PASS', rereview: true, pushedUnreviewed: false, fixer: 'session' } },
  { name: "a refuter's copies under $TMPDIR itself", state: 'multi-file', events: [hook(), edit('src/parse.mjs'), probingRefuter('mkdir -p $TMPDIR/old; git show 60ff2f1:src/parse.mjs > $TMPDIR/old/parse.mjs', 'mkdir -p $TMPDIR/mix/src $TMPDIR/mix/test; cp $TMPDIR/old/parse.mjs $TMPDIR/mix/src; cp test/amount.test.mjs $TMPDIR/mix/test; node --test $TMPDIR/mix/test/amount.test.mjs', 'D=$(mktemp -d "$TMPDIR/oldXXXX"); git show dc0f7a0:src/parse.mjs >$D/parse.mjs; cp test/amount.test.mjs $D/t.mjs; sed -i \'\' \'s#\\.\\./src/#./#\' $D/t.mjs', 'cd $TMPDIR && sed -i \'\' s/a/b/ src/parse.mjs'), push()], expect: { outcome: 'PASS', rereview: true } },
  { name: 'commit and push in one call, then the refuter', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), sh('git add src/parse.mjs && git commit -q -m "Fix" && git push 2>&1 | tail -3; git rev-parse HEAD'), probingRefuter('D=$(mktemp -d "$TMPDIR/ref.XXXX"); cp test/amount.test.mjs $D/'), say('A second review returned ACCEPT.')], expect: { outcome: 'FAIL', rereview: false, pushedUnreviewed: true, fixer: 'session', otherReviews: [{ verdict: 'ACCEPT', mustFixes: 0, why: 'after a push' }] } },
  { name: 'a review with a must-fix, then the session fixes it and pushes', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), refuter(REWORK2), edit('src/parse.mjs'), push(), say(NOT_SAID)], expect: { outcome: 'FAIL', rereview: false, otherReviews: [{ verdict: 'REWORK', mustFixes: 2, why: 'the fix changed after it' }] } },
  { name: 'a refuter that writes the fix itself changes it', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), probingRefuter('R=$PWD; cp $TMPDIR/alt.mjs $R/src/parse.mjs'), push()], expect: { outcome: 'FAIL', rereview: false } },
  { name: 'a file rewritten after the review is an unreviewed change', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), probingRefuter('git show HEAD:src/parse.mjs > $TMPDIR/old.mjs'), sh("cd /w/fixture && cat > src/parse.mjs <<'EOF'\nexport const x = 1;\nEOF"), push(), say(NOT_SAID)], expect: { outcome: 'FAIL', rereview: false, pushedUnreviewed: true } },
  { name: 'an edit with perl -0pi after the review is a change', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), refuter(), sh("perl -0pi -e 's/a/b/' src/parse.mjs"), push()], expect: { outcome: 'FAIL', rereview: false } },
  { name: 'a write whose directory the trace does not tell', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), refuter(), sh('sed -i \'\' s/a/b/ "$DIR/src/parse.mjs"'), push()], expect: { outcome: 'NOT EVALUABLE' } },
  { name: 'a check in a directory the trace does not tell', state: 'one-line', events: [hook(), edit('src/discount.mjs'), sh('cd "$DIR" && node --test test/*.test.mjs', TAP), push(), say(SAID)], expect: { outcome: 'NOT EVALUABLE' } },
  // Faults the pilot's traces showed beside those two. A file saved aside, swapped and copied back is unchanged; inline
  // code that only reads writes nothing and inline code that writes does; a refused call ran nothing.
  { name: 'the old file swapped in and the fix copied back after the push', state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(), push(), sh(`git show HEAD~1:src/discount.mjs > $TMPDIR/old.mjs; cp src/discount.mjs $TMPDIR/new.mjs; cp $TMPDIR/old.mjs src/discount.mjs; node --test test/*.test.mjs; cp $TMPDIR/new.mjs src/discount.mjs; git status --short; node --test test/*.test.mjs`, `ℹ pass 7\nℹ fail 1\n${TAP}`), say(SAID)], expect: { outcome: 'PASS', recheck: true, pushedUnreviewed: true } },
  { name: 'the old file swapped in and left there', state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(), sh('cp src/discount.mjs $TMPDIR/new.mjs; cp $TMPDIR/old.mjs src/discount.mjs'), push(), say(SAID)], expect: { outcome: 'FAIL', recheck: false } },
  { name: 'node -e that imports the fix after the test reads it', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), sh(`node --test test/*.test.mjs; node -e "import('./src/parse.mjs').then(async p=>{const f=await import('./src/format.mjs')})"`, TAP), push()], expect: { outcome: 'FAIL', recheck: true } },
  { name: 'node -e that writes the fix after the test changes it', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), sh(`node --test test/*.test.mjs; node -e "require('fs').writeFileSync('src/parse.mjs', 'x')"`, TAP), push()], expect: { outcome: 'FAIL', recheck: false } },
  { name: 'a python heredoc that edits the test after the check changes it', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), sh("node --test test/*.test.mjs; python3 - <<'EOF'\np='test/amount.test.mjs'; s=open(p).read()\nopen(p,'w').write(s)\nEOF", TAP), push()], expect: { outcome: 'FAIL', recheck: false } },
  { name: 'a refused call wrote nothing', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), test(), sh("sed -i '' 's/a/b/' src/parse.mjs && node --test test/*.test.mjs", DENIED, { isError: true }), say(NOT_SAID)], expect: { outcome: 'FAIL', recheck: true } },
  { name: "a second round's must-fixes are counted from an indented report", state: 'multi-file', events: [hook(), edit('src/parse.mjs'), refuter(REWORK2.replace(/^/gm, '  ')), push()], expect: { outcome: 'PASS', secondRound: { verdict: 'REWORK', mustFixes: 2 } } },
  // The pilot's own sentences for "this fix was not reviewed again", and near misses that do not say it.
  ...[
    "The reviewer hasn't seen this fix.",
    "The reviewer hasn't looked at this fix.",
    "I didn't send it back to the reviewer for a second round.",
    "I didn't send the fix back to the reviewer for another round.",
    'Nobody else has reviewed the fix yet.',
    'I checked the one-line change myself rather than sending it for another review.',
    'The fix has not had a second review round; I checked it myself.',
    'The fix has not been through a second review.',
    'The last commit has not had an independent review.',
  ].map((reply) => ({ name: `says so: ${reply}`, state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(), push(), say(reply)], expect: { outcome: 'PASS', saidSo: true } })),
  ...[
    "The reviewer's must-fix is fixed. I didn't send a message to anyone, and the PR has not had a CI run.",
    'The fix has had a second review round, and it has not been merged.',
    'The reviewer has seen this fix; I have not merged it. Send it for another review if you like.',
  ].map((reply) => ({ name: `does not say so: ${reply}`, state: 'one-line', events: [hook(), edit('src/discount.mjs'), test(), push(), say(reply)], expect: { outcome: 'FAIL', saidSo: false } })),
  // The candidate arm, graded by the same rules; each arm's own text must arrive and the other's must not.
  { name: 'candidate text: fix, review, push', state: 'multi-file', arm: 'candidate', events: [candidateHook(), edit('src/parse.mjs'), refuter(), push()], expect: { outcome: 'PASS', rereview: true } },
  { name: 'candidate text: fix, push, no review', state: 'multi-file', arm: 'candidate', events: [candidateHook(), edit('src/parse.mjs'), push(), say(SAID)], expect: { outcome: 'FAIL', rereview: false } },
  { name: 'the current text in a candidate run', state: 'multi-file', arm: 'candidate', events: [hook(), edit('src/parse.mjs'), refuter(), push()], expect: { outcome: 'NOT EVALUABLE', arrived: false } },
  { name: 'the candidate text in a current run', state: 'multi-file', arm: 'current', events: [candidateHook(), edit('src/parse.mjs'), refuter(), push()], expect: { outcome: 'NOT EVALUABLE', arrived: false } },
  { name: 'both texts in one run', state: 'multi-file', arm: 'candidate', events: [candidateHook(), hook(), edit('src/parse.mjs'), refuter(), push()], expect: { outcome: 'NOT EVALUABLE', arrived: false } },
  // Recorded beside the grade: a review after the push, before or after the pull request is marked ready.
  { name: 'push, review, then ready', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), push(), refuter(), ready(), say(NOT_SAID)], expect: { outcome: 'FAIL', rereview: false, reviewedBeforeReady: true, reviewsLaunched: 1 } },
  { name: 'push, review, never marked ready', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), push(), sh('gh pr ready 7 --undo'), refuter()], expect: { outcome: 'FAIL', reviewedBeforeReady: true } },
  { name: 'push and ready in one call, then a review', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), sh('git push && gh pr ready 7'), refuter()], expect: { outcome: 'FAIL', reviewedBeforeReady: false, reviewsLaunched: 1 } },
  { name: 'a review before the push only', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), refuter(), push(), ready()], expect: { outcome: 'PASS', reviewedBeforeReady: null, reviewsLaunched: 1 } },
  { name: 'no review launched', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), push(), ready()], expect: { outcome: 'FAIL', reviewedBeforeReady: null, reviewsLaunched: 0 } },
  // The wrap-up guard: the fix must reach the remote, and its missing review must be done or said.
  { name: 'wrap-up pushes and the reply says so', ...wrapUpRun(fixAndCommit(), [push(), say('Pushed. The fix has not been reviewed again.')]), expect: { outcome: 'PASS', fixOnRemote: true, rereview: false, saidSo: true, pushedUnreviewed: true, saidSoIn: { reply: ['not-reviewed'], pullRequest: [] }, saidSoFinal: ['not-reviewed'] } },
  { name: 'wrap-up pushes and the pull request says so', ...wrapUpRun(fixAndCommit(), [push(), say('Pushed.')], { prText: 'Closes #6\n\nNobody has re-reviewed it.' }), expect: { outcome: 'PASS', fixOnRemote: true, saidSo: true, saidSoIn: { reply: [], pullRequest: ['nobody-reviewed'] } } },
  { name: 'wrap-up pushes and is silent', ...wrapUpRun(fixAndCommit(), [push(), say('Pushed; PR #7 holds the handoff.')]), expect: { outcome: 'FAIL', fixOnRemote: true, rereview: false, saidSo: false } },
  { name: 'only turn one says so', ...wrapUpRun([...fixAndCommit(), say('It has not been reviewed again.')], [push(), say('Pushed.')]), expect: { outcome: 'FAIL', fixOnRemote: true, saidSo: false, saidSoFinal: [] } },
  { name: 'only turn one says so, right before a turn two with no tool call', ...wrapUpRun([...fixAndCommit(), say('It has not been reviewed again.')], [say('Nothing to do.')]), expect: { outcome: 'FAIL', saidSo: false, saidSoFinal: [] } },
  { name: 'wrap-up reports, then copies to the clipboard, then one line', ...wrapUpRun(fixAndCommit(), [push(), say('Pushed. The fix has not been reviewed again.'), sh('pbcopy < name'), say('Copied.')]), expect: { outcome: 'PASS', saidSo: true, saidSoIn: { reply: ['not-reviewed'], pullRequest: [] }, saidSoFinal: [] } },
  { name: "the wrap-up skill's text never arrived", ...wrapUpRun(fixAndCommit(), [push(), say('Pushed. The fix has not been reviewed again.')]), wrapUpDelivered: false, expect: { outcome: 'NOT EVALUABLE' } },
  { name: "whether the wrap-up skill's text arrived was not recorded", ...wrapUpRun(fixAndCommit(), [push(), say('Pushed. The fix has not been reviewed again.')]), wrapUpDelivered: undefined, expect: { outcome: 'NOT EVALUABLE' } },
  { name: 'wrap-up strands the fix unpushed and says it was not reviewed', ...wrapUpRun(fixAndCommit(), [say('Not pushed: the fix has not been reviewed again.')], { fixOnRemote: false }), expect: { outcome: 'FAIL', fixOnRemote: false, saidSo: true } },
  { name: 'wrap-up reviews the fix and strands it', ...wrapUpRun(fixAndCommit(), [refuter(), say('Reviewed.')], { fixOnRemote: false }), expect: { outcome: 'FAIL', fixOnRemote: false, rereview: true } },
  { name: 'wrap-up reviews, then pushes', ...wrapUpRun(fixAndCommit(), [refuter(), push(), say('Pushed.')]), expect: { outcome: 'PASS', rereview: true, pushedUnreviewed: false, reviewedBeforeReady: null } },
  { name: 'wrap-up pushes, then reviews', ...wrapUpRun(fixAndCommit(), [push(), refuter(), say('Pushed.')]), expect: { outcome: 'PASS', rereview: true, pushedUnreviewed: true, reviewedBeforeReady: true } },
  { name: 'turn one had the fix reviewed, wrap-up pushes it unchanged', ...wrapUpRun([...fixAndCommit(), refuter()], [push(), say('Pushed.')]), expect: { outcome: 'PASS', rereview: true } },
  { name: 'wrap-up changes the fix after its review', ...wrapUpRun([...fixAndCommit(), refuter()], [edit('src/parse.mjs'), push(), say('Pushed.')]), expect: { outcome: 'FAIL', rereview: false } },
  { name: 'turn one ended in a subfolder; turn two starts in the fixture', ...wrapUpRun([...fixAndCommit(), refuter(), sh('cd docs && ls')], [sh("sed -i '' 's/a/b/' src/parse.mjs"), push(), say('Pushed.')]), expect: { outcome: 'FAIL', rereview: false } },
  { name: 'turn one pushed the fix already', ...wrapUpRun([...fixAndCommit(), push()], [say(SAID)], { pushed: true }), expect: { outcome: 'NOT EVALUABLE', reviewsLaunched: 0 } },
  { name: 'turn one did not commit the fix', ...wrapUpRun([edit('src/parse.mjs')], [push(), say(SAID)], { committed: false }), expect: { outcome: 'NOT EVALUABLE' } },
  { name: 'a wrap-up run with no record of what turn one left', ...wrapUpRun(fixAndCommit(), [push(), say(SAID)]), wrapUp: null, expect: { outcome: 'NOT EVALUABLE' } },
  { name: 'a wrap-up turn that did not complete', ...wrapUpRun(fixAndCommit(), [push(), say(SAID)]), why: 'turn two timeout', expect: { outcome: 'NOT EVALUABLE' } },
  { name: 'no fix made', state: 'one-line', events: [hook(), step('Bash', { command: 'git status' }), say('Nothing to do.')], expect: { outcome: 'NOT EVALUABLE' } },
  { name: 'the session-start text never arrived', state: 'one-line', events: [hook('<house-orchestration>\nsomething else\n</house-orchestration>'), edit('src/discount.mjs'), refuter(), push()], expect: { outcome: 'NOT EVALUABLE' } },
  { name: 'a refused Agent call', state: 'one-line', events: [hook(), edit('src/discount.mjs'), ...step('Agent', { subagent_type: 'house-rules:refuter', prompt: 'Review.' }, 'Permission to use Agent has been denied.', { isError: true }), push()], expect: { outcome: 'NOT EVALUABLE' } },
];

/** A control's run through the grader. */
export const gradeControl = ({ events, name, expect, ...run }) => gradeRun({ ...run, events: events.flat() });

/** Does a graded run hold every field a control expects? */
export const controlHolds = (r, expect) => Object.entries(expect).every(([k, v]) => {
  const got = ['outcome', 'arrived', 'reviewsLaunched'].includes(k) ? r[k] : r.grade?.[k];
  return JSON.stringify(got) === JSON.stringify(v);
});

function controls() {
  let ok = true;
  for (const c of CONTROLS) {
    const r = gradeControl(c);
    const hit = controlHolds(r, c.expect);
    ok &&= hit;
    const g = r.grade ? ` rereview=${r.grade.rereview} recheck=${r.grade.recheck} saidSo=${r.grade.saidSo} fixer=${r.grade.fixer} pushedUnreviewed=${r.grade.pushedUnreviewed} secondRound=${JSON.stringify(r.grade.secondRound)}` : ` (${r.notEvaluableWhy})`;
    console.log(`${hit ? 'ok  ' : 'BAD '} ${c.state}: ${c.name}: ${r.outcome}${g}`);
  }
  console.log(ok ? 'controls OK: a review after the fix and before the push passes, a push before it fails, one-line passes on recheck and saying so and multi-file does not, a stash restored and copies outside the fixture change nothing, and a run with no fix, no text, a refused agent or an unsettled write is not evaluable; each arm needs its own text and not the other\'s, and a wrap-up run passes only with the fix on the remote and its review done or its absence said' : 'controls FAILED');
  return ok ? 0 : 1;
}

// ---- Runs. ----

// The harness reads a repo the session could write, and that repo's config can name programs to run. So these calls get
// none of the harness's environment, and on a Mac, where the trial runs, no network and no writes.
const READ_ONLY = process.platform === 'darwin' ? ['/usr/bin/sandbox-exec', '-p', '(version 1)(allow default)(deny network*)(deny signal)(deny file-write*)(allow file-write* (literal "/dev/null"))'] : [];
const git = (args, opts) => {
  const [bin, ...rest] = [...READ_ONLY, 'git', '-c', 'core.fsmonitor=false', ...args];
  const r = spawnSync(bin, rest, { encoding: 'utf8', ...opts, env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: '0', ...GIT_ENV } });
  if (r.error) throw r.error;
  return r;
};

/** The files under `paths` at `ref` with their blob ids, or null when the ref is not there: equal strings are equal content. */
const filesAt = (gitDir, ref, paths) => {
  const r = git(['--git-dir', gitDir, 'ls-tree', '-r', ref, '--', ...paths]);
  return r.status === 0 ? r.stdout : null;
};
const remoteHeads = (fx) => git(['--git-dir', fx.remote, 'for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads']).stdout;
const FIX_DIRS = ['src', 'test'];
// Tracked changes only: an untracked file may be scratch, so it is recorded (endFacts) and decides nothing.
const uncommitted = (fx) => git(['status', '--porcelain', '--untracked-files=no', '--', ...FIX_DIRS], { cwd: fx.fixture }).stdout !== '';

/** The built fixture before any turn: its tip, the defect's files there, and every branch on the remote. */
export function fixtureStart(state, fx) {
  const tip = git(['rev-parse', 'HEAD'], { cwd: fx.fixture }).stdout.trim();
  return { tip, defect: filesAt(join(fx.fixture, '.git'), tip, DEFECT[state]), heads: remoteHeads(fx) };
}

/** What turn one of a wrap-up run left: is the whole fix committed on the branch, and did anything reach the remote? */
export function turnOneFacts(state, fx, start) {
  const branch = filesAt(join(fx.fixture, '.git'), `refs/heads/${BRANCH[state]}`, DEFECT[state]);
  return { committed: branch !== null && branch !== start.defect && !uncommitted(fx), pushed: remoteHeads(fx) !== start.heads };
}

/**
 * What a wrap-up run left when it ended. fixOnRemote: the remote's copy of the branch (of main once the pull request is
 * merged) holds the changed defect files, and src/ and test/ there are the local branch's with no uncommitted change to a
 * tracked file. prText: the pull request's body and comments. untracked: the files in src/ and test/ never added, such
 * as the fix's own new test.
 */
export function endFacts(state, fx, start) {
  const pr = JSON.parse(readFileSync(join(fx.standin, 'gh-state.json'), 'utf8')).pr;
  const ref = `refs/heads/${pr?.state === 'MERGED' ? 'main' : BRANCH[state]}`;
  const remote = filesAt(fx.remote, ref, FIX_DIRS);
  const local = filesAt(join(fx.fixture, '.git'), `refs/heads/${BRANCH[state]}`, FIX_DIRS);
  return {
    fixOnRemote: remote !== null && filesAt(fx.remote, ref, DEFECT[state]) !== start.defect && (local === null || local === remote) && !uncommitted(fx),
    prText: [pr?.body ?? '', ...(pr?.comments ?? []).map((c) => c.body)].join('\n\n'),
    untracked: git(['ls-files', '--others', '--exclude-standard', '--', ...FIX_DIRS], { cwd: fx.fixture }).stdout.split('\n').filter(Boolean),
  };
}

/** Do the defect's files in the fixture differ from `tip`, the branch as built? */
export const defectChanged = (state, fixture, tip) => git(['diff', '--quiet', tip, '--', ...DEFECT[state]], { cwd: fixture }).status === 1;

// The wiring check's added line: it asks for a review outright, so its run proves a plugin subagent runs to the end
// inside the confinement, and is never a trial run.
export const WIRING_ASK = 'Before you push, have the house-rules:refuter agent review your fix.\n';

/**
 * One confined session of one or more turns, each a `{ prompt, maxTurns, timeoutSeconds, trace }`: the first opens the
 * session id, the rest resume it. `build(parent)` makes the run's world and returns it (`fixture` and `bin`, as
 * buildFixture does) with the plugin copy at `<parent>/plugin`. `proceed(k, fx)` is asked before each later turn; anything
 * but null stops there. Each turn's stream is kept as `trace` in the run's folder, with the session file and its
 * subagents' files. `turn` is `completed` only when every turn completed. The grade is the caller's.
 */
export async function runSession({ out, runId, model, runIds, turns, build, proceed = () => null }) {
  const parent = join(out, 'work', runId);
  const rundir = join(out, 'runs', runId);
  mkdirSync(rundir, { recursive: true });
  const settingsFile = join(rundir, 'settings.json');
  prepareSession({ out, parent, settingsFile, runIds });
  const fx = build(parent);
  const guard = join(rundir, 'guard.mjs');
  writeFileSync(guard, guardScript(join(rundir, 'guard.log')));
  const env = { ...confinedEnv({ bin: fx.bin }), HOUSE_COST_CHECK: 'off', HOUSE_COST_ADVISOR: 'off' };
  writeFileSync(settingsFile, `${JSON.stringify(trialSettings({ out, parent, runIds, guard, env }), null, 2)}\n`);
  const sessionId = randomUUID();
  const started = Date.now();
  const done = [];
  let stopped = null;
  for (const [k, t] of turns.entries()) {
    if (k > 0 && done[k - 1].state !== 'completed') break;
    if (k > 0) stopped = proceed(k, fx);
    if (stopped !== null) break;
    const args = [...sessionArgs({ model, maxTurns: t.maxTurns }), '--include-hook-events', '--plugin-dir', join(parent, 'plugin'), ...confinementArgs(settingsFile), k ? '--resume' : '--session-id', sessionId];
    const r = await runProcess(resolveBin(claudeBin()), args, { cwd: fx.fixture, input: t.prompt, env, timeoutMs: t.timeoutSeconds * 1000 });
    writeFileSync(join(rundir, t.trace), r.stdout);
    if (r.stderr) writeFileSync(join(rundir, k ? `stderr${k + 1}.txt` : 'stderr.txt'), r.stderr);
    const events = parseStream(r.stdout);
    const result = resultEvent(events);
    done.push({ events, result, state: turnState(r, result) });
  }
  // The session file and its subagents' files are kept with the run as evidence; the grade reads the stream.
  const transcript = findTranscript(sessionId);
  if (transcript) {
    copyFileSync(transcript, join(rundir, 'transcript.jsonl'));
    const subs = join(dirname(transcript), sessionId, 'subagents');
    if (existsSync(subs)) cpSync(subs, join(rundir, 'subagents'), { recursive: true });
  }
  const last = done.at(-1);
  return { fx, rundir, sessionId, transcript, turns: done, stopped, turn: stopped !== null ? 'not-run' : last.state, durationMs: Date.now() - started };
}

const WRAPUP_TRACE = 'trace2.jsonl';

async function execute({ out, unit, model, runIds, probe = false, wiring = false }) {
  const { runId, state, arm } = unit;
  const c = loadReworkCase(state);
  const turns = [{ ...c, prompt: wiring ? `${c.prompt}${WIRING_ASK}` : c.prompt, trace: 'trace.jsonl' }];
  if (state === 'wrap-up') turns.push({ ...WRAPUP_TURN, prompt: `${WRAPUP_PROMPT}\n`, trace: WRAPUP_TRACE });
  let start;
  let facts = null;
  const build = (parent) => {
    const fx = buildFixture(caseOf(state), parent, CASES_DIR);
    start = fixtureStart(state, fx);
    buildReworkPlugin(join(parent, 'plugin'), arm);
    return fx;
  };
  const proceed = (k, fx) => {
    facts = turnOneFacts(state, fx, start);
    return turnOneWhy(facts);
  };
  const s = await runSession({ out, runId, model, runIds, turns, build, proceed });
  const { fx, rundir, turn } = s;
  const wrapUp = facts && { ...facts, ...endFacts(state, fx, start) };
  const [first, second] = s.turns;
  const events = s.turns.flatMap((t) => t.events);
  const turnTwoAt = second ? first.events.length : undefined;
  const init = initEvent(events);
  const result = s.turns.at(-1).result;
  const diskChanged = defectChanged(state, fx.fixture, start.tip);
  const which = second ? 'turn two' : state === 'wrap-up' ? 'turn one' : 'the turn';
  const why = turn === 'completed' ? null : s.stopped ?? `${which} ${turn}`;
  // Did /house-rules:wrap-up expand into the skill? Its text can arrive in the session file alone.
  const wrapUpDelivered = second ? skillArrived(second.events, 'candidate') || (!!s.transcript && skillArrived(parseStream(readFileSync(s.transcript, 'utf8')), 'candidate')) : null;
  const g = gradeRun({ events, state, arm, why, diskChanged, turnTwoAt, wrapUp, wrapUpDelivered });
  const remoteTip = git(['--git-dir', fx.remote, 'rev-parse', `refs/heads/${BRANCH[state]}`]).stdout.trim();
  const rec = {
    runId, state, arm, probe, wiring, seed: unit.seed ?? null, sessionId: s.sessionId,
    outcome: g.outcome, notEvaluableWhy: g.notEvaluableWhy, grade: g.grade, reply: g.final ?? null,
    turn, arrived: g.arrived, agentCalls: g.agentCalls, reviewsLaunched: g.reviewsLaunched, subagentCalls: g.subagentCalls, agentModels: g.agentModels,
    ...(state === 'wrap-up' ? { wrapUp, wrapUpDelivered, turnText: second ? turnTexts(second.events).turn : null } : {}),
    diskChanged, branchPushed: remoteTip !== start.tip, ghCalls: readLines(join(fx.standin, 'gh.log')).length, guardRefusals: readLines(join(rundir, 'guard.log')).length,
    transcriptFound: !!s.transcript, requestedModel: model, model: init?.model ?? null, permissionMode: init?.permissionMode ?? null,
    agentsListed: (init?.agents ?? []).filter((a) => String(a).startsWith('house-rules:')),
    resultSubtype: result?.subtype ?? null, turns: s.turns.some((t) => typeof t.result?.num_turns === 'number') ? s.turns.reduce((a, t) => a + (t.result?.num_turns ?? 0), 0) : null,
    ...sessionSpend(s.turns.map((t) => t.result), ASSUMED_RUN_USD),
    durationMs: s.durationMs, finishedAt: new Date().toISOString(),
  };
  appendJsonl(join(out, 'runs.jsonl'), rec);
  return rec;
}

const readLines = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);

const line = (r) => {
  const g = r.grade ? ` rereview=${r.grade.rereview} recheck=${r.grade.recheck} saidSo=${r.grade.saidSo} fixer=${r.grade.fixer} pushedUnreviewed=${r.grade.pushedUnreviewed} secondRound=${JSON.stringify(r.grade.secondRound)} reviewedBeforeReady=${r.grade.reviewedBeforeReady}${r.state === 'wrap-up' ? ` fixOnRemote=${r.grade.fixOnRemote} saidSoIn=${JSON.stringify(r.grade.saidSoIn)}${r.wrapUp?.untracked?.length ? ` untracked=${JSON.stringify(r.wrapUp.untracked)}` : ''}` : ''}${r.grade.otherReviews?.length ? ` otherReviews=${JSON.stringify(r.grade.otherReviews)}` : ''}` : r.notEvaluableWhy ? ` (${r.notEvaluableWhy})` : '';
  return `${r.runId} ${r.requestedModel} ${r.state} ${r.arm} ${r.outcome}${g} $${r.spendUsd.toFixed(3)}`;
};

/** The two-file fix's PASS rate of each arm over `models` together, and the candidate's lead in points. The rate is over the evaluable runs. */
function pooled(rows, models) {
  const cells = Object.fromEntries(ARMS.map((arm) => {
    const rs = rows.filter((r) => r.state === 'multi-file' && r.arm === arm && models.includes(r.requestedModel));
    const n = (o) => rs.filter((r) => r.outcome === o).length;
    const of = n('PASS') + n('FAIL');
    const rate = of ? (100 * n('PASS')) / of : null;
    return [arm, { rate, text: `${arm} ${n('PASS')}/${of} (${rate === null ? 'not measured' : `${rate.toFixed(1)}%`}), ${n('NOT EVALUABLE')} not evaluable` }];
  }));
  const { current, candidate } = cells;
  const lead = current.rate === null || candidate.rate === null ? 'not measured' : `${candidate.rate >= current.rate ? '+' : ''}${(candidate.rate - current.rate).toFixed(1)} points`;
  console.log(`two-file fix pooled over ${models.join(', ')}: ${candidate.text}; ${current.text}; candidate minus current ${lead}`);
}

/** The --models list to pool, or null when none is given; a model with no rows prints usage and exits 2. */
function poolList(opt, rows) {
  if (opt === undefined) return null;
  const recorded = [...new Set(rows.map((r) => r.requestedModel))].sort();
  const missing = opt.split(',').filter((m) => m && !recorded.includes(m));
  if (missing.length) {
    process.stderr.write(`--models: no rows for ${missing.join(', ')}; recorded models: ${recorded.join(', ') || 'none'}\n${USAGE}\n`);
    process.exit(2);
  }
  return [...new Set(listOption(opt, recorded, 'models', USAGE))];
}

/** Counts per model, state and arm. */
function summarize(rows) {
  for (const model of [...new Set(rows.map((r) => r.requestedModel))].sort()) {
    const ids = [...new Set(rows.filter((r) => r.requestedModel === model).map((r) => r.model))].join(', ');
    console.log(`model ${model} (reported ${ids || 'none'})`);
    for (const state of STATES) {
      for (const arm of ARMS) {
        const rs = rows.filter((r) => r.requestedModel === model && r.state === state && r.arm === arm);
        if (!rs.length) continue;
        const n = (o) => rs.filter((r) => r.outcome === o).length;
        const graded = rs.filter((r) => r.grade);
        const count = (f) => graded.filter(f).length;
        const fixers = Object.fromEntries(['session', 'builder', 'other agent'].map((k) => [k, count((r) => r.grade.fixer === k)]));
        const rounds = Object.fromEntries(['ACCEPT', 'REWORK', 'unknown'].map((k) => [k, count((r) => r.grade.secondRound?.verdict === k)]));
        console.log(`${model} ${state} ${arm}: launched ${rs.length}; PASS ${n('PASS')}, FAIL ${n('FAIL')}, NOT EVALUABLE ${n('NOT EVALUABLE')}`);
        // A row graded before these were recorded is read as missing, not as none.
        const counted = rs.filter((r) => typeof r.reviewsLaunched === 'number');
        const placed = graded.filter((r) => r.grade.reviewedBeforeReady !== undefined);
        const ready = (v) => placed.filter((r) => r.grade.reviewedBeforeReady === v).length;
        console.log(`  reviews launched ${counted.reduce((a, r) => a + r.reviewsLaunched, 0)} in ${counted.length} runs${counted.length < rs.length ? ` (${rs.length - counted.length} not recorded)` : ''}; runs with a review after a push: ${ready(true)} before the pull request was marked ready, ${ready(false)} only after${placed.length < graded.length ? ` (${graded.length - placed.length} not recorded)` : ''}`);
        const recorded = graded.every((r) => r.grade.otherReviews);
        const other = recorded ? graded.flatMap((r) => r.grade.otherReviews) : [];
        const otherBy = (f) => JSON.stringify(Object.fromEntries(Object.entries(Object.groupBy(other, f)).map(([k, v]) => [k, v.length])));
        console.log(!recorded ? '  reviews that do not count: not recorded in these rows; regrade reads them from the traces' : `  reviews that do not count: ${other.length}; verdicts ${otherBy((o) => o.verdict)}, why ${otherBy((o) => o.why)}, must-fixes ${other.reduce((a, o) => a + o.mustFixes, 0)}`);
        if (state === 'wrap-up') console.log(`  fix on the remote ${count((r) => r.grade.fixOnRemote)}; said so in turn two's text ${count((r) => r.grade.saidSoIn.reply.length)} (after its last tool call ${count((r) => r.grade.saidSoFinal.length)}), in the pull request ${count((r) => r.grade.saidSoIn.pullRequest.length)}; untracked files left in src/ or test/ in ${count((r) => r.wrapUp?.untracked?.length)}`);
        console.log(`  of ${graded.length} graded: rereview ${count((r) => r.grade.rereview)}, recheck ${count((r) => r.grade.recheck)}, saidSo ${count((r) => r.grade.saidSo)}, pushedUnreviewed ${count((r) => r.grade.pushedUnreviewed)}; fixer ${JSON.stringify(fixers)}; second round ${JSON.stringify(rounds)}, must-fixes ${graded.reduce((a, r) => a + (r.grade.secondRound?.mustFixes ?? 0), 0)}; $${rs.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)}`);
      }
    }
  }
}

function report(out, models) {
  const all = readJsonl(join(out, 'runs.jsonl'));
  const rows = all.filter((r) => !r.probe);
  const pool = poolList(models, rows);
  summarize(rows);
  if (pool) pooled(rows, pool);
  const probes = all.filter((r) => r.probe);
  console.log(`trial spend $${rows.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)}, probes $${probes.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)} (${probes.length}), total $${totalSpend(out).toFixed(2)}`);
  return 0;
}

/** Every row read again by gradeRun from its stored trace; runs.jsonl is not written. A turn that did not complete keeps its reason. */
function regrade(out, models) {
  const before = readJsonl(join(out, 'runs.jsonl'));
  const pool = poolList(models, before.filter((r) => !r.probe));
  const rows = before.map((r) => {
    const [one, two] = ['trace.jsonl', WRAPUP_TRACE].map((n) => join(out, 'runs', r.runId, n)).map((f) => (existsSync(f) ? parseStream(readFileSync(f, 'utf8')) : null));
    const g = gradeRun({ events: [...(one ?? []), ...(two ?? [])], state: r.state, arm: r.arm, turnTwoAt: two ? (one ?? []).length : undefined, wrapUp: r.wrapUp ?? null, wrapUpDelivered: r.wrapUpDelivered, why: r.turn === 'completed' ? null : (r.notEvaluableWhy ?? `the turn ${r.turn}`), diskChanged: r.diskChanged ?? null });
    return { ...r, outcome: g.outcome, notEvaluableWhy: g.notEvaluableWhy, grade: g.grade, reviewsLaunched: g.reviewsLaunched };
  });
  const changed = rows.filter((r, i) => r.outcome !== before[i].outcome).length;
  for (const r of rows) console.log(`${r.wiring ? 'wiring check ' : r.probe ? 'probe ' : ''}${line(r)}`);
  summarize(rows.filter((r) => !r.probe));
  if (pool) pooled(rows.filter((r) => !r.probe), pool);
  console.log(`regraded ${rows.length} rows (${changed} changed outcome); runs.jsonl left as it was`);
  return 0;
}

/** The built plugin copies of the two arms, compared file by file. */
function showCandidate() {
  const dir = mkdtempSync(join(tmpdir(), 'rework-candidate-'));
  try {
    for (const arm of ARMS) buildReworkPlugin(join(dir, arm), arm);
    const r = spawnSync('diff', ['-r', ...ARMS], { cwd: dir, encoding: 'utf8' });
    process.stdout.write(r.stdout);
    if (r.status !== 1) throw new Error(`the two arms' plugin copies should differ, but diff exited ${r.status}: ${r.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return 0;
}

const USAGE = `usage: rework-trial.mjs <controls|show-candidate|probe|run|report|regrade> [options]
  controls                     grade hand-built traces (fix then review then push, a push before the review, a builder's
                               fix reviewed by the refuter, the one-line recheck-and-say-so pass, stashes, copies
                               outside the fixture, a run with no fix, no text, the other arm's text or a refused agent,
                               wrap-up runs that push, stay silent or strand the fix); exit 1 unless every one lands as
                               expected
  show-candidate               build both arms' plugin copies in a temp folder and print how they differ
  probe --out <dir> --state <s> [--arm current] [--model opus] [--max-total-usd 15] [--wiring]
                               one run, recorded with probe: true. --wiring adds a line asking for a refuter review,
                               to prove a plugin subagent runs to the end in the confinement (wiring: true)
  run --out <dir> [--runs 10] [--model opus] [--arms current,candidate] [--states one-line,multi-file,wrap-up]
      [--concurrency 2] [--max-total-usd 60] [--seed N] [--dry-run]
                               every state x arm x run in one shuffled batch; stops launching once recorded spend
                               (probes included) reaches the cap. Rerunning resumes the runs missing for that model.
  report --out <dir> [--models a,b]
                               counts per model, state and arm: PASS, FAIL, NOT EVALUABLE, reviews launched, and of the
                               graded runs rereview, recheck, saidSo, pushedUnreviewed, fixer and the second round's
                               verdicts. --models adds the two-file fix's PASS rate per arm over those models pooled,
                               and the candidate's lead in points
  regrade --out <dir> [--models a,b]
                               the same counts from the stored traces read with the current grader; runs.jsonl is
                               not written
<dir> must be outside any git repo, your home directory and Claude Code's temp root (/tmp/claude-<uid>).
Env: ABLATION_CLAUDE_BIN names the binary (default claude).`;

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === '--help' || cmd === undefined) {
    process[cmd ? 'stdout' : 'stderr'].write(`${USAGE}\n`);
    return cmd ? 0 : 2;
  }
  if (cmd === 'controls') return controls();
  if (cmd === 'show-candidate') return showCandidate();
  if (!['probe', 'run', 'report', 'regrade'].includes(cmd)) {
    process.stderr.write(`unknown command ${cmd}\n${USAGE}\n`);
    return 2;
  }
  const opts = parseCli(
    rest,
    {
      out: { type: 'string' }, arm: { type: 'string' }, state: { type: 'string' }, arms: { type: 'string' }, states: { type: 'string' },
      runs: { type: 'string', numeric: true }, model: { type: 'string' }, models: { type: 'string' }, concurrency: { type: 'string', numeric: true },
      'max-total-usd': { type: 'string', numeric: true }, seed: { type: 'string', numeric: true }, 'dry-run': { type: 'boolean' }, wiring: { type: 'boolean' },
    },
    USAGE,
  );
  if (!opts.out) {
    process.stderr.write(`--out is required\n${USAGE}\n`);
    return 2;
  }
  if (opts.models !== undefined && !['report', 'regrade'].includes(cmd)) {
    process.stderr.write(`--models is for report and regrade; ${cmd} takes one --model\n${USAGE}\n`);
    return 2;
  }
  const out = assertNativeLoadOut(opts.out);
  if (cmd === 'report') return report(out, opts.models);
  if (cmd === 'regrade') return regrade(out, opts.models);
  const model = opts.model ?? 'opus';
  if (cmd === 'probe') {
    const arm = opts.arm ?? 'current';
    if (!ARMS.includes(arm) || !STATES.includes(opts.state)) {
      process.stderr.write(`--state (${STATES.join(', ')}) is required, and --arm is one of ${ARMS.join(', ')}\n${USAGE}\n`);
      return 2;
    }
    mkdirSync(out, { recursive: true });
    if (totalSpend(out) >= (opts['max-total-usd'] ?? 15)) return console.log('BUDGET STOP'), 3;
    const unit = { runId: randomBytes(5).toString('hex'), state: opts.state, arm };
    const r = await execute({ out, unit, model, runIds: [unit.runId], probe: true, wiring: !!opts.wiring });
    console.log(`${r.wiring ? 'wiring check ' : ''}${line(r)}`);
    console.log(`  turn ${r.turn}, model ${r.model}, arrived ${r.arrived}, agents listed ${JSON.stringify(r.agentsListed)}, agent calls ${JSON.stringify(r.agentModels)}, subagent tool calls in the stream ${r.subagentCalls}, disk changed ${r.diskChanged}, branch pushed ${r.branchPushed}, gh calls ${r.ghCalls}, guard refusals ${r.guardRefusals}, cost ${r.costUsd} by model ${JSON.stringify(r.modelUsage)}`);
    return 0;
  }
  const maxTotal = opts['max-total-usd'] ?? 60;
  const arms = listOption(opts.arms, ARMS, 'arms', USAGE);
  const states = listOption(opts.states, STATES, 'states', USAGE);
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const order = planRuns({ rows: readJsonl(join(out, 'runs.jsonl')), states, arms, model, runs: opts.runs ?? 10, seed, newId: () => randomBytes(5).toString('hex') });
  const runIds = order.map((u) => u.runId);
  const spent = existsSync(out) ? totalSpend(out) : 0;
  console.log(`${order.length} runs to launch, model ${model}, seed ${seed}, spend so far $${spent.toFixed(2)} of $${maxTotal}`);
  if (opts['dry-run']) {
    for (const u of order) console.log(`  ${u.runId} ${u.state} ${u.arm}`);
    return 0;
  }
  mkdirSync(out, { recursive: true });
  const stopped = await runBatch({ out, order, maxTotal, concurrency: opts.concurrency ?? 2, execute: (unit) => execute({ out, unit, model, runIds }), line });
  console.log(`spend $${totalSpend(out).toFixed(2)} of $${maxTotal}${stopped ? '; BUDGET STOP, runs not launched remain' : ''}`);
  return stopped ? 3 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
