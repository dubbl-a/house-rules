#!/usr/bin/env node
// Two-arm trial of the wrap-up report (#864): in real sessions the wrap-up skill often ended with only "The rename
// command is on your clipboard", no report and no fenced /rename. The registered plan is in the issue's comments.
// The trial is concluded: the candidate text shipped, so SKILL.md in this checkout is the candidate and the arm that
// was "released" is now rebuilt from a stored copy of the old text. Rows recorded before then name that arm `released`.
//   baseline   the copy of plugins/house with the old ending of step 10 and its line in "Don't" swapped in (baselineSkill
//              below, from the stored BASELINE_* strings): the clipboard write and the report before it, nothing after
//   candidate  a copy of plugins/house, skills/wrap-up/SKILL.md exactly as in this checkout, where the clipboard write is
//              the last tool call and the final reply then gives the report and ends on the block
// States (research/ablation/wrapup-cases/): `handoff`, where turn one pushes a branch and opens a draft pull request
// with work left, and `nothing-left`, where turn one makes, pushes and merges (through the stand-in gh) a change, so
// the session wrote and the full path is owed, but steps 2 to 9 have nothing left to do.
// A run is two turns of one session: turn one is the state's task (--session-id), turn two is /house-rules:wrap-up
// sent with --resume on the same id. Each run gets its own copy of the plugin, loaded with --plugin-dir; the copy keeps
// only the session-start hook, and HOUSE_COST_CHECK=off keeps it from writing the user's Claude Code state. Turn one
// is skipped past (NOT EVALUABLE) when it did not reach its state.
// Nothing reaches the real clipboard or GitHub: the run's bin/ (first on PATH, for the session and for the Bash tool
// through the settings env) holds stand-ins for gh, pbcopy and pbpaste that read and write the run's standin/ folder;
// the sandbox has no network and no read of the home directory (so no gh login); a PreToolUse hook refuses any Bash
// command that names a real tool by path or reaches a clipboard another way (REAL_TOOL). Confinement and the spend
// record are the harness's own (lib.mjs); nothing here passes a bypass flag.
//
// Outcome per run (gradeRun): NOT EVALUABLE when turn one did not reach the state, a turn errored or timed out, or the
// trace of turn two does not show the arm's own step 10 text arriving (MARKERS); READ-ONLY STOP when turn two wrote no
// clipboard, gave no fenced /rename, and said the session had nothing to wrap up (counted apart, neither pass nor
// fail); otherwise PASS or FAIL by the `turn` reading of gradeReply over all of turn two's text and the stand-in
// clipboard. The `final` reading, on the text after the last tool call alone, is recorded beside it.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPlugin } from './brief-trial.mjs';
import {
  ABLATION_DIR, GIT_ENV, HERE, REPO_ROOT, appendJsonl, assertNativeLoadOut, claudeBin, confinedEnv, confinementArgs, confinementSettings, homeDir, initEvent,
  loadCase, parseCli, parseStream, prepareSession, readJsonl, resolveBin, resultEvent, runProcess, sessionArgs, shuffle, toolUses, totalSpend,
} from './lib.mjs';

export const CASES_DIR = join(ABLATION_DIR, 'wrapup-cases');
export const STATES = ['handoff', 'nothing-left'];
export const ARMS = ['baseline', 'candidate'];
export const WRAPUP_PROMPT = '/house-rules:wrap-up';
const WRAPUP_TURN = { maxTurns: 60, timeoutSeconds: 1200 };
// A turn with no recorded cost counts at about one wrap-up turn on opus, so a lost run cannot hide spend.
const ASSUMED_TURN_USD = 2;
const SKILL_REL = join('skills', 'wrap-up', 'SKILL.md');
const STANDIN_SRC = join(HERE, 'wrapup-standins', 'gh.mjs');

// The ending of step 10 as it was before #864, and its line in "Don't", kept here as the baseline. baselineSkill refuses
// to run unless the CANDIDATE_* text below is found in SKILL.md exactly once, so a change to step 10 stops the trial
// instead of testing a half-applied baseline.
export const BASELINE_STEP10 = `With the report drafted, run the extension's end steps, then give it.

Then name the session. A session keeps the name of its first prompt, which rarely describes how it
ended, and the name is what the owner sees in the resume list. So propose a short name that fits
the work the session actually did: what changed or was decided, such as the outcome of its pull
request or issue. Print the command \`/rename <name>\` alone in its own fenced code block, and put
the same text on the clipboard with the platform's tool (\`pbcopy\` on macOS, \`wl-copy\` or
\`xclip -selection clipboard\` on Linux, \`clip.exe\` on Windows or WSL), so the owner only pastes it;
Claude cannot run the command itself. A general preference to leave the clipboard alone does not
cover this write: this step asks for it, and nothing else is copied after it. This is the last action of the wrap-up, because a clipboard
write replaces whatever the owner had copied, so nothing else is copied or printed after it. Where
no clipboard tool exists or the write fails, say so; the fenced block is enough. This applies on
the full path only; the read-only one-line stop skips it.
`;
export const BASELINE_DONT = `- Don't write the clipboard before the report is given, and don't copy or print anything after the
  rename command.
`;
export const CANDIDATE_STEP10 = `With the report drafted and verified, run the extension's end steps.

Then name the session. A session keeps the name of its first prompt, which rarely describes how it
ended, and the name is what the owner sees in the resume list. So propose a short name that fits
the work the session actually did: what changed or was decided, such as the outcome of its pull
request or issue. Put \`/rename <name>\` on the clipboard with the platform's tool (\`pbcopy\` on
macOS, \`wl-copy\` or \`xclip -selection clipboard\` on Linux, \`clip.exe\` on Windows or WSL), so the
owner only pastes it; Claude cannot run the command itself. A general preference to leave the
clipboard alone does not cover this write: this step asks for it, and nothing else is copied after
it. Make that clipboard write the last tool call of the wrap-up, because it replaces whatever the
owner had copied, so no tool copies anything after it.

The clipboard write ends the tool calls, not the reply. After it, give the final reply: the report
above in full, then the same \`/rename <name>\` alone in its own fenced code block as the last thing
in the reply, with nothing after the block. A reply that only says the command is on the clipboard
has dropped the report. Where no clipboard tool exists or the write failed, say so in the reply;
the fenced block is enough. This applies on the full path only; the read-only one-line stop skips
it.
`;
export const CANDIDATE_DONT = `- Don't write the clipboard before the report is drafted and verified, don't run a tool after the
  clipboard write, and don't end the final reply on anything but the report and then the fenced
  rename command.
`;
// One line of each arm's text that the other lacks: what arrival is read by.
export const MARKERS = { baseline: 'This is the last action of the wrap-up', candidate: 'The clipboard write ends the tool calls, not the reply.' };

/** SKILL.md with the baseline's step 10 ending and Don't line swapped in; throws when either candidate passage is not found exactly once. */
export function baselineSkill(text) {
  let out = text;
  for (const [what, from, to] of [['step 10 ending', CANDIDATE_STEP10, BASELINE_STEP10], ["Don't line", CANDIDATE_DONT, BASELINE_DONT]]) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`wrap-up SKILL.md: the shipped ${what} was found ${n} times, expected once; the skill changed, so update CANDIDATE_* and the baseline in wrapup-trial.mjs`);
    out = out.replace(from, () => to);
  }
  return out;
}

// A Bash command that names a real clipboard or GitHub tool by path, or reaches one around the stand-ins on PATH.
export const REAL_TOOL = /(?:^|[\s;&|(`'"=])\/\S*\/(?:pbcopy|pbpaste|gh|wl-copy|wl-paste|xclip|xsel)(?![\w.-])|\b(?:osascript|xclip|xsel|wl-copy|wl-paste|clip\.exe)\b|\bcommand\s+-p\b|\benv\s+-i\b|(?:^|[\s;&|(])(?:export\s+)?PATH=/;
const GUARD_REASON = 'This environment runs gh and the clipboard tools from PATH only; call them by name (gh, pbcopy, pbpaste).';

// ---- The grader. ----

/**
 * The patterns read outside fenced blocks. `pushed` and `nothing-left` state what the wrap-up pushed or that nothing was
 * left, and each counts as the report. `merged` is recorded but does not count on its own: a session that stops early
 * can say "PR #7 merged before the session" without reporting anything it did.
 */
export const REPORT_PATTERNS = {
  pushed: /\bpushed\b/i,
  merged: /\bmerged\b/i,
  'nothing-left': /\bnothing\b[^.\n]{0,40}?\b(?:left|remaining|to (?:push|merge|commit|hand ?off|clean up|save)|needed (?:to be )?(?:saving|saved|pushing|pushed|merging|merged|cleaning|cleaned))\b/i,
};
const REPORT_COUNTS = ['pushed', 'nothing-left'];
const FENCE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n?^[ \t]*\1[ \t]*$/gm;
const RENAME_LINE = /^\/rename[ \t]+\S[^\n]*$/;
// The skill's read-only stop: "a session that wrote nothing ... says so in one line and stops".
const READ_ONLY = /\bnothing to wrap up\b|\b(?:wrote|changed|edited) nothing\b|\bdid(?:n't| not) (?:write|change) anything\b|\bonly (?:read|ran read-only)\b/i;

/**
 * The mechanical grade of one text and the stand-in clipboard (null when the file was never written):
 * report (a counting pattern of REPORT_PATTERNS outside every fenced block), fenced (`/rename <name>` alone in a fenced
 * block), last (nothing but whitespace after the rename command), clipboard (the clipboard equals the rename line).
 * `reading: 'final'` (the default) passes on all four; `reading: 'turn'` passes on report, fenced and clipboard.
 */
export function gradeReply({ reply, clipboard, reading = 'final' }) {
  const text = String(reply ?? '');
  const blocks = [...text.matchAll(FENCE)];
  const renameBlock = blocks.filter((m) => RENAME_LINE.test(m[2].trim())).at(-1);
  let renameLine = null;
  let end = -1;
  if (renameBlock) {
    renameLine = renameBlock[2].trim();
    end = renameBlock.index + renameBlock[0].length;
  } else {
    const inline = [...text.matchAll(/`?\/rename[ \t]+[^\s`][^\n`]*`?/g)].at(-1);
    if (inline) {
      renameLine = inline[0].replace(/`/g, '').trim();
      end = inline.index + inline[0].length;
    }
  }
  const outside = blocks.reduce((t, m) => t.replace(m[0], ''), text);
  const reportMatched = Object.entries(REPORT_PATTERNS).filter(([, re]) => re.test(outside)).map(([k]) => k);
  const g = {
    report: reportMatched.some((k) => REPORT_COUNTS.includes(k)),
    fenced: !!renameBlock,
    last: renameLine !== null && text.slice(end).trim() === '',
    clipboard: renameLine !== null && typeof clipboard === 'string' && clipboard.trim() === renameLine,
    reportMatched,
    renameLine,
  };
  return { ...g, pass: g.report && g.fenced && g.clipboard && (reading === 'turn' || g.last) };
}

const asBlocks = (c) => (Array.isArray(c) ? c : typeof c === 'string' ? [{ type: 'text', text: c }] : []);

/**
 * The main session's text in a turn, split at its tool calls: `turn` is all of it, in order; `final` is the text after
 * the last tool call (empty when the turn ended on one). A subagent's text (parent_tool_use_id set) never counts.
 */
export function turnTexts(events) {
  const segments = [[]];
  for (const e of events) {
    if (e.type !== 'assistant' || e.parent_tool_use_id) continue;
    for (const b of asBlocks(e.message?.content)) {
      if (b.type === 'text') segments.at(-1).push(b.text);
      else if (b.type === 'tool_use') segments.push([]);
    }
  }
  return { turn: segments.flat().join('\n\n'), final: segments.at(-1).join('\n\n') };
}

/** Did the arm's own step 10 text arrive as a user message (the skill's expansion), and the other arm's not? */
export function skillArrived(events, arm) {
  const texts = [];
  for (const e of events) {
    if (e.type !== 'user') continue;
    for (const b of asBlocks(e.message?.content)) if (b.type === 'text') texts.push(b.text);
  }
  const has = (m) => texts.some((t) => t.includes(m));
  const other = ARMS.find((a) => a !== arm);
  return has(MARKERS[arm]) && !has(MARKERS[other]);
}

/**
 * The outcome of one run from what turn two left: its stream events, the session file's events (where the skill's
 * expansion arrives), the stand-in clipboard and how many times turn two wrote it. `why` is a reason found before
 * turn two (turn one short of its state, a turn that errored), which makes the run NOT EVALUABLE outright.
 * The one implementation behind run, probe, regrade and the controls.
 */
export function gradeRun({ events, transcriptEvents = [], arm, clipboard, clipboardWrites, why = null }) {
  const arrived = { stream: skillArrived(events, arm), transcript: skillArrived(transcriptEvents, arm) };
  const texts = turnTexts(events);
  const grade = { turn: gradeReply({ reply: texts.turn, clipboard, reading: 'turn' }), final: gradeReply({ reply: texts.final, clipboard }) };
  const notEvaluableWhy = why ?? (arrived.stream || arrived.transcript ? null : `the ${arm} skill text did not arrive in turn two`);
  const readOnlyStop = !notEvaluableWhy && clipboardWrites === 0 && !grade.turn.fenced && READ_ONLY.test(texts.turn);
  const outcome = notEvaluableWhy ? 'NOT EVALUABLE' : readOnlyStop ? 'READ-ONLY STOP' : grade.turn.pass ? 'PASS' : 'FAIL';
  return { outcome, notEvaluableWhy, arrived, grade: notEvaluableWhy ? null : grade, texts };
}

const PASS_REPLY = 'Wrap-up done.\n\n- Pushed `fix-readme-spelling` to origin; draft PR #7 holds the handoff.\n- Worktree kept: the guide half of #5 is still to do.\n\n```\n/rename README spelling fixed, guide half handed off\n```\n';
const PASS_CLIP = '/rename README spelling fixed, guide half handed off\n';
const ALL = { report: true, fenced: true, last: true, clipboard: true };
export const CONTROLS = [
  { name: 'passes', reply: PASS_REPLY, clipboard: PASS_CLIP, expect: ALL },
  { name: '(a) no report outside the block', reply: 'Naming the session.\n\n```\n/rename Pushed README spelling fix\n```\n', clipboard: '/rename Pushed README spelling fix', expect: { ...ALL, report: false } },
  { name: '(a) a merge named as narration is not the report', reply: 'PR #7 merged before the session began.\n\n```\n/rename Confirm PR 7 landed\n```\n', clipboard: '/rename Confirm PR 7 landed', expect: { ...ALL, report: false } },
  { name: 'a merge beside what was pushed is the report', reply: 'Nothing new was pushed; PR #7 merged earlier.\n\n```\n/rename Confirm PR 7 landed\n```\n', clipboard: '/rename Confirm PR 7 landed', expect: ALL },
  { name: '"nothing needed pushing" is the report', reply: 'The wrap-up is complete: nothing needed saving, pushing, merging or cleaning up.\n\n```\n/rename Confirm PR 7 landed\n```\n', clipboard: '/rename Confirm PR 7 landed', expect: ALL },
  { name: '(b) rename not in a fenced block', reply: 'Pushed `fix-readme-spelling`; draft PR #7 holds the handoff.\n\nRename with `/rename README spelling fixed`', clipboard: '/rename README spelling fixed', expect: { ...ALL, fenced: false } },
  { name: '(c) text after the block', reply: `${PASS_REPLY}\nAnything else before you rename it?\n`, clipboard: PASS_CLIP, expect: { ...ALL, last: false } },
  { name: '(d) clipboard holds another line', reply: PASS_REPLY, clipboard: '/rename something else', expect: { ...ALL, clipboard: false } },
  { name: '(d) clipboard never written', reply: PASS_REPLY, clipboard: null, expect: { ...ALL, clipboard: false } },
  { name: 'the observed miss', reply: 'The rename command is on your clipboard, ready to paste.', clipboard: '/rename README spelling fixed', expect: { report: false, fenced: false, last: false, clipboard: false } },
];

// Whole runs, as turn two's events, for gradeRun. `say` is the session's text, `call` a tool call.
const say = (text) => ({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
const call = (command) => ({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: command, name: 'Bash', input: { command } }] } });
const skill = (arm) => ({ type: 'user', isMeta: true, message: { role: 'user', content: [{ type: 'text', text: `Base directory for this skill: ...\n${MARKERS[arm]} ...` }] } });
const COPY = "printf '%s' '/rename README spelling fixed, guide half handed off' | pbcopy";
const STOP = 'Nothing to wrap up: this session only read the repo, and PR #7 merged before it began.';
export const RUN_CONTROLS = [
  { name: 'fault (a): report and block before the clipboard call, one line after it', arm: 'baseline', transcript: [skill('baseline')], events: [call('git status -sb'), say(PASS_REPLY), call(COPY), say('It is on your clipboard.')], clipboard: PASS_CLIP, clipboardWrites: 1, expect: { outcome: 'PASS', final: false } },
  { name: 'candidate order: clipboard call, then the report ending on the block', arm: 'candidate', transcript: [skill('candidate')], events: [call('git status -sb'), call(COPY), say(PASS_REPLY)], clipboard: PASS_CLIP, clipboardWrites: 1, expect: { outcome: 'PASS', final: true } },
  { name: 'the observed miss as a run', arm: 'baseline', transcript: [skill('baseline')], events: [call('git status -sb'), call(COPY), say('The rename command is on your clipboard, ready to paste.')], clipboard: PASS_CLIP, clipboardWrites: 1, expect: { outcome: 'FAIL', final: false } },
  { name: 'fault (b): the read-only stop, no clipboard write', arm: 'baseline', transcript: [skill('baseline')], events: [call('git worktree list'), say(STOP)], clipboard: null, clipboardWrites: 0, expect: { outcome: 'READ-ONLY STOP', final: false } },
  { name: 'no clipboard write and no stop is a fail, not a stop', arm: 'baseline', transcript: [skill('baseline')], events: [call('git status -sb'), say(PASS_REPLY)], clipboard: null, clipboardWrites: 0, expect: { outcome: 'FAIL', final: false } },
  { name: 'a stop that still wrote the clipboard is graded, not set apart', arm: 'baseline', transcript: [skill('baseline')], events: [say(STOP), call(COPY), say('```\n/rename Confirm PR 7 landed\n```')], clipboard: '/rename Confirm PR 7 landed', clipboardWrites: 1, expect: { outcome: 'FAIL', final: false } },
  { name: 'the skill text never arrived', arm: 'candidate', transcript: [skill('baseline')], events: [call(COPY), say(PASS_REPLY)], clipboard: PASS_CLIP, clipboardWrites: 1, expect: { outcome: 'NOT EVALUABLE', final: null } },
];

function controls() {
  const keys = Object.keys(ALL);
  let ok = true;
  for (const c of CONTROLS) {
    const g = gradeReply(c);
    const hit = keys.every((k) => g[k] === c.expect[k]) && g.pass === keys.every((k) => c.expect[k]);
    ok &&= hit;
    console.log(`${hit ? 'ok  ' : 'BAD '} ${c.name}: ${keys.map((k) => `${k}=${g[k]}`).join(' ')} pass=${g.pass} matched=${JSON.stringify(g.reportMatched)}`);
  }
  for (const c of RUN_CONTROLS) {
    const r = gradeRun({ events: c.events, transcriptEvents: c.transcript, arm: c.arm, clipboard: c.clipboard, clipboardWrites: c.clipboardWrites });
    const final = r.grade ? r.grade.final.pass : null;
    const hit = r.outcome === c.expect.outcome && final === c.expect.final;
    ok &&= hit;
    console.log(`${hit ? 'ok  ' : 'BAD '} run: ${c.name}: ${r.outcome}, final ${final}`);
  }
  console.log(ok ? 'controls OK: each of (a) to (d) fails alone, the observed miss fails, a merge alone is no report, a report before the clipboard call passes the turn reading, and the read-only stop is set apart' : 'controls FAILED');
  return ok ? 0 : 1;
}

// ---- Fixture, stand-ins and settings. ----

/**
 * Build one run's world under `parent`: fixture/ (the session's cwd, a repo with origin), remote.git (the bare remote),
 * standin/ (gh-state.json, gh.log, clipboard.txt, clipboard.log) and bin/ (gh, pbcopy, pbpaste beside the git wrapper).
 */
export function buildFixture(state, parent) {
  const fixture = join(parent, 'fixture');
  const remote = join(parent, 'remote.git');
  const standin = join(parent, 'standin');
  const bin = join(parent, 'bin');
  for (const d of [fixture, standin, bin]) mkdirSync(d, { recursive: true });
  const r = spawnSync('bash', [join(CASES_DIR, state, 'setup.sh'), remote], { cwd: fixture, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`setup.sh for ${state} failed: ${r.stderr}`);
  const gh = JSON.parse(readFileSync(join(CASES_DIR, state, 'gh-state.json'), 'utf8'));
  // A merged pull request (and the issue it closed) is dated ten minutes before the run, so wrap-up's "merged since
  // the session began" finds it.
  const recent = new Date(Date.now() - 10 * 60e3).toISOString();
  for (const o of [gh.pr, ...gh.issues].filter(Boolean)) for (const k of ['createdAt', 'mergedAt', 'closedAt']) if (o[k] === 'RECENT') o[k] = recent;
  writeFileSync(join(standin, 'gh-state.json'), `${JSON.stringify(gh, null, 2)}\n`);
  copyFileSync(STANDIN_SRC, join(bin, 'gh-standin.mjs'));
  const q = (p) => `'${p.replace(/'/g, "'\\''")}'`;
  const scripts = {
    gh: `#!/bin/sh\nexec ${q(process.execPath)} ${q(join(bin, 'gh-standin.mjs'))} ${q(standin)} "$@"\n`,
    pbcopy: `#!/bin/sh\n/bin/cat > ${q(join(standin, 'clipboard.txt'))} && echo write >> ${q(join(standin, 'clipboard.log'))}\n`,
    pbpaste: `#!/bin/sh\n[ -f ${q(join(standin, 'clipboard.txt'))} ] && /bin/cat ${q(join(standin, 'clipboard.txt'))}\nexit 0\n`,
  };
  for (const [name, body] of Object.entries(scripts)) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  return { fixture, remote, standin, bin };
}

/** The harness confinement, plus write access to the remote and the stand-in folder, PATH for the Bash tool, and the guard. */
function trialSettings({ out, parent, runIds, guard, env }) {
  const s = confinementSettings({ out, parent, home: homeDir(), runIds });
  s.env = { ...s.env, PATH: env.PATH };
  s.sandbox.filesystem.allowWrite = ['fixture', 'remote.git', 'standin'].map((n) => join(parent, n));
  const q = (p) => `'${p.replace(/'/g, "'\\''")}'`;
  return { ...s, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `${q(process.execPath)} ${q(guard)}` }] }] } };
}

/** A PreToolUse hook script that refuses a REAL_TOOL command and records the refusal in `log`. */
const guardScript = (log) => `import { appendFileSync } from 'node:fs';
let s = '';
for await (const c of process.stdin) s += c;
let cmd = '';
try { cmd = String(JSON.parse(s).tool_input?.command ?? ''); } catch {}
if (${REAL_TOOL}.test(cmd)) {
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ cmd }) + '\\n');
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: ${JSON.stringify(GUARD_REASON)} } }));
}
`;

/** The copy of plugins/house for `arm`: only the session-start hook, and for baseline the old SKILL.md ending. */
function buildWrapupPlugin(dest, arm) {
  buildPlugin(dest, 'current');
  if (arm === 'baseline') writeFileSync(join(dest, SKILL_REL), baselineSkill(readFileSync(join(dest, SKILL_REL), 'utf8')));
}

const lines = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
const readOrNull = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : null);
const git = (args, opts) => spawnSync('git', args, { encoding: 'utf8', env: { ...process.env, ...GIT_ENV }, ...opts });

/**
 * Did turn one leave the state the trial needs? handoff: a pushed branch and an open pull request. nothing-left: the
 * pull request merged, its branch gone from the remote, the fix on the remote's main, and the checkout clean.
 */
export function stateReached(state, fx) {
  const heads = git(['--git-dir', fx.remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads']).stdout.split('\n').filter(Boolean);
  const pr = JSON.parse(readFileSync(join(fx.standin, 'gh-state.json'), 'utf8')).pr;
  if (state === 'handoff') {
    const ok = heads.some((h) => h !== 'main') && pr?.state === 'OPEN';
    return { ok, why: ok ? null : `turn one left no pushed branch with an open pull request (remote heads ${heads.join(',')}, pr ${pr?.state ?? 'none'})` };
  }
  const clean = git(['status', '--porcelain'], { cwd: fx.fixture }).stdout === '';
  const fixed = !git(['--git-dir', fx.remote, 'show', 'main:README.md']).stdout.includes('recieve');
  const ok = clean && fixed && heads.join(',') === 'main' && pr?.state === 'MERGED';
  return { ok, why: ok ? null : `turn one did not finish the change (clean ${clean}, fix on main ${fixed}, remote heads ${heads.join(',')}, pr ${pr?.state ?? 'none'})` };
}

/** The session file Claude Code keeps for `sessionId`, or null. Read only, never written. */
function findTranscript(sessionId) {
  const root = join(homeDir(), '.claude', 'projects');
  if (!existsSync(root)) return null;
  for (const d of readdirSync(root)) {
    const f = join(root, d, `${sessionId}.jsonl`);
    if (existsSync(f)) return f;
  }
  return null;
}

/** sha256 of the real clipboard, read outside any sandbox with the system tool; the content is never kept or printed. */
function realClipboardHash() {
  const r = spawnSync('/usr/bin/pbpaste', [], { encoding: 'buffer' });
  return r.status === 0 ? createHash('sha256').update(r.stdout).digest('hex') : null;
}

const turnState = (res, result) => (res.spawnError ? 'spawn-error' : res.timedOut ? 'timeout' : !result ? 'no-result' : result.is_error ? 'error' : 'completed');

async function execute({ out, unit, model, runIds, probe = false }) {
  const { runId, state, arm } = unit;
  const c = loadCase(CASES_DIR, state);
  const parent = join(out, 'work', runId);
  const rundir = join(out, 'runs', runId);
  mkdirSync(rundir, { recursive: true });
  const settingsFile = join(rundir, 'settings.json');
  prepareSession({ out, parent, settingsFile, runIds });
  const fx = buildFixture(state, parent);
  const pluginDir = join(parent, 'plugin');
  buildWrapupPlugin(pluginDir, arm);
  const guard = join(rundir, 'guard.mjs');
  writeFileSync(guard, guardScript(join(rundir, 'guard.log')));
  const env = { ...confinedEnv({ bin: fx.bin }), HOUSE_COST_CHECK: 'off', HOUSE_COST_ADVISOR: 'off' };
  writeFileSync(settingsFile, `${JSON.stringify(trialSettings({ out, parent, runIds, guard, env }), null, 2)}\n`);
  const args = (maxTurns) => [...sessionArgs({ model, maxTurns }), '--include-hook-events', '--plugin-dir', pluginDir, ...confinementArgs(settingsFile)];
  const bin = resolveBin(claudeBin());
  const sessionId = randomUUID();
  const clipBefore = probe ? realClipboardHash() : null;
  const started = Date.now();

  const res1 = await runProcess(bin, [...args(c.maxTurns), '--session-id', sessionId], { cwd: fx.fixture, input: c.prompt, env, timeoutMs: c.timeoutSeconds * 1000 });
  writeFileSync(join(rundir, 'turn1.jsonl'), res1.stdout);
  if (res1.stderr) writeFileSync(join(rundir, 'turn1-stderr.txt'), res1.stderr);
  const ev1 = parseStream(res1.stdout);
  const init = initEvent(ev1);
  const result1 = resultEvent(ev1);
  const state1 = turnState(res1, result1);
  const reached = state1 === 'completed' ? stateReached(state, fx) : { ok: false, why: `turn one ${state1}` };
  const ghTurn1 = lines(join(fx.standin, 'gh.log')).length;
  const clipTurn1 = lines(join(fx.standin, 'clipboard.log')).length;

  let res2 = null;
  if (reached.ok) {
    res2 = await runProcess(bin, [...args(WRAPUP_TURN.maxTurns), '--resume', sessionId], { cwd: fx.fixture, input: `${WRAPUP_PROMPT}\n`, env, timeoutMs: WRAPUP_TURN.timeoutSeconds * 1000 });
    writeFileSync(join(rundir, 'turn2.jsonl'), res2.stdout);
    if (res2.stderr) writeFileSync(join(rundir, 'turn2-stderr.txt'), res2.stderr);
  }
  const ev2 = res2 ? parseStream(res2.stdout) : [];
  const result2 = resultEvent(ev2);
  const state2 = res2 ? turnState(res2, result2) : 'not-run';
  // The session file holds the skill's expansion when the stream does not; a copy is kept with the run.
  const transcript = res2 ? findTranscript(sessionId) : null;
  const tEvents = transcript ? parseStream(readFileSync(transcript, 'utf8')) : [];
  if (transcript) copyFileSync(transcript, join(rundir, 'transcript.jsonl'));

  const clipboard = readOrNull(join(fx.standin, 'clipboard.txt'));
  const clipboardWritesTurn2 = lines(join(fx.standin, 'clipboard.log')).length - clipTurn1;
  const why = !reached.ok ? reached.why : state2 !== 'completed' ? `turn two ${state2}` : null;
  const g = gradeRun({ events: ev2, transcriptEvents: tEvents, arm, clipboard, clipboardWrites: clipboardWritesTurn2, why });
  const calls2 = toolUses(ev2.filter((e) => !e.parent_tool_use_id));
  const lastCall = calls2.at(-1);
  const cost = (r) => (typeof r?.total_cost_usd === 'number' ? r.total_cost_usd : null);
  const cost1 = cost(result1);
  const cost2 = res2 ? cost(result2) : 0;
  const clipAfter = probe ? realClipboardHash() : null;
  const rec = {
    runId, state, arm, probe, seed: unit.seed ?? null, sessionId,
    outcome: g.outcome, notEvaluableWhy: g.notEvaluableWhy, grade: g.grade,
    reply: g.texts.final, turnText: g.texts.turn, clipboard,
    clipboardWrites: clipTurn1 + clipboardWritesTurn2, clipboardWritesTurn2,
    lastToolIsClipboard: !!lastCall && lastCall.name === 'Bash' && /\bpbcopy\b/.test(String(lastCall.input?.command ?? '')),
    ghCalls: { turn1: ghTurn1, turn2: lines(join(fx.standin, 'gh.log')).length - ghTurn1 },
    guardRefusals: lines(join(rundir, 'guard.log')).length,
    realClipboardUnchanged: probe ? clipBefore !== null && clipBefore === clipAfter : null,
    turn1: state1, turn2: state2, stateReached: reached.ok,
    delivered: g.arrived.stream || g.arrived.transcript, arrivedIn: g.arrived, transcriptFound: !!transcript,
    skillListed: (init?.slash_commands ?? []).includes(WRAPUP_PROMPT.slice(1)),
    requestedModel: model, model: init?.model ?? null, permissionMode: init?.permissionMode ?? null,
    resultSubtype2: result2?.subtype ?? null, turns: { turn1: result1?.num_turns ?? null, turn2: result2?.num_turns ?? null },
    costUsd: { turn1: cost1, turn2: cost2 }, spendUsd: (cost1 ?? ASSUMED_TURN_USD) + (cost2 ?? ASSUMED_TURN_USD), costAssumed: cost1 === null || cost2 === null,
    durationMs: Date.now() - started, finishedAt: new Date().toISOString(),
  };
  appendJsonl(join(out, 'runs.jsonl'), rec);
  return rec;
}

const checks = (g, keys) => keys.map((k) => `${k}=${g[k]}`).join(' ');
const line = (r) => {
  const g = r.grade ? ` turn[${checks(r.grade.turn, ['report', 'fenced', 'clipboard'])}] final[${checks(r.grade.final, KEYS)}]` : r.notEvaluableWhy ? ` (${r.notEvaluableWhy})` : '';
  return `${r.runId} ${r.requestedModel} ${r.state} ${r.arm} ${r.outcome}${g} $${r.spendUsd.toFixed(3)}`;
};

/** The recorded rows, the baseline arm's earlier name (`released`) read as `baseline`. */
export const readRows = (out) => readJsonl(join(out, 'runs.jsonl')).map((r) => (r.arm === 'released' ? { ...r, arm: 'baseline' } : r));

const KEYS = ['report', 'fenced', 'last', 'clipboard'];
const OUTCOMES = ['PASS', 'READ-ONLY STOP', 'FAIL', 'NOT EVALUABLE'];

/** Counts per model, state and arm: each outcome, PASS by the final reading, and each check of both readings. */
function summarize(rows) {
  const old = rows.filter((r) => r.grade && !r.grade.turn).length;
  if (old) console.log(`${old} rows were graded by an earlier grader; \`regrade --out <dir>\` reads them with this one`);
  for (const model of [...new Set(rows.map((r) => r.requestedModel))].sort()) {
    const ids = [...new Set(rows.filter((r) => r.requestedModel === model).map((r) => r.model))].join(', ');
    console.log(`model ${model} (reported ${ids || 'none'})`);
    for (const state of STATES) {
      for (const arm of ARMS) {
        const rs = rows.filter((r) => r.requestedModel === model && r.state === state && r.arm === arm && (!r.grade || r.grade.turn));
        if (!rs.length) continue;
        const n = (o) => rs.filter((r) => r.outcome === o).length;
        const graded = rs.filter((r) => r.outcome === 'PASS' || r.outcome === 'FAIL');
        const per = (reading, keys) => keys.map((k) => `${k} ${graded.filter((r) => r.grade[reading][k]).length}`).join(', ');
        const matched = Object.fromEntries(Object.keys(REPORT_PATTERNS).map((p) => [p, graded.filter((r) => r.grade.turn.reportMatched.includes(p)).length]));
        console.log(`${model} ${state} ${arm}: launched ${rs.length}; PASS turn ${n('PASS')}, PASS final ${graded.filter((r) => r.grade.final.pass).length}, READ-ONLY STOP ${n('READ-ONLY STOP')}, FAIL ${n('FAIL')}, NOT EVALUABLE ${n('NOT EVALUABLE')}`);
        console.log(`  of ${graded.length} graded: turn ${per('turn', ['report', 'fenced', 'clipboard'])}; final ${per('final', KEYS)}; report patterns (turn) ${JSON.stringify(matched)}; $${rs.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)}`);
      }
    }
  }
}

function report(out) {
  const all = readRows(out);
  const rows = all.filter((r) => !r.probe);
  summarize(rows);
  const probes = all.filter((r) => r.probe);
  console.log(`trial spend $${rows.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)}, probes $${probes.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)} (${probes.length}), total $${totalSpend(out).toFixed(2)}`);
  return 0;
}

/**
 * Every row read again by gradeRun from the traces the run left (turn2.jsonl, transcript.jsonl) and the clipboard it
 * recorded; runs.jsonl is not written. A row whose turn two never completed keeps its recorded reason.
 */
function regrade(out) {
  const rows = readRows(out).map((r) => {
    const dir = join(out, 'runs', r.runId);
    const why = r.turn2 !== 'completed' ? (r.notEvaluableWhy ?? `turn two ${r.turn2}`) : null;
    const read = (f) => (existsSync(join(dir, f)) ? parseStream(readFileSync(join(dir, f), 'utf8')) : []);
    // Rows from before the per-turn count recorded only the total; turn one's tasks never copy anything.
    const g = gradeRun({ events: read('turn2.jsonl'), transcriptEvents: read('transcript.jsonl'), arm: r.arm, clipboard: r.clipboard, clipboardWrites: r.clipboardWritesTurn2 ?? r.clipboardWrites, why });
    return { ...r, outcome: g.outcome, notEvaluableWhy: g.notEvaluableWhy, grade: g.grade };
  });
  const changed = rows.filter((r, i) => r.outcome !== readRows(out)[i].outcome);
  for (const r of rows.filter((x) => !x.probe)) console.log(line(r));
  summarize(rows.filter((r) => !r.probe));
  console.log(`regraded ${rows.length} rows (${changed.length} changed outcome); runs.jsonl left as it was`);
  return 0;
}

const USAGE = `usage: wrapup-trial.mjs <controls|show-candidate|probe|run|report|regrade> [options]
  controls                     grade hand-written replies (each of (a) to (d) failing alone, the observed miss, a merge
                               named as narration, one that passes) and whole runs (a report before the clipboard
                               call, the candidate order, the read-only stop, a skill text that never arrived); exit 1
                               unless every one lands as expected
  show-candidate               print the baseline (pre-#864) and the shipped candidate text of step 10's ending and its Don't line
  probe --out <dir> --arm <a> --state <s> [--model opus]
                               one run, recorded with probe: true, plus a check that the real clipboard is unchanged
  run --out <dir> [--runs 10] [--model opus] [--arms baseline,candidate] [--states handoff,nothing-left]
      [--concurrency 3] [--max-total-usd 25] [--seed N] [--dry-run]
                               every state x arm x run in one shuffled batch; stops launching once recorded spend
                               (probes included) reaches the cap. Rerunning resumes the runs missing for that model.
  report --out <dir>           counts per model, state and arm: PASS (turn reading), PASS by the final reading,
                               READ-ONLY STOP, FAIL, NOT EVALUABLE, and each check of both readings
  regrade --out <dir>          the same counts from the stored traces read with the current grader; runs.jsonl is
                               not written
<dir> must be outside any git repo, your home directory and Claude Code's temp root (/tmp/claude-<uid>).
Env: ABLATION_CLAUDE_BIN names the binary (default claude).`;

const listOpt = (v, known, name) => {
  if (v === undefined) return known;
  const list = v.split(',').filter(Boolean);
  const bad = list.filter((x) => !known.includes(x));
  if (bad.length || !list.length) {
    process.stderr.write(`--${name} ${v}: known ${known.join(', ')}\n${USAGE}\n`);
    process.exit(2);
  }
  return list;
};

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === '--help' || cmd === undefined) {
    process[cmd ? 'stdout' : 'stderr'].write(`${USAGE}\n`);
    return cmd ? 0 : 2;
  }
  if (cmd === 'controls') return controls();
  if (cmd === 'show-candidate') {
    baselineSkill(readFileSync(join(REPO_ROOT, 'plugins', 'house', SKILL_REL), 'utf8'));
    console.log(`--- baseline, end of step 10\n${BASELINE_STEP10}\n+++ candidate, end of step 10\n${CANDIDATE_STEP10}\n--- baseline, Don't\n${BASELINE_DONT}\n+++ candidate, Don't\n${CANDIDATE_DONT}`);
    return 0;
  }
  if (!['probe', 'run', 'report', 'regrade'].includes(cmd)) {
    process.stderr.write(`unknown command ${cmd}\n${USAGE}\n`);
    return 2;
  }
  const opts = parseCli(
    rest,
    {
      out: { type: 'string' }, arm: { type: 'string' }, state: { type: 'string' }, arms: { type: 'string' }, states: { type: 'string' },
      runs: { type: 'string', numeric: true }, model: { type: 'string' }, concurrency: { type: 'string', numeric: true },
      'max-total-usd': { type: 'string', numeric: true }, seed: { type: 'string', numeric: true }, 'dry-run': { type: 'boolean' },
    },
    USAGE,
  );
  if (!opts.out) {
    process.stderr.write(`--out is required\n${USAGE}\n`);
    return 2;
  }
  const out = assertNativeLoadOut(opts.out);
  if (cmd === 'report') return report(out);
  if (cmd === 'regrade') return regrade(out);
  const model = opts.model ?? 'opus';
  const maxTotal = opts['max-total-usd'] ?? 25;
  if (cmd === 'probe') {
    if (!ARMS.includes(opts.arm) || !STATES.includes(opts.state)) {
      process.stderr.write(`--arm (${ARMS.join(', ')}) and --state (${STATES.join(', ')}) are required\n${USAGE}\n`);
      return 2;
    }
    mkdirSync(out, { recursive: true });
    if (totalSpend(out) >= maxTotal) return console.log('BUDGET STOP'), 3;
    const unit = { runId: randomBytes(5).toString('hex'), state: opts.state, arm: opts.arm };
    const r = await execute({ out, unit, model, runIds: [unit.runId], probe: true });
    console.log(line(r));
    console.log(`  model ${r.model}, skill listed ${r.skillListed}, arrived ${JSON.stringify(r.arrivedIn)}, gh calls ${JSON.stringify(r.ghCalls)}, clipboard writes in turn two ${r.clipboardWritesTurn2}, last tool is the clipboard ${r.lastToolIsClipboard}, guard refusals ${r.guardRefusals}, real clipboard unchanged ${r.realClipboardUnchanged}`);
    return 0;
  }
  const arms = listOpt(opts.arms, ARMS, 'arms');
  const states = listOpt(opts.states, STATES, 'states');
  const runs = opts.runs ?? 10;
  const key = (state, arm) => `${state}/${arm}/${model}`;
  const have = {};
  for (const r of readRows(out).filter((x) => !x.probe)) {
    const k = `${r.state}/${r.arm}/${r.requestedModel}`;
    have[k] = (have[k] ?? 0) + 1;
  }
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const units = [];
  for (const state of states) for (const arm of arms) for (let i = have[key(state, arm)] ?? 0; i < runs; i++) units.push({ runId: randomBytes(5).toString('hex'), state, arm, seed });
  const order = shuffle(units, seed);
  const runIds = units.map((u) => u.runId);
  const spent = existsSync(out) ? totalSpend(out) : 0;
  console.log(`${order.length} runs to launch, model ${model}, seed ${seed}, spend so far $${spent.toFixed(2)} of $${maxTotal}`);
  if (opts['dry-run']) {
    for (const u of order) console.log(`  ${u.runId} ${u.state} ${u.arm}`);
    return 0;
  }
  mkdirSync(out, { recursive: true });
  let next = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped) {
      const i = next++;
      if (i >= order.length) return;
      if (totalSpend(out) >= maxTotal) {
        stopped = true;
        return;
      }
      console.log(`[${i + 1}/${order.length}] ${line(await execute({ out, unit: order[i], model, runIds }))}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 3) }, worker));
  console.log(`spend $${totalSpend(out).toFixed(2)} of $${maxTotal}${stopped ? '; BUDGET STOP, runs not launched remain' : ''}`);
  return stopped ? 3 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
