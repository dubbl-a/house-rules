// Black-box tests for the SessionStart resume-cost hook
// (plugins/house/hooks/resume-cost.mjs).
//
// The hook is advisory: every case asserts exit 0, and a warning is a JSON
// systemMessage on stdout. Silence is empty stdout. The payloads follow the
// SessionStart input documented at code.claude.com/docs/en/hooks.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOOK_PATH = join(HERE, '..', 'plugins', 'house', 'hooks', 'resume-cost.mjs');

// The docs' example payload for a resume after a cache expiry.
const DOCS_PAYLOAD = {
  session_id: 'abc123',
  transcript_path: '/Users/example/.claude/projects/p/abc123.jsonl',
  cwd: '/Users/example/p',
  hook_event_name: 'SessionStart',
  source: 'resume',
  model: 'claude-opus-5',
  seconds_since_last_response: 5400,
  context_tokens: 182340,
  prompt_cache_likely_expired: true,
  estimated_cache_write_usd: 1.1396,
};

// An ambient override from the session running this suite must not leak in.
function run(stdin, env = {}) {
  const childEnv = { ...process.env };
  delete childEnv.HOUSE_RESUME_COST_WARN;
  // The fixture is tuned for a $0.25 line; a test of the default passes WARN_USD: undefined.
  childEnv.HOUSE_RESUME_COST_WARN_USD = '0.25';
  Object.assign(childEnv, env);
  for (const k of Object.keys(childEnv)) if (childEnv[k] === undefined) delete childEnv[k];
  const res = spawnSync(process.execPath, [HOOK_PATH], { input: stdin, encoding: 'utf8', env: childEnv });
  return { status: res.status, stdout: res.stdout };
}

const runPayload = (over = {}, env = {}) => run(JSON.stringify({ ...DOCS_PAYLOAD, ...over }), env);

test('warns on the docs example payload, naming size, idle time and cost', () => {
  const r = runPayload();
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(typeof out.systemMessage, 'string');
  assert.match(out.systemMessage, /182,340/);
  assert.match(out.systemMessage, /1\.5 h/);
  assert.match(out.systemMessage, /\$1\.14/);
  assert.match(out.systemMessage, /\/clear/);
  assert.match(out.systemMessage, /HOUSE_RESUME_COST_WARN/);
});

test('stays silent when the cache is warm', () => {
  const r = runPayload({ prompt_cache_likely_expired: false });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('stays silent when the fields are absent', () => {
  const bare = { ...DOCS_PAYLOAD };
  for (const k of ['seconds_since_last_response', 'context_tokens', 'prompt_cache_likely_expired', 'estimated_cache_write_usd']) delete bare[k];
  const r = run(JSON.stringify(bare));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('stays silent below the default threshold', () => {
  const r = runPayload({ estimated_cache_write_usd: 4.99 }, { HOUSE_RESUME_COST_WARN_USD: undefined });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('warns at exactly the default threshold', () => {
  const r = runPayload({ estimated_cache_write_usd: 5 }, { HOUSE_RESUME_COST_WARN_USD: undefined });
  assert.equal(r.status, 0);
  assert.ok(JSON.parse(r.stdout).systemMessage);
});

test('HOUSE_RESUME_COST_WARN=off silences the hook', () => {
  const r = runPayload({}, { HOUSE_RESUME_COST_WARN: 'off' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('HOUSE_RESUME_COST_WARN_USD raises the threshold', () => {
  const r = runPayload({}, { HOUSE_RESUME_COST_WARN_USD: '5' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('HOUSE_RESUME_COST_WARN_USD lowers the threshold', () => {
  const r = runPayload({ estimated_cache_write_usd: 0.1 }, { HOUSE_RESUME_COST_WARN_USD: '0.05' });
  assert.equal(r.status, 0);
  assert.ok(JSON.parse(r.stdout).systemMessage);
});

test('an unparseable threshold falls back to the default', () => {
  const r = runPayload({ estimated_cache_write_usd: 5 }, { HOUSE_RESUME_COST_WARN_USD: 'lots' });
  assert.equal(r.status, 0);
  assert.ok(JSON.parse(r.stdout).systemMessage);
  assert.equal(runPayload({ estimated_cache_write_usd: 4.99 }, { HOUSE_RESUME_COST_WARN_USD: 'lots' }).stdout, '');
});

test('wrongly typed fields stay silent', () => {
  const r = runPayload({ estimated_cache_write_usd: '1.14', prompt_cache_likely_expired: 'true' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('malformed stdin stays silent and exits 0', () => {
  for (const input of ['not json', '', '{"prompt_cache_likely_expired":', 'null', '[]']) {
    const r = run(input);
    assert.equal(r.status, 0, input);
    assert.equal(r.stdout, '', input);
  }
});

// The /clear advice names where a handoff is: a live CURRENT.md in the repo the
// session resumed in (found locally), else where the SessionStart pointer looks.
function repoAt(files) {
  const dir = mkdtempSync(join(tmpdir(), 'resume-cost-repo-'));
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: dir }).status, 0);
  writeFileSync(join(dir, '.gitignore'), 'handoffs/\n');
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

test('names a live CURRENT.md and the line to give a fresh session, keeping the compaction advice', () => {
  const dir = repoAt({ 'handoffs/export/CURRENT.md': 'Goal: ship it\n' });
  const file = join(realpathSync(dir), 'handoffs', 'export', 'CURRENT.md');
  const msg = JSON.parse(runPayload({ cwd: dir }).stdout).systemMessage;
  assert.ok(msg.includes(`A handoff is in ${file}; after /clear, tell the new session "Continue from the handoff in ${file}; read it and run its resume checks first."`), msg);
  assert.ok(msg.includes('if you need only the gist of it, run /compact first: that costs less than this rewrite and makes each later message cheaper, but loses some exact details.'), msg);
});

test('points at the pull request lookup when the repo has no live CURRENT.md', () => {
  const cases = {
    'no CURRENT.md': repoAt({ 'handoffs/export/notes.md': 'x\n' }),
    'empty CURRENT.md': repoAt({ 'handoffs/export/CURRENT.md': ' \n' }),
    'archived CURRENT.md': repoAt({ 'handoffs/export/archive/CURRENT.md': 'Goal\n' }),
    'not a repo': mkdtempSync(join(tmpdir(), 'resume-cost-plain-')),
  };
  for (const [name, dir] of Object.entries(cases)) {
    const msg = JSON.parse(runPayload({ cwd: dir }).stdout).systemMessage;
    assert.match(msg, /After \/clear, a new session is pointed at handoffs on your open pull requests, in your newest comment on an open issue, and in live CURRENT\.md files; to name one yourself, tell it "Continue from the handoff in <the pull request, issue or CURRENT\.md that holds it>; read it and run its resume checks first\."/, name);
    assert.doesNotMatch(msg, /A handoff is in/, name);
  }
});

// A session that left no handoff still has its transcript: the message gives the
// fresh session a command that digests it. The made-up transcript sits under a
// path with a space and a single quote, and the command is run as printed.
const NAMED = 'to name one yourself, tell it "Continue from the handoff in <the pull request, issue or CURRENT.md that holds it>; read it and run its resume checks first."';
const RETURN_PATH = 'If this session left no handoff, give the new session this line instead:';

function transcriptAt() {
  const dir = join(mkdtempSync(join(tmpdir(), 'resume-cost-transcript-')), "a user's project");
  mkdirSync(dir);
  const path = join(dir, 'session.jsonl');
  writeFileSync(path, [
    { type: 'user', message: { role: 'user', content: 'PLANTED-USER-TEXT' } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'PLANTED-ASSISTANT-TEXT' }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'PLANTED-TOOL-OUTPUT' }] } },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n');
  return path;
}

test('with no handoff, the command in the message digests the transcript', () => {
  const transcript = transcriptAt();
  const msg = JSON.parse(runPayload({ transcript_path: transcript, cwd: repoAt({}) }).stdout).systemMessage;
  assert.ok(msg.includes(`${NAMED} ${RETURN_PATH} "Have a Sonnet subagent run \``), msg);
  assert.ok(msg.includes('`, read the file it names, and report back a handoff under 1,000 words: goal, state, decisions and why, what failed, exact values, next step. Check it against the repo before you continue from it." That costs far less than resuming, but loses some exact details. To silence this'), msg);
  const command = /run `(node [^`]+)`/.exec(msg)?.[1];
  assert.ok(command, msg);
  const env = { ...process.env, TMPDIR: mkdtempSync(join(tmpdir(), 'resume-cost-digest-')) };
  const res = spawnSync('sh', ['-c', command], { encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const digest = readFileSync(/^(.+) \(\d+ KB\)$/m.exec(res.stdout)[1], 'utf8');
  assert.match(digest, /PLANTED-USER-TEXT/);
  assert.match(digest, /PLANTED-ASSISTANT-TEXT/);
  assert.doesNotMatch(digest, /PLANTED-TOOL-OUTPUT/);
});

test('without a usable transcript, or with a live handoff, the message is as before', () => {
  const dir = mkdtempSync(join(tmpdir(), 'resume-cost-unusable-'));
  writeFileSync(join(dir, 'empty.jsonl'), '');
  const bare = repoAt({});
  for (const transcript_path of [join(dir, 'missing.jsonl'), join(dir, 'empty.jsonl'), dir, undefined, 7]) {
    const msg = JSON.parse(runPayload({ transcript_path, cwd: bare }).stdout).systemMessage;
    assert.ok(msg.includes(`${NAMED} To silence this`), `${transcript_path}: ${msg}`);
  }
  const live = repoAt({ 'handoffs/export/CURRENT.md': 'Goal\n' });
  const file = join(realpathSync(live), 'handoffs', 'export', 'CURRENT.md');
  const msg = JSON.parse(runPayload({ transcript_path: transcriptAt(), cwd: live }).stdout).systemMessage;
  assert.ok(msg.includes(`"Continue from the handoff in ${file}; read it and run its resume checks first." To silence this`), msg);
});

// The script path comes from where the plugin is installed, so it needs the same
// quoting: run a copy of the hook from a folder with a space and a single quote.
test('the command works when the plugin is installed under a path that needs quoting', () => {
  const plugin = join(mkdtempSync(join(tmpdir(), 'resume-cost-plugin-')), "a user's plugins");
  for (const rel of ['hooks/resume-cost.mjs', 'hooks/handoff-files.mjs', 'scripts/transcript-digest.mjs']) {
    mkdirSync(dirname(join(plugin, rel)), { recursive: true });
    copyFileSync(join(HERE, '..', 'plugins', 'house', rel), join(plugin, rel));
  }
  const input = JSON.stringify({ ...DOCS_PAYLOAD, transcript_path: transcriptAt(), cwd: repoAt({}) });
  const hook = spawnSync(process.execPath, [join(plugin, 'hooks', 'resume-cost.mjs')], { input, encoding: 'utf8', env: { ...process.env, HOUSE_RESUME_COST_WARN: '', HOUSE_RESUME_COST_WARN_USD: '0.25' } });
  const command = /run `(node [^`]+)`/.exec(JSON.parse(hook.stdout).systemMessage)?.[1];
  assert.ok(command, hook.stdout);
  const env = { ...process.env, TMPDIR: mkdtempSync(join(tmpdir(), 'resume-cost-digest-')) };
  const res = spawnSync('sh', ['-c', command], { encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
});
