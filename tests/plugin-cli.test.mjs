// plugins/house/scripts/house is the CLI, and plugins/house/hooks/cli-path.sh is how a bare
// `house <cmd>` reaches the Bash tool's PATH: a SessionStart hook appends one PATH line to the
// file named by CLAUDE_ENV_FILE. The plugin has no bin/ folder, because claude.ai refuses a
// plugin with one. These tests run the real hook and source the file it writes, the way Claude
// Code does, and run the CLI as an executable from another cwd and through a symlink.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, symlinkSync, accessSync, constants, existsSync, readFileSync, readdirSync, realpathSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN = join(ROOT, 'plugins/house');
const CLI = join(PLUGIN, 'scripts/house');
const HOOK = join(PLUGIN, 'hooks/cli-path.sh');
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });
const scratch = (p) => mkdtempSync(join(tmpdir(), p));
// Run a hook script with a given CLAUDE_ENV_FILE (or none, or empty) in a minimal env.
const runHook = (hook, envFile, cwd = tmpdir()) => {
  const env = { PATH: process.env.PATH };
  if (envFile !== undefined) env.CLAUDE_ENV_FILE = envFile;
  return run('bash', [hook], { env, cwd });
};
// Source the env file in bash, then run a script, as the Bash tool does.
const sourced = (envFile, script) =>
  run('bash', ['-c', `. "$1"; ${script}`, 'bash', envFile], { env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` }, cwd: tmpdir() });

test('the CLI is executable on disk and in the git index', () => {
  accessSync(CLI, constants.X_OK);
  const mode = execFileSync('git', ['ls-files', '-s', 'plugins/house/scripts/house'], { cwd: ROOT, encoding: 'utf8' }).split(' ')[0];
  assert.equal(mode, '100755');
});

test('the CLI run as an executable from another cwd matches node, output and exit code', () => {
  const cwd = join(ROOT, 'plugins');
  const args = ['doctor', '--repo', ROOT];
  // #931: doctor's two network lookups (the releases list, and `gh repo view`) are
  // stubbed, so a rate limit on one run cannot make the two outputs differ.
  const bin = scratch('house-bin-');
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho \'{"deleteBranchOnMerge":true,"nameWithOwner":"o/r"}\'\n', { mode: 0o755 });
  const releases = join(bin, 'releases.json');
  writeFileSync(releases, JSON.stringify([{ tag_name: 'v0.0.1' }]));
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOUSE_RELEASES_FIXTURE: releases };
  const viaNode = run('node', [CLI, ...args], { cwd, env });
  const direct = run(CLI, args, { cwd, env });
  assert.equal(direct.status, viaNode.status);
  assert.equal(direct.stdout, viaNode.stdout);
  assert.match(direct.stdout, /^latest release v0\.0\.1;/m);
  assert.match(direct.stdout, /^head-branch deletion: on \(o\/r\)/m);
});

test('the CLI passes the exit code through for an unknown command', () => {
  const viaNode = run('node', [CLI, 'no-such-command'], { cwd: tmpdir() });
  const direct = run(CLI, ['no-such-command'], { cwd: tmpdir() });
  assert.notEqual(viaNode.status, 0);
  assert.equal(direct.status, viaNode.status);
});

test('the CLI works when run through a symlink', () => {
  const link = join(scratch('house-link-'), 'house');
  symlinkSync(CLI, link);
  const viaNode = run('node', [CLI, '--help'], { cwd: tmpdir() });
  const linked = run(link, ['--help'], { cwd: tmpdir() });
  assert.equal(linked.status, viaNode.status);
  assert.equal(linked.stdout, viaNode.stdout);
});

test('the plugin has no bin/ folder, since claude.ai refuses one', () => {
  assert.equal(existsSync(join(PLUGIN, 'bin')), false);
});

test('hooks.json has a matcher-less SessionStart entry for cli-path.sh', () => {
  const entries = JSON.parse(readFileSync(join(PLUGIN, 'hooks/hooks.json'), 'utf8')).hooks.SessionStart;
  const entry = entries.find((e) => e.hooks.some((h) => h.command.includes('hooks/cli-path.sh')));
  assert.ok(entry, 'a SessionStart entry runs cli-path.sh');
  assert.equal('matcher' in entry, false, 'no matcher, so it runs for every source');
  assert.equal(entry.hooks[0].command, 'bash "${CLAUDE_PLUGIN_ROOT}/hooks/cli-path.sh"');
  assert.equal(entry.hooks[0].timeout, 5);
});

test('house is the only file in scripts/ with an executable git mode, so nothing else lands on PATH', () => {
  const out = execFileSync('git', ['ls-files', '-s', 'plugins/house/scripts'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
  const exec = out.filter((l) => l.startsWith('100755')).map((l) => l.split('\t')[1]);
  assert.deepEqual(exec, ['plugins/house/scripts/house']);
});

test('cli-path.sh writes one PATH line, and a second run adds nothing', () => {
  const envFile = join(scratch('house-env-'), 'env.sh');
  const first = runHook(HOOK, envFile);
  assert.equal(first.status, 0);
  assert.equal(first.stdout + first.stderr, '');
  const once = readFileSync(envFile, 'utf8');
  assert.equal(once.split('\n').filter(Boolean).length, 1);
  assert.match(once, /^export PATH=.*:"\$PATH"$/m);
  assert.ok(once.includes(join(PLUGIN, 'scripts')));
  const second = runHook(HOOK, envFile);
  assert.equal(second.status, 0);
  assert.equal(readFileSync(envFile, 'utf8'), once);
});

test('sourcing the written file makes house resolve to the CLI and print its usage', () => {
  const envFile = join(scratch('house-env-'), 'env.sh');
  runHook(HOOK, envFile);
  assert.equal(sourced(envFile, 'command -v house').stdout.trim(), CLI);
  assert.match(sourced(envFile, 'house --help 2>&1').stdout, /^usage: house /m);
});

test('with CLAUDE_ENV_FILE unset or empty it exits 0, prints nothing and writes nothing', () => {
  const dir = scratch('house-noenv-');
  for (const val of [undefined, '']) {
    const r = runHook(HOOK, val, dir);
    assert.equal(r.status, 0);
    assert.equal(r.stdout + r.stderr, '');
  }
  assert.deepEqual(readdirSync(dir), []);
});

test('it preserves a line another hook already wrote', () => {
  const envFile = join(scratch('house-env-'), 'env.sh');
  writeFileSync(envFile, 'export OTHER_HOOK=1\n');
  runHook(HOOK, envFile);
  const lines = readFileSync(envFile, 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.length, 2);
  assert.equal(lines[0], 'export OTHER_HOOK=1');
});

test('it starts on a fresh line when another hook left its last line without a newline', () => {
  const envFile = join(scratch('house-env-'), 'env.sh');
  writeFileSync(envFile, 'export OTHER_HOOK=1');
  runHook(HOOK, envFile);
  runHook(HOOK, envFile);
  const lines = readFileSync(envFile, 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.length, 2, 'the other hook\'s line and ours stay separate, and ours is written once');
  assert.equal(lines[0], 'export OTHER_HOOK=1');
  const r = sourced(envFile, 'echo "$OTHER_HOOK"; command -v house');
  assert.equal(r.stdout, `1\n${CLI}\n`);
});

test('it exits 0 and prints nothing even when the env file cannot be written', () => {
  const r = runHook(HOOK, join(scratch('house-env-'), 'no-such-dir', 'env.sh'));
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, '');
});

test('a plugin folder with a space, quotes, a dollar and backticks still works when sourced and injects nothing', () => {
  const work = realpathSync(scratch('house-odd-'));
  const marker = join(work, 'injected');
  // The command substitutions would create the marker if the written line let them run.
  const base = join(work, `my plug'in $(touch ${marker}) \`touch ${marker}\` "q" $HOME`);
  mkdirSync(join(base, 'hooks'), { recursive: true });
  cpSync(HOOK, join(base, 'hooks/cli-path.sh'));
  cpSync(join(PLUGIN, 'scripts'), join(base, 'scripts'), { recursive: true });
  const envFile = join(work, 'env.sh');
  const r = runHook(join(base, 'hooks/cli-path.sh'), envFile);
  assert.equal(r.status, 0);
  assert.equal(readFileSync(envFile, 'utf8').split('\n').filter(Boolean).length, 1);
  assert.equal(sourced(envFile, 'command -v house').stdout.trim(), join(base, 'scripts/house'));
  assert.match(sourced(envFile, 'house --help 2>&1').stdout, /^usage: house /m);
  assert.equal(existsSync(marker), false, 'sourcing the file ran a command from the path');
});
