// Black-box tests for the PreCompact steering hook
// (plugins/house/hooks/pre-compact.mjs).
//
// PreCompact stdout becomes instructions for the compaction summary
// (code.claude.com/docs/en/hooks), capped at 10,000 characters. The hook
// must never block or delay compaction: every case asserts exit 0, an empty
// stderr, and plain text on stdout (no JSON decision field).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOOKS = join(HERE, '..', 'plugins', 'house', 'hooks');
const HOOK_PATH = join(HOOKS, 'pre-compact.mjs');

function run(stdin, hookPath = HOOK_PATH) {
  const res = spawnSync(process.execPath, [hookPath], { input: stdin, encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

// The wrap-up handoff's fields, as phrases the instruction must carry.
const FIELD_PHRASES = [
  /exact file paths/i,
  /\bSHAs\b/,
  /pull request and issue numbers/i,
  /error text/i,
  /goal and the current state/i,
  /would not cheaply reproduce/i,
  /rejected/i,
  /decisions/i,
  /one next step/i,
  /compaction happened/i,
  /carries the findings and rejected approaches forward/i,
  /Never keep a secret/i,
  /own \/compact instructions, those take precedence/i,
];

function assertSteers(r) {
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.ok(r.stdout.length > 0 && r.stdout.length < 10000, `length ${r.stdout.length}`);
  assert.doesNotMatch(r.stdout.trimStart(), /^\{/, 'plain text, not a JSON decision');
  for (const p of FIELD_PHRASES) assert.match(r.stdout, p);
}

test('manual trigger: steers the summary toward the handoff fields', () => {
  const r = run(JSON.stringify({ hook_event_name: 'PreCompact', trigger: 'manual', custom_instructions: '' }));
  assertSteers(r);
  assert.match(r.stdout, /manual/);
});

test('auto trigger: steers the summary and names the trigger', () => {
  const r = run(JSON.stringify({ hook_event_name: 'PreCompact', trigger: 'auto', custom_instructions: '' }));
  assertSteers(r);
  assert.match(r.stdout, /auto/);
});

test('an unexpected trigger value is not echoed', () => {
  const r = run(JSON.stringify({ trigger: 'x'.repeat(50000) }));
  assertSteers(r);
});

test('empty stdin still exits 0 with the instruction', () => {
  assertSteers(run(''));
});

test('garbage stdin still exits 0 with the instruction', () => {
  assertSteers(run('not json {{{'));
  assertSteers(run('null'));
  assertSteers(run('[1,2]'));
});

test('hooks.json registers it under PreCompact with no matcher', () => {
  const h = JSON.parse(readFileSync(join(HOOKS, 'hooks.json'), 'utf8'));
  const entries = h.hooks.PreCompact;
  assert.ok(Array.isArray(entries) && entries.length === 1);
  assert.equal(entries[0].matcher, undefined);
  assert.match(entries[0].hooks[0].command, /hooks\/pre-compact\.mjs/);
  assert.ok(entries[0].hooks[0].timeout <= 10);
  assert.match(h.description, /PreCompact|compaction/i);
});

// Negative control: another hook's output must not satisfy the assertions,
// so assertSteers is not vacuous.
test('negative control: a different hook fails the steering assertions', () => {
  const r = run('{}', join(HOOKS, 'resume-cost.mjs'));
  assert.throws(() => assertSteers(r));
});
