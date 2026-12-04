#!/usr/bin/env node
// check-plugin.mjs: `npm run check:plugin`. Validates the plugin with
// `claude plugin validate --strict`, on a copy with bin/ removed. Claude Code
// 2.1.336's strict validator fails a plugin that has files in bin/, because
// claude.ai refuses one; this plugin ships through its GitHub marketplace and
// keeps bin/house, which tests/plugin-bin.test.mjs covers. Everything else is
// still validated strictly. Exits with the validator's status, and fails
// closed on any error here, a missing claude CLI included.

import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'house');
let tmp;
let status = 1;
try {
  tmp = mkdtempSync(join(tmpdir(), 'check-plugin-'));
  const copy = join(tmp, 'house');
  cpSync(SRC, copy, { recursive: true });
  rmSync(join(copy, 'bin'), { recursive: true, force: true });
  const r = spawnSync('claude', ['plugin', 'validate', '--strict', copy], { stdio: 'inherit' });
  if (r.error && r.error.code === 'ENOENT') {
    console.error('check-plugin: claude CLI not found on PATH; install it with `npm i -g @anthropic-ai/claude-code`');
  } else if (r.error) {
    console.error(`check-plugin: ${r.error.message}`);
  } else {
    status = r.status ?? 1;
  }
} catch (e) {
  console.error(`check-plugin: ${e.message}`);
} finally {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
}
process.exit(status);
