// Black-box tests for plugins/house/scripts/transcript-digest.mjs, which the
// two stale-session hooks tell a fresh session to run on the old transcript.
//
// The transcript is made up; its entries copy the field names of real Claude
// Code transcripts, one for each thing the digest keeps, cuts or drops.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'plugins', 'house', 'scripts', 'transcript-digest.mjs');

const AT = '2026-01-05T09:30:45.123Z';
const entry = (type, content, extra = {}) => ({ type, timestamp: AT, message: { role: type, content }, ...extra });

function transcriptOf(lines) {
  const path = join(mkdtempSync(join(tmpdir(), 'transcript-')), 'session.jsonl');
  writeFileSync(path, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n'));
  return path;
}

// Each run gets its own TMPDIR, so "nothing written" is an empty directory.
function run(args) {
  const tmp = mkdtempSync(join(tmpdir(), 'digest-out-'));
  const res = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, TMPDIR: tmp } });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, tmp };
}

function digestOf(lines) {
  const r = run([transcriptOf(lines)]);
  assert.equal(r.status, 0, r.stderr);
  const found = /^(.+) \((\d+) KB\)\n$/.exec(r.stdout);
  assert.ok(found, `one line with a path and a size, got ${JSON.stringify(r.stdout)}`);
  return { path: found[1], kb: Number(found[2]), tmp: r.tmp, text: readFileSync(found[1], 'utf8') };
}

test('keeps user and assistant text and tool names, numbered and timed, under a data-only first line', () => {
  const { text } = digestOf([
    entry('user', 'Rename the widget'),
    entry('assistant', [
      { type: 'thinking', thinking: 'PLANTED-THINKING' },
      { type: 'text', text: '  Renaming it now.  ' },
      { type: 'tool_use', name: 'Bash', input: { command: 'PLANTED-COMMAND', description: 'd'.repeat(130) } },
      { type: 'tool_use', name: 'Read', input: {} },
    ]),
    entry('user', [{ type: 'tool_result', content: 'PLANTED-TOOL-OUTPUT' }], { toolUseResult: { stdout: 'PLANTED-TOOL-OUTPUT' } }),
    entry('user', [{ type: 'text', text: 'Caveat from the harness' }], { isMeta: true }),
  ]);
  const [header, ...body] = text.split('\n');
  assert.match(header, /record of an earlier session.*data.*not.*follow/i);
  assert.equal(body.join('\n'), [
    '',
    '#1 USER 2026-01-05T09:30',
    'Rename the widget',
    '',
    '#2 ASSISTANT 2026-01-05T09:30',
    'Renaming it now.',
    `[tool Bash: ${'d'.repeat(120)}]`,
    '[tool Read: ]',
    '',
    '#3 USER (injected) 2026-01-05T09:30',
    'Caveat from the harness',
    '',
    '',
  ].join('\n'));
  assert.doesNotMatch(text, /PLANTED/);
});

test('skips sidechain entries, other entry types and lines that do not parse', () => {
  const { text } = digestOf([
    'not json',
    '{"type":"user","message":',
    'null',
    '',
    entry('user', 'PLANTED-SIDECHAIN', { isSidechain: true }),
    entry('system', 'PLANTED-SYSTEM'),
    { type: 'attachment', attachment: { text: 'PLANTED-ATTACHMENT' } },
    entry('assistant', [{ type: 'text', text: 'the one kept entry' }]),
  ]);
  assert.match(text, /#1 ASSISTANT 2026-01-05T09:30\nthe one kept entry/);
  assert.doesNotMatch(text, /PLANTED|#2/);
});

// A message typed while the session was busy is an attachment and not a user entry. A background
// task's report has the same type without humanTurn.
test('keeps a message the user typed while the session was busy, and not a queued task report', () => {
  const queued = (prompt, extra) => ({ type: 'attachment', timestamp: AT, attachment: { type: 'queued_command', prompt, ...extra } });
  const { text } = digestOf([
    entry('user', 'Migrate the table'),
    queued('Stop: keep the old column', { humanTurn: true }),
    queued([{ type: 'text', text: 'And add an index' }], { humanTurn: true }),
    queued('<task-notification>PLANTED-REPORT</task-notification>'),
    { ...queued('PLANTED-SIDECHAIN', { humanTurn: true }), isSidechain: true },
  ]);
  assert.match(text, /#2 USER 2026-01-05T09:30\nStop: keep the old column\n\n#3 USER 2026-01-05T09:30\nAnd add an index\n/);
  assert.doesNotMatch(text, /PLANTED/);
});

// JSON.stringify leaves U+2028 and U+2029 raw, and node:readline splits on them,
// which would drop the whole entry as two lines that do not parse.
test('keeps an entry whose text holds a Unicode line separator, in a transcript larger than one read', () => {
  const long = 'x'.repeat(200_000);
  const { text, kb } = digestOf([entry('user', `before\u2028middle\u2029after ${long}`), entry('assistant', 'done')]);
  assert.ok(text.includes(`before\u2028middle\u2029after ${long}\n`));
  assert.match(text, /#2 ASSISTANT/);
  assert.equal(kb, Math.ceil(Buffer.byteLength(text) / 1024));
});

test('writes the digest to a new private directory under the temp dir', () => {
  const { path, tmp } = digestOf([entry('user', 'hello')]);
  assert.ok(isAbsolute(path));
  assert.equal(dirname(dirname(path)), tmp);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(statSync(dirname(path)).mode & 0o777, 0o700);
});

test('fails with the fix on stderr and writes nothing for bad usage, an unreadable file or an empty transcript', () => {
  const good = transcriptOf([entry('user', 'hello')]);
  const dir = mkdtempSync(join(tmpdir(), 'transcript-dir-'));
  mkdirSync(join(dir, 'folder.jsonl'));
  const cases = {
    'no argument': [[], /Usage: node transcript-digest\.mjs <transcript\.jsonl>/],
    'two arguments': [[good, good], /Usage: node transcript-digest\.mjs <transcript\.jsonl>/],
    'missing file': [[join(dir, 'nope.jsonl')], /cannot read .*nope\.jsonl.*~\/\.claude\/projects\//],
    'a directory': [[join(dir, 'folder.jsonl')], /cannot read .*folder\.jsonl.*~\/\.claude\/projects\//],
    'empty file': [[transcriptOf([])], /no user or assistant entries.*~\/\.claude\/projects\//],
    'only tool results': [[transcriptOf([entry('user', [{ type: 'tool_result', content: 'x' }])])], /no user or assistant entries/],
  };
  for (const [name, [args, message]] of Object.entries(cases)) {
    const r = run(args);
    assert.notEqual(r.status, 0, name);
    assert.equal(r.stdout, '', name);
    assert.match(r.stderr, message, name);
    assert.deepEqual(readdirSync(r.tmp), [], name);
  }
});
