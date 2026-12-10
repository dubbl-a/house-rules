#!/usr/bin/env node
// Runs shellcheck over every tracked shell script and fails on severity
// warning and above; notes and style findings are reported by neither the exit
// code nor this script. A tracked file is a shell script when its name ends in
// .sh or its first line is a sh or bash shebang, so a new script is covered
// without editing a list, and the extensionless git hooks are not missed. The
// count and a tracked file that is gone from disk are printed, never skipped
// quietly. A missing shellcheck is a failure, not a pass.
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHEBANG = /^#!\s*(?:\S*\/)?(?:env\s+(?:-\S+\s+)*)?(?:ba)?sh(?:\s|$)/;

/** @param {string} path */
const firstLine = (path) => {
  const buf = Buffer.alloc(128);
  const fd = openSync(path, 'r');
  try {
    const n = readSync(fd, buf, 0, buf.length, 0);
    return buf.toString('utf8', 0, n).split('\n')[0];
  } finally {
    closeSync(fd);
  }
};

const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const files = [];
for (const rel of tracked) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) {
    process.stderr.write(`lint:sh: tracked file is missing on disk, not checked: ${rel}\n`);
    continue;
  }
  if (rel.endsWith('.sh') || SHEBANG.test(firstLine(abs))) files.push(rel);
}
if (files.length === 0) {
  process.stderr.write('lint:sh: found no shell scripts; refusing to pass on an empty set\n');
  process.exit(1);
}

const r = spawnSync('shellcheck', ['--severity=warning', '--format=gcc', ...files], {
  cwd: ROOT,
  stdio: 'inherit',
});
if (r.error) {
  process.stderr.write(`lint:sh: could not run shellcheck: ${r.error.message}\n`);
  process.exit(1);
}
const code = r.status ?? 1;
process.stderr.write(`lint:sh: ${files.length} shell scripts, shellcheck exit ${code}\n`);
process.exit(code);
