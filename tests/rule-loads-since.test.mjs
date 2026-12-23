// Gates the --since cutoff the research/rule-loads scripts share (#927): transcript times are UTC text,
// so a cutoff given with a local offset must be converted before the comparison. Runs the real
// inventory script on a synthetic transcript under a throwaway home folder.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'research', 'rule-loads', 'scripts', 'inventory.mjs');

function inventory(since) {
  const home = mkdtempSync(join(tmpdir(), 'rule-loads-since-'));
  const dir = join(home, '.claude', 'projects', `${home.replace(/[/\\]/g, '-')}-code-demo`);
  mkdirSync(dir, { recursive: true });
  const line = (timestamp) => `${JSON.stringify({ type: 'user', timestamp, message: { content: 'hi' } })}\n`;
  writeFileSync(join(dir, 'early.jsonl'), line('2026-01-02T01:00:00.000Z'));
  writeFileSync(join(dir, 'later.jsonl'), line('2026-01-02T05:00:00.000Z'));
  return spawnSync(process.execPath, [SCRIPT, '--repos', 'demo', '--since', since], { encoding: 'utf8', env: { ...process.env, HOME: home } });
}

test('a cutoff with a local offset counts the same sessions as the same moment in UTC', () => {
  for (const since of ['2026-01-02T03:00:00Z', '2026-01-01T19:00:00-08:00']) {
    const r = inventory(since);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /\tlater/, since);
    assert.match(r.stdout, /^1 sessions$/m, since);
  }
});

test('a cutoff that is not a date stops with usage', () => {
  const r = inventory('yesterday');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--since is not a date: yesterday/);
});
