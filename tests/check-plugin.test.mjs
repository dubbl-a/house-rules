// Tests for scripts/check-plugin.mjs: the script runs with a stub `claude` on
// PATH that records its arguments and what the plugin folder it was handed holds,
// since the real validator is a prerequisite of the gate and not of this suite.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts', 'check-plugin.mjs');

// A stub claude that logs "<args>|<bin state>|<manifest state>" and exits with `code`.
function stub(code) {
  const dir = mkdtempSync(join(tmpdir(), 'check-plugin-stub-'));
  const log = join(dir, 'log');
  const bin = join(dir, 'claude');
  writeFileSync(bin, [
    '#!/bin/sh',
    'for last; do :; done',
    `printf '%s|%s|%s\\n' "$*" "$([ -e "$last/bin" ] && echo bin || echo nobin)" "$([ -f "$last/.claude-plugin/plugin.json" ] && echo manifest || echo nomanifest)" > '${log}'`,
    `exit ${code}`,
  ].join('\n'));
  chmodSync(bin, 0o755);
  return { dir, log };
}

const run = (pathDirs) => spawnSync(process.execPath, [SCRIPT], { env: { PATH: pathDirs.join(':') }, encoding: 'utf8' });

test('the validator gets --strict and a copy of the plugin with no bin/', () => {
  const s = stub(0);
  const r = run([s.dir]);
  assert.equal(r.status, 0, r.stderr);
  const [args, bin, manifest] = readFileSync(s.log, 'utf8').trim().split('|');
  assert.match(args, /^plugin validate --strict \S+$/);
  assert.equal(bin, 'nobin');
  assert.equal(manifest, 'manifest');
  assert.ok(existsSync(join(ROOT, 'plugins/house/bin/house')), 'the real plugin keeps bin/house');
});

test('the temp copy is removed afterwards', () => {
  const s = stub(0);
  run([s.dir]);
  const path = readFileSync(s.log, 'utf8').split('|')[0].split(' ').pop();
  assert.ok(path.length > 0 && !existsSync(path));
});

test('a validator exit of 1 makes the script exit nonzero', () => {
  const s = stub(1);
  assert.equal(run([s.dir]).status, 1);
  assert.ok(existsSync(s.log), 'the validator ran');
});

test('a missing claude fails with a message saying so', () => {
  const r = run([mkdtempSync(join(tmpdir(), 'check-plugin-empty-'))]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /claude CLI not found/);
});
