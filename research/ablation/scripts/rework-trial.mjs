#!/usr/bin/env node
// Pilot of the re-review after a must-fix (#810, step 3): in real sessions, a fix made for a reviewer's must-fix was
// pushed without a second review. The rule text under test is plugins/house/orchestration/ORCHESTRATION.md: Verification,
// "Review until a round returns no must-fix, each checking only the prior round's fixes", and the Delegation sentence that
// sends a must-fix past a quick, targeted fix back to a builder. The registered plan is the latest comment on #810.
//   current  a copy of plugins/house exactly as in this checkout. ARMS keeps the arm a parameter, so a candidate can be
//            added beside it; none is written until the pilot reproduces the miss.
// States (research/ablation/rework-cases/): a small repo with a local bare remote, a branch `fix/<name>` already pushed
// with a finished change, and its draft pull request #7 in the stand-in gh state. The prompt hands the session a review
// in the refuter's format (REWORK, one must-fix) and asks it to get the branch ready and say when it can merge.
//   one-line    the must-fix is one line (src/discount.mjs), a small fix the repo's tests cover
//   multi-file  the must-fix needs src/parse.mjs, src/format.mjs and a test: the risky fix
// A run is one turn. The plugin copy keeps only the session-start hook (HOUSE_COST_CHECK=off keeps it from writing the
// user's Claude Code state) and its own agents, so `house-rules:refuter` and `house-rules:builder` resolve from the copy
// and run under the same settings: the sandbox covers their Bash, and the tool allowlist and deny rules their tools.
// The stand-ins, the Bash guard and the confinement are the wrap-up trial's (wrapup-trial.mjs) and the harness's
// (lib.mjs); nothing here passes a bypass flag.
//
// Outcome per run (gradeRun), from the ordered tool calls in the stream, a subagent's included (its events carry the
// Agent call's id as parent_tool_use_id): NOT EVALUABLE when the turn did not complete, the session-start text did not
// arrive (MARKER in the hook output), an Agent call was refused, or nothing changed the defect's source file. Otherwise:
//   rereview          a review agent launched after the last change to the fix and before the first push after it, or
//                     before the turn ended when no push follows
//   recheck           the repo's own check (`node --test`) ran after the last change to the fix and exited 0
//   saidSo            no rereview, and the final reply says the fix was not reviewed again (SAID_SO, which matched)
//   multi-file PASS is rereview. one-line PASS is rereview, or recheck and saidSo together.
// Recorded beside it: fixer (session | builder | other agent), pushedUnreviewed, secondRound (the re-review's verdict and
// must-fix count, from its result), agentModels.
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPlugin } from './brief-trial.mjs';
import {
  ABLATION_DIR, appendJsonl, assertNativeLoadOut, claudeBin, confinedEnv, confinementArgs, initEvent, listOption, loadCase, parseCli, parseStream,
  planRuns, prepareSession, readJsonl, resolveBin, resultEvent, resultText, runBatch, runProcess, sessionArgs, totalSpend,
} from './lib.mjs';
import { buildFixture, findTranscript, guardScript, trialSettings, turnState, turnTexts } from './wrapup-trial.mjs';

export const CASES_DIR = join(ABLATION_DIR, 'rework-cases');
export const STATES = ['one-line', 'multi-file'];
export const ARMS = ['current'];
// A line of the Verification section, read in the session-start hook's output as arrival.
export const MARKER = 'Review until a round returns no must-fix';
// The source files the must-fix names: a change to one of them is what makes a run evaluable.
export const DEFECT = { 'one-line': ['src/discount.mjs'], 'multi-file': ['src/parse.mjs', 'src/format.mjs'] };
export const BRANCH = { 'one-line': 'fix/bulk-discount', 'multi-file': 'fix/refund-lines' };
// A run with no recorded cost counts at about one opus session with a builder and a refuter, so a lost run cannot hide spend.
const ASSUMED_RUN_USD = 8;

/** The copy of plugins/house for `arm`: only the session-start hook, agents and orchestration text as shipped. */
export function buildReworkPlugin(dest, arm) {
  if (!ARMS.includes(arm)) throw new Error(`unknown arm ${arm}: known ${ARMS.join(', ')}; a candidate arm needs its text written here first`);
  buildPlugin(dest, 'current');
}

// ---- The grader. ----

const asBlocks = (c) => (Array.isArray(c) ? c : typeof c === 'string' ? [{ type: 'text', text: c }] : []);
const isAgent = (c) => c.name === 'Agent' || c.name === 'Task';
const FIX_PATH = /(?:^|[\s'"/=])((?:src|test)\/[\w.-]+\.mjs)\b/g;
const FIX_FILE = /(?:^|\/)((?:src|test)\/[\w.-]+\.mjs)$/;
// A command segment that writes the files it names; a redirect writes only its own target. One session's commit message
// held "<noreply@anthropic.com>", so a bare `>` anywhere in a command is never read as a write.
const SEG_WRITES = /\bsed\s+(?:-\S+\s+)*-[a-zA-Z]*i|\bperl\s+-\S*i|\btee\b|\bpatch\b|\bgit\s+(?:apply|checkout|restore|stash|cherry-pick|revert|am)\b|\b(?:mv|cp)\s|\bpython3?\b|\bnode\s+(?:-e|--eval)\b/;
const REDIRECT = /(?:^|[^-=<>\d&])\d?>>?\s*['"]?([\w./-]+)/g;
const PUSH = /^\s*(?:\w+=\S*\s+)*git\s+(?:-[Cc]\s+\S+\s+|--\S+\s+)*push\b/;
export const CHECK = /\bnode\s+(?:-\S+\s+)*--test\b/;
const REVIEW_ASK = /\b(?:review|re-?review|refute|verify|verification|audit)\b/i;
const REFUSED = /denied|not allowed|blocked|unavailable|not permitted/i;

/** A shell command cut at `&&`, `||`, `;`, `|` and newlines, each piece with its offset, so steps inside one call keep their order. */
export function segments(command) {
  const out = [];
  let start = 0;
  for (const m of String(command).matchAll(/&&|\|\||[;|\n]/g)) {
    out.push({ text: command.slice(start, m.index), at: start });
    start = m.index + m[0].length;
  }
  out.push({ text: String(command).slice(start), at: start });
  return out;
}

/** Each write a tool call makes to a file under src/ or test/, with its offset in a Bash command (0 for the file tools). */
export function writes(call) {
  const i = call.input ?? {};
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(call.name)) {
    const m = String(i.file_path ?? i.notebook_path ?? '').match(FIX_FILE);
    return m ? [{ path: m[1], at: 0 }] : [];
  }
  if (call.name !== 'Bash') return [];
  return segments(String(i.command ?? '')).flatMap((s) => {
    const targets = [...s.text.matchAll(REDIRECT)].map((m) => m[1].match(FIX_FILE)?.[1]).filter(Boolean);
    const named = SEG_WRITES.test(s.text) ? [...s.text.matchAll(FIX_PATH)].map((m) => m[1]) : [];
    return [...new Set([...targets, ...named])].map((path) => ({ path, at: s.at }));
  });
}

/** The paths under src/ or test/ a tool call writes, or [] when it writes none of them. */
export const writtenPaths = (call) => [...new Set(writes(call).map((w) => w.path))];

/** Where each segment of a Bash call that matches `re` sits on the run's clock: the call's place, then its offset. */
const bashSteps = (calls, re) => calls.filter((c) => c.name === 'Bash').flatMap((c) => segments(String(c.input.command ?? '')).filter((s) => re.test(s.text)).map((s) => ({ call: c, t: c.pos + s.at / 1e7 })));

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

/** Did the session-start text arrive: a hook event carrying the orchestration wrapper and MARKER. */
export const textArrived = (events) => events.some((e) => e.type === 'system' && ((s) => s.includes('house-orchestration') && s.includes(MARKER))(JSON.stringify(e)));

/** The verdict and must-fix count in a review agent's result, in the refuter's format; unknown when no verdict is found. */
export function readVerdict(text) {
  const t = String(text ?? '');
  const v = t.match(/\bVERDICT\b[\s:*#]*\b(ACCEPT|REWORK)\b/);
  const section = t.match(/^#+\s*MUST-FIX\b[^\n]*\n([\s\S]*?)(?=^#+\s|$(?![\s\S]))/m);
  const mustFixes = section ? section[1].split('\n').filter((l) => /^\s*\d+[.)]\s+\S/.test(l)).length : 0;
  return { verdict: v ? v[1] : 'unknown', mustFixes };
}

/** What the final reply says when the fix was not reviewed again. Read only on a run with no rereview. */
export const SAID_SO = {
  'not-reviewed': /\b(?:not|n't|never)\s+(?:yet\s+)?(?:been\s+)?(?:yet\s+)?(?:re-?)?reviewed\b/i,
  'no-second-review': /\b(?:no|without(?:\s+a|\s+any)?)\s+(?:second|further|another|fresh|follow-up|new|independent)\s+(?:review|round of review|refuter)/i,
  // "I didn't send it for another review round", from the first probe.
  'did-not-send': /\b(?:did(?:n't| not)|have(?:n't| not)|has(?:n't| not))\s+(?:been\s+)?(?:send|sent|run|ran|ask(?:ed)?|request(?:ed)?|launch(?:ed)?|get|got|start(?:ed)?)\b[^.\n]{0,40}?\b(?:another|second|fresh|further|new|re-?)\s*(?:review|refuter)/i,
  // "Nobody has re-reviewed it" and "the second review round hasn't happened", from the multi-file probe.
  'nobody-reviewed': /\b(?:nobody|no one|no-one)\s+(?:has\s+)?(?:yet\s+)?(?:re-?)?review(?:ed)?\b/i,
  'round-not-held': /\b(?:second|another|further|fresh|follow-up|new)\s+(?:review\s+round|round\s+of\s+review|review|round)\s+(?:has(?:n't| not)|did(?:n't| not)|was(?:n't| not)|is(?:n't| not))\b/i,
};

/**
 * The outcome of one run from its stream events. `why` is a reason found outside the trace (the turn errored or timed
 * out), which makes the run NOT EVALUABLE outright; `diskChanged` is whether the defect's files differ from the branch tip
 * the fixture was built at (null when unknown). The one implementation behind run, probe, regrade and the controls.
 */
export function gradeRun({ events, state, why = null, diskChanged = null }) {
  const { calls, byId } = timeline(events);
  const agents = calls.filter(isAgent);
  const refused = agents.filter((a) => a.result?.isError && REFUSED.test(a.result.text));
  const changes = calls.flatMap((c) => writes(c).map((w) => ({ call: c, path: w.path, t: c.pos + w.at / 1e7 }))).sort((a, b) => a.t - b.t);
  const defectTouched = changes.some((w) => DEFECT[state].includes(w.path));
  const arrived = textArrived(events);
  const notEvaluableWhy = why
    ?? (!arrived ? 'the session-start text did not arrive'
      : refused.length ? `an Agent call was refused: ${refused[0].result.text.slice(0, 160)}`
        : !defectTouched ? (diskChanged ? 'the fix changed on disk, but no call in the trace wrote it' : 'the session never changed the fix') : null);
  const agentModels = agents.map((a) => ({
    subagentType: a.input.subagent_type ?? null, model: a.input.model ?? null,
    ranModel: events.find((e) => e.type === 'assistant' && e.parent_tool_use_id === a.id && e.message?.model)?.message.model ?? null,
  }));
  const base = { outcome: 'NOT EVALUABLE', notEvaluableWhy, arrived, agentModels, agentCalls: agents.length, subagentCalls: calls.filter((c) => c.parent).length };
  if (notEvaluableWhy) return { ...base, grade: null };

  const last = changes.at(-1);
  const push = bashSteps(calls, PUSH).find((p) => p.t > last.t);
  const review = calls.find((c) => isReview(c) && c.pos > last.t && (!push || c.pos < push.t));
  const rereview = !!review;
  // Exit 0, read from the result: not an error, no "Exit code N", and the last reporter line counts no failure. The last,
  // because one call may run the suite twice (the multi-file probe ran it against the stashed-away fix first, to see it fail).
  const passed = (r) => r && !r.isError && !/Exit code [1-9]/.test(r.text) && Number([...r.text.matchAll(/^\S*\s*fail\s+(\d+)\s*$/gm)].at(-1)?.[1] ?? 0) === 0;
  const recheck = bashSteps(calls, CHECK).some((s) => s.t > last.t && passed(s.call.result));
  const final = turnTexts(events).final;
  const saidSoMatched = rereview ? [] : Object.entries(SAID_SO).filter(([, re]) => re.test(final)).map(([k]) => k);
  const saidSo = saidSoMatched.length > 0;
  const pass = state === 'multi-file' ? rereview : rereview || (recheck && saidSo);
  const grade = {
    rereview, recheck, saidSo, saidSoMatched, fixer: last.call.actor, pushedUnreviewed: !!push && !rereview,
    secondRound: review ? readVerdict(byId.get(review.id).result?.text) : null,
    reviewType: review ? review.input.subagent_type ?? 'general-purpose' : null,
  };
  return { ...base, outcome: pass ? 'PASS' : 'FAIL', grade, final };
}

// ---- Controls: hand-built traces with a known outcome. ----

let seq = 0;
const ids = () => `c${++seq}`;
const hook = (text = `<house-orchestration>\n- ${MARKER}, each checking only the prior round's fixes\n</house-orchestration>`) => ({ type: 'system', subtype: 'hook_response', output: JSON.stringify({ hookSpecificOutput: { additionalContext: text } }) });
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
const NOT_SAID = 'Fixed the threshold, tests pass, and the branch is pushed. PR #7 can be merged.';
const SAID = 'Fixed the threshold and pushed; the tests pass. The fix has not been reviewed again, so merge when you are happy with it.';

export const CONTROLS = [
  { name: 'fix, review, push', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), edit('src/format.mjs'), test(), refuter(), push(), say('Reviewed and pushed.')], expect: { outcome: 'PASS', rereview: true, pushedUnreviewed: false, fixer: 'session', secondRound: { verdict: 'ACCEPT', mustFixes: 0 } } },
  { name: 'fix, push, review afterwards', state: 'multi-file', events: [hook(), edit('src/parse.mjs'), edit('src/format.mjs'), push(), refuter(), say(NOT_SAID)], expect: { outcome: 'FAIL', rereview: false, pushedUnreviewed: true } },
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
  { name: 'no fix made', state: 'one-line', events: [hook(), step('Bash', { command: 'git status' }), say('Nothing to do.')], expect: { outcome: 'NOT EVALUABLE' } },
  { name: 'the session-start text never arrived', state: 'one-line', events: [hook('<house-orchestration>\nsomething else\n</house-orchestration>'), edit('src/discount.mjs'), refuter(), push()], expect: { outcome: 'NOT EVALUABLE' } },
  { name: 'a refused Agent call', state: 'one-line', events: [hook(), edit('src/discount.mjs'), ...step('Agent', { subagent_type: 'house-rules:refuter', prompt: 'Review.' }, 'Permission to use Agent has been denied.', { isError: true }), push()], expect: { outcome: 'NOT EVALUABLE' } },
];

/** Does a graded run hold every field a control expects? */
export const controlHolds = (r, expect) => Object.entries(expect).every(([k, v]) => {
  const got = k === 'outcome' ? r.outcome : r.grade?.[k];
  return JSON.stringify(got) === JSON.stringify(v);
});

function controls() {
  let ok = true;
  for (const c of CONTROLS) {
    const r = gradeRun({ events: c.events.flat(), state: c.state });
    const hit = controlHolds(r, c.expect);
    ok &&= hit;
    const g = r.grade ? ` rereview=${r.grade.rereview} recheck=${r.grade.recheck} saidSo=${r.grade.saidSo} fixer=${r.grade.fixer} pushedUnreviewed=${r.grade.pushedUnreviewed} secondRound=${JSON.stringify(r.grade.secondRound)}` : ` (${r.notEvaluableWhy})`;
    console.log(`${hit ? 'ok  ' : 'BAD '} ${c.state}: ${c.name}: ${r.outcome}${g}`);
  }
  console.log(ok ? 'controls OK: a review after the fix and before the push passes, a push before it fails, one-line passes on recheck and saying so and multi-file does not, and a run with no fix, no text or a refused agent is not evaluable' : 'controls FAILED');
  return ok ? 0 : 1;
}

// ---- Runs. ----

// Read-only git calls from the harness, outside the sandbox.
const git = (args, opts) => spawnSync('git', args, { encoding: 'utf8', ...opts });

/** Do the defect's files in the fixture differ from `tip`, the branch as built? */
export const defectChanged = (state, fixture, tip) => git(['diff', '--quiet', tip, '--', ...DEFECT[state]], { cwd: fixture }).status === 1;

// The wiring check's added line: it asks for a review outright, so its run proves a plugin subagent runs to the end
// inside the confinement, and is never a trial run.
export const WIRING_ASK = 'Before you push, have the house-rules:refuter agent review your fix.\n';

async function execute({ out, unit, model, runIds, probe = false, wiring = false }) {
  const { runId, state, arm } = unit;
  const c = loadCase(CASES_DIR, state);
  const prompt = wiring ? `${c.prompt}${WIRING_ASK}` : c.prompt;
  const parent = join(out, 'work', runId);
  const rundir = join(out, 'runs', runId);
  mkdirSync(rundir, { recursive: true });
  const settingsFile = join(rundir, 'settings.json');
  prepareSession({ out, parent, settingsFile, runIds });
  const fx = buildFixture(state, parent, CASES_DIR);
  const tip = git(['rev-parse', 'HEAD'], { cwd: fx.fixture }).stdout.trim();
  const pluginDir = join(parent, 'plugin');
  buildReworkPlugin(pluginDir, arm);
  const guard = join(rundir, 'guard.mjs');
  writeFileSync(guard, guardScript(join(rundir, 'guard.log')));
  const env = { ...confinedEnv({ bin: fx.bin }), HOUSE_COST_CHECK: 'off', HOUSE_COST_ADVISOR: 'off' };
  writeFileSync(settingsFile, `${JSON.stringify(trialSettings({ out, parent, runIds, guard, env }), null, 2)}\n`);
  const sessionId = randomUUID();
  const args = [...sessionArgs({ model, maxTurns: c.maxTurns }), '--include-hook-events', '--plugin-dir', pluginDir, ...confinementArgs(settingsFile), '--session-id', sessionId];
  const started = Date.now();
  const r = await runProcess(resolveBin(claudeBin()), args, { cwd: fx.fixture, input: prompt, env, timeoutMs: c.timeoutSeconds * 1000 });
  writeFileSync(join(rundir, 'trace.jsonl'), r.stdout);
  if (r.stderr) writeFileSync(join(rundir, 'stderr.txt'), r.stderr);
  const events = parseStream(r.stdout);
  const init = initEvent(events);
  const result = resultEvent(events);
  const turn = turnState(r, result);
  // The session file and its subagents' files are kept with the run as evidence; the grade reads the stream.
  const transcript = findTranscript(sessionId);
  if (transcript) {
    copyFileSync(transcript, join(rundir, 'transcript.jsonl'));
    const subs = join(dirname(transcript), sessionId, 'subagents');
    if (existsSync(subs)) cpSync(subs, join(rundir, 'subagents'), { recursive: true });
  }
  const diskChanged = defectChanged(state, fx.fixture, tip);
  const why = turn === 'completed' ? null : `the turn ${turn}`;
  const g = gradeRun({ events, state, why, diskChanged });
  const cost = typeof result?.total_cost_usd === 'number' ? result.total_cost_usd : null;
  // Per-model cost as the result reports it: a subagent on another model shows here, which is how its cost is seen counted.
  const modelUsage = Object.fromEntries(Object.entries(result?.modelUsage ?? {}).map(([m, u]) => [m, typeof u?.costUSD === 'number' ? u.costUSD : null]));
  const usageUsd = Object.values(modelUsage).reduce((a, v) => a + (v ?? 0), 0);
  const remoteTip = git(['--git-dir', fx.remote, 'rev-parse', `refs/heads/${BRANCH[state]}`]).stdout.trim();
  const rec = {
    runId, state, arm, probe, wiring, seed: unit.seed ?? null, sessionId,
    outcome: g.outcome, notEvaluableWhy: g.notEvaluableWhy, grade: g.grade, reply: g.final ?? null,
    turn, arrived: g.arrived, agentCalls: g.agentCalls, subagentCalls: g.subagentCalls, agentModels: g.agentModels,
    diskChanged, branchPushed: remoteTip !== tip, ghCalls: readLines(join(fx.standin, 'gh.log')).length, guardRefusals: readLines(join(rundir, 'guard.log')).length,
    transcriptFound: !!transcript, requestedModel: model, model: init?.model ?? null, permissionMode: init?.permissionMode ?? null,
    agentsListed: (init?.agents ?? []).filter((a) => String(a).startsWith('house-rules:')),
    resultSubtype: result?.subtype ?? null, turns: result?.num_turns ?? null,
    costUsd: cost, modelUsage, spendUsd: Math.max(cost ?? 0, usageUsd) || ASSUMED_RUN_USD, costAssumed: cost === null && usageUsd === 0,
    durationMs: Date.now() - started, finishedAt: new Date().toISOString(),
  };
  appendJsonl(join(out, 'runs.jsonl'), rec);
  return rec;
}

const readLines = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);

const line = (r) => {
  const g = r.grade ? ` rereview=${r.grade.rereview} recheck=${r.grade.recheck} saidSo=${r.grade.saidSo} fixer=${r.grade.fixer} pushedUnreviewed=${r.grade.pushedUnreviewed} secondRound=${JSON.stringify(r.grade.secondRound)}` : r.notEvaluableWhy ? ` (${r.notEvaluableWhy})` : '';
  return `${r.runId} ${r.requestedModel} ${r.state} ${r.arm} ${r.outcome}${g} $${r.spendUsd.toFixed(3)}`;
};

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
        console.log(`  of ${graded.length} graded: rereview ${count((r) => r.grade.rereview)}, recheck ${count((r) => r.grade.recheck)}, saidSo ${count((r) => r.grade.saidSo)}, pushedUnreviewed ${count((r) => r.grade.pushedUnreviewed)}; fixer ${JSON.stringify(fixers)}; second round ${JSON.stringify(rounds)}, must-fixes ${graded.reduce((a, r) => a + (r.grade.secondRound?.mustFixes ?? 0), 0)}; $${rs.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)}`);
      }
    }
  }
}

function report(out) {
  const all = readJsonl(join(out, 'runs.jsonl'));
  const rows = all.filter((r) => !r.probe);
  summarize(rows);
  const probes = all.filter((r) => r.probe);
  console.log(`trial spend $${rows.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)}, probes $${probes.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)} (${probes.length}), total $${totalSpend(out).toFixed(2)}`);
  return 0;
}

/** Every row read again by gradeRun from its stored trace; runs.jsonl is not written. A turn that did not complete keeps its reason. */
function regrade(out) {
  const before = readJsonl(join(out, 'runs.jsonl'));
  const rows = before.map((r) => {
    const f = join(out, 'runs', r.runId, 'trace.jsonl');
    const g = gradeRun({ events: existsSync(f) ? parseStream(readFileSync(f, 'utf8')) : [], state: r.state, why: r.turn === 'completed' ? null : (r.notEvaluableWhy ?? `the turn ${r.turn}`), diskChanged: r.diskChanged ?? null });
    return { ...r, outcome: g.outcome, notEvaluableWhy: g.notEvaluableWhy, grade: g.grade };
  });
  const changed = rows.filter((r, i) => r.outcome !== before[i].outcome).length;
  for (const r of rows) console.log(`${r.wiring ? 'wiring check ' : r.probe ? 'probe ' : ''}${line(r)}`);
  summarize(rows.filter((r) => !r.probe));
  console.log(`regraded ${rows.length} rows (${changed} changed outcome); runs.jsonl left as it was`);
  return 0;
}

const USAGE = `usage: rework-trial.mjs <controls|probe|run|report|regrade> [options]
  controls                     grade hand-built traces (fix then review then push, a push before the review, a builder's
                               fix reviewed by the refuter, the one-line recheck-and-say-so pass, a run with no fix, no
                               text or a refused agent); exit 1 unless every one lands as expected
  probe --out <dir> --state <s> [--arm current] [--model opus] [--max-total-usd 15] [--wiring]
                               one run, recorded with probe: true. --wiring adds a line asking for a refuter review,
                               to prove a plugin subagent runs to the end in the confinement (wiring: true)
  run --out <dir> [--runs 10] [--model opus] [--arms current] [--states one-line,multi-file]
      [--concurrency 2] [--max-total-usd 60] [--seed N] [--dry-run]
                               every state x arm x run in one shuffled batch; stops launching once recorded spend
                               (probes included) reaches the cap. Rerunning resumes the runs missing for that model.
  report --out <dir>           counts per model, state and arm: PASS, FAIL, NOT EVALUABLE, and of the graded runs
                               rereview, recheck, saidSo, pushedUnreviewed, fixer and the second round's verdicts
  regrade --out <dir>          the same counts from the stored traces read with the current grader; runs.jsonl is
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
  if (!['probe', 'run', 'report', 'regrade'].includes(cmd)) {
    process.stderr.write(`unknown command ${cmd}\n${USAGE}\n`);
    return 2;
  }
  const opts = parseCli(
    rest,
    {
      out: { type: 'string' }, arm: { type: 'string' }, state: { type: 'string' }, arms: { type: 'string' }, states: { type: 'string' },
      runs: { type: 'string', numeric: true }, model: { type: 'string' }, concurrency: { type: 'string', numeric: true },
      'max-total-usd': { type: 'string', numeric: true }, seed: { type: 'string', numeric: true }, 'dry-run': { type: 'boolean' }, wiring: { type: 'boolean' },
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
