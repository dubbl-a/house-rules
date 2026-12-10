#!/usr/bin/env node
// check-plugin.mjs: `npm run check:plugin`. Validates the plugin folder with
// `claude plugin validate --strict`. The plugin has no bin/ folder, because Claude
// Code 2.1.336's strict validator fails a plugin with files in bin/ (claude.ai
// refuses one); a SessionStart hook, hooks/cli-path.sh, puts scripts/ on PATH
// instead, and tests/plugin-cli.test.mjs covers it. Exits with the validator's
// status, and fails closed on any error here, a missing claude CLI included.

import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'house');
let status = 1;
try {
  const r = spawnSync('claude', ['plugin', 'validate', '--strict', PLUGIN], { stdio: 'inherit' });
  if (r.error && /** @type {NodeJS.ErrnoException} */ (r.error).code === 'ENOENT') {
    console.error('check-plugin: claude CLI not found on PATH; install it with `npm i -g @anthropic-ai/claude-code`');
  } else if (r.error) {
    console.error(`check-plugin: ${r.error.message}`);
  } else {
    status = r.status ?? 1;
  }
} catch (e) {
  console.error(`check-plugin: ${e.message}`);
}
process.exit(status);
