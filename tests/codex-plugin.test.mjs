// Black-box tests for the Codex plugin surface: the manifest at
// plugins/house/.codex-plugin/plugin.json, the hooks file it names
// (plugins/house/hooks/codex-hooks.json), and the one SessionStart command in it.
//
// The formats follow the openai/codex source at tag rust-v0.164.0 (core-plugins
// manifest.rs and loader.rs, hooks discovery.rs and session_start.rs). Nothing
// here ran against a live codex. The loader enforces no manifest field; the
// required set below is the docs' and the store's rule, held here on purpose.
// A SessionStart command that exits 0 with plain text on stdout becomes model
// context, and one that prints JSON-looking text it cannot parse is marked
// failed, so the command is held to one plain "house:" line, never JSON.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PLUGIN = join(ROOT, 'plugins', 'house');
const FLOOR_FILES = ['pre-commit', 'pre-push', 'reference-transaction', 'house-lib.sh',
  'pre-commit.d/10-house-branch', 'pre-push.d/10-house-branch', 'reference-transaction.d/10-house-branch'];
const HAS_JQ = spawnSync('jq', ['--version']).status === 0;

const readJson = (rel) => JSON.parse(readFileSync(join(PLUGIN, rel), 'utf8'));
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

function git(cwd, ...args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV }).stdout.trim();
}

// A repo the arming script treats as applicable and rendered: branchPolicy pr
// and all seven floor files, executable. The files are stubs; arming only
// checks that they exist.
function armableRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'house-codex-'));
  git(repo, 'init', '-q');
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify({ version: '0.0.0', branchPolicy: 'pr' })}\n`);
  for (const rel of FLOOR_FILES) {
    const f = join(repo, '.githooks', rel);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, '#!/usr/bin/env bash\nexit 0\n');
    chmodSync(f, 0o755);
  }
  return repo;
}

// What Codex does with the command: text-substitute ${PLUGIN_ROOT}, then run it
// through a shell with the SessionStart payload on stdin. The cwd is unrelated
// to both the plugin and the repo, as it is when a session starts elsewhere.
function runHook(cwdInPayload) {
  const hooks = readJson('hooks/codex-hooks.json');
  const command = hooks.hooks.SessionStart[0].hooks[0].command.replaceAll('${PLUGIN_ROOT}', PLUGIN);
  const payload = JSON.stringify({ session_id: 's1', transcript_path: null, cwd: cwdInPayload, hook_event_name: 'SessionStart', model: 'm', permission_mode: 'default', source: 'startup' });
  const elsewhere = mkdtempSync(join(tmpdir(), 'house-codex-cwd-'));
  const res = spawnSync('bash', ['-c', command], { cwd: elsewhere, input: payload, encoding: 'utf8', env: GIT_ENV });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

test('the manifest sits in .codex-plugin/, leaving a root plugin.json unused; it carries the documented fields within their limits', () => {
  assert.ok(!existsSync(join(PLUGIN, 'plugin.json')), 'a root plugin.json that carries an Agent Plugins schema would win the discovery order');
  const j = readJson('.codex-plugin/plugin.json');
  assert.ok(!('$schema' in j), 'no $schema: Codex does not read one from this manifest');
  assert.ok(!('skills' in j), 'skills/ is discovered by default');
  assert.match(j.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(j.name.length <= 64);
  assert.equal(j.name, 'house-rules');
  assert.match(j.version, /^\d+\.\d+\.\d+$/);
  assert.equal(typeof j.description, 'string');
  assert.ok(j.description.length > 0 && j.description.length <= 4000, `description is ${j.description.length} chars`);
  assert.equal(typeof j.author?.name, 'string');
  assert.ok(j.author.name.length > 0);
  assert.ok(j.interface && typeof j.interface === 'object' && !Array.isArray(j.interface));
  for (const k of ['displayName', 'shortDescription', 'developerName', 'category']) {
    assert.equal(typeof j.interface[k], 'string', `interface.${k}`);
    assert.ok(j.interface[k].length > 0, `interface.${k}`);
  }
});

test('the Codex manifest version is the Claude Code manifest version, so a release bumps both', () => {
  assert.equal(readJson('.codex-plugin/plugin.json').version, readJson('.claude-plugin/plugin.json').version,
    'bump plugins/house/.codex-plugin/plugin.json with plugins/house/.claude-plugin/plugin.json');
});

test('the manifest names its hooks file with an explicit ./ path that exists, which replaces the default hooks/hooks.json discovery', () => {
  const j = readJson('.codex-plugin/plugin.json');
  assert.equal(typeof j.hooks, 'string', 'without an explicit hooks value Codex falls back to the Claude Code hooks/hooks.json');
  assert.ok(j.hooks.startsWith('./'), j.hooks);
  assert.ok(existsSync(join(PLUGIN, j.hooks)), `${j.hooks} does not exist`);
  assert.equal(j.hooks, './hooks/codex-hooks.json');
});

test('the hooks file is one SessionStart command running arm-git-hooks.sh, and names no Claude Code hook', () => {
  const raw = readFileSync(join(PLUGIN, 'hooks', 'codex-hooks.json'), 'utf8');
  const j = JSON.parse(raw);
  // Codex's HooksFile denies unknown fields, so an extra top-level key makes it skip the whole file.
  assert.deepEqual(Object.keys(j).filter((k) => k !== 'description' && k !== 'hooks'), [], 'only description and hooks at the top level');
  assert.deepEqual(Object.keys(j.hooks), ['SessionStart']);
  assert.equal(j.hooks.SessionStart.length, 1);
  const group = j.hooks.SessionStart[0];
  assert.ok(!('matcher' in group));
  assert.equal(group.hooks.length, 1);
  const h = group.hooks[0];
  assert.equal(h.type, 'command');
  assert.equal(h.timeout, 10);
  assert.equal(h.command, 'bash "${PLUGIN_ROOT}/hooks/arm-git-hooks.sh"');
  assert.ok(existsSync(join(PLUGIN, 'hooks', 'arm-git-hooks.sh')));
  assert.doesNotMatch(raw, /hooks\.json|no-direct-master|PreToolUse/);
});

test('the Claude Code hooks files do not name the Codex one', () => {
  assert.doesNotMatch(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'), /codex/i);
});

test('the marketplace entry Codex reads has the two required keys and a ./ source', () => {
  const market = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const entry = market.plugins.find((p) => p.name === 'house-rules');
  assert.ok(entry, 'no house-rules entry in .claude-plugin/marketplace.json');
  assert.equal(typeof entry.name, 'string');
  assert.ok(entry.source.startsWith('./'), entry.source);
  assert.ok(existsSync(join(ROOT, entry.source, '.codex-plugin', 'plugin.json')));
});

test('hook command: an armable repo prints exactly one plain "house: armed" line, exits 0, and arms core.hooksPath', { skip: !HAS_JQ && 'jq is missing; the script exits silently without it' }, () => {
  const repo = armableRepo();
  assert.equal(git(repo, 'config', '--get', 'core.hooksPath'), '', 'unarmed to start');
  const r = runHook(repo);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^house: armed git hooks \(core\.hooksPath=[^\n]*\)\n$/, JSON.stringify(r.stdout));
  assert.ok(!/^\s*[{[]/.test(r.stdout), 'stdout that looks like JSON would be parsed, and a parse failure marks the hook failed');
  assert.equal(r.stdout.trimEnd().split('\n').length, 1);
  assert.match(git(repo, 'config', '--get', 'core.hooksPath'), /\.githooks\/?$/);
  // Armed already: the second session has nothing to say.
  const again = runHook(repo);
  assert.equal(again.status, 0);
  assert.equal(again.stdout, '');
});

test('hook command: a cwd that is not a git repo prints nothing and exits 0', () => {
  const plain = mkdtempSync(join(tmpdir(), 'house-codex-plain-'));
  const r = runHook(plain);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('hook command: a cwd that does not exist prints nothing and exits 0', () => {
  const r = runHook('/nonexistent/house-codex');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('the skills that drive the CLI give Codex the node form, since bin/ on its PATH is unverified', () => {
  for (const d of ['doctor', 'sync', 'bootstrap']) {
    assert.match(readFileSync(join(PLUGIN, 'skills', d, 'SKILL.md'), 'utf8'), /On Codex,.*run `node <that directory>\/scripts\/house <args>`/, d);
  }
});

// Codex has no `disable-model-invocation`; its equivalent is a policy file beside
// SKILL.md (issue #471). Codex ignores a file that does not parse and offers the
// skill again, and the repo has no YAML parser, so the content is held exactly.
const CODEX_POLICY = 'policy:\n  allow_implicit_invocation: false\n';

function policyFindings(skillsDir) {
  const out = [];
  for (const name of readdirSync(skillsDir)) {
    const front = readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8').split(/^---$/m)[1] ?? '';
    const manual = /^disable-model-invocation:[ \t]*true[ \t]*$/m.test(front);
    const file = join(skillsDir, name, 'agents', 'openai.yaml');
    const policy = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (manual && policy !== CODEX_POLICY) {
      out.push(`${file}: ${name} sets disable-model-invocation: true, so write this file as exactly ${JSON.stringify(CODEX_POLICY)}`);
    } else if (!manual && /allow_implicit_invocation:[ \t]*false/.test(policy)) {
      out.push(`${file}: ${name} does not set disable-model-invocation: true, so delete this file or add that line to its SKILL.md`);
    }
  }
  return out;
}

function skillFixture(manual, policy) {
  const dir = mkdtempSync(join(tmpdir(), 'house-codex-skill-'));
  mkdirSync(join(dir, 's', 'agents'), { recursive: true });
  writeFileSync(join(dir, 's', 'SKILL.md'), `---\nname: s\n${manual ? 'disable-model-invocation: true\n' : ''}---\nbody\n`);
  if (policy !== null) writeFileSync(join(dir, 's', 'agents', 'openai.yaml'), policy);
  return dir;
}

test('every manual-only plugin skill carries the Codex policy file, and no other skill does', () => {
  assert.deepEqual(policyFindings(join(PLUGIN, 'skills')), []);
});

test('the policy check passes a matched pair (positive control)', () => {
  assert.deepEqual(policyFindings(skillFixture(true, CODEX_POLICY)), []);
  assert.deepEqual(policyFindings(skillFixture(false, null)), []);
});

test('the policy check fails a mismatched or malformed pair (negative control)', () => {
  assert.match(policyFindings(skillFixture(true, null)).join(), /openai\.yaml: s sets disable-model-invocation: true, so write/);
  assert.match(policyFindings(skillFixture(false, CODEX_POLICY)).join(), /openai\.yaml: s does not set disable-model-invocation: true, so delete/);
  assert.match(policyFindings(skillFixture(true, 'policy:\nallow_implicit_invocation: [false\n')).join(), /so write this file/);
});

// /house-rules:codex-review runs another vendor's agent on an adopter's code, so its
// commands keep an exact version, no install scripts, and the settings that hold Codex
// inside a clone. A sandbox flag on the command turns those settings off (Codex 0.180.0).
function codexReviewFindings(skill, config) {
  const out = [];
  const commands = [...skill.matchAll(/^```\n([\s\S]*?)^```$/gm)].flatMap((m) => m[1].trim().split('\n'));
  const installs = commands.filter((c) => c.includes('@openai/codex'));
  const runs = commands.filter((c) => c.includes('/.bin/codex '));
  if (!installs.length || !runs.some((c) => c.includes(' exec '))) out.push('no install or no `codex exec` command found');
  for (const c of installs) if (!/^npm install --prefix ~\/\.codex-cli --ignore-scripts --no-audit --no-fund @openai\/codex@\d+\.\d+\.\d+$/.test(c)) out.push(`pin an exact version and pass a bare --ignore-scripts: ${c}`);
  for (const c of runs) {
    if (!c.startsWith('CODEX_HOME=~/.codex-review ')) out.push(`run with the skill's own CODEX_HOME: ${c}`);
    if (/ (-s|--sandbox|--dangerously-\S+)\b/.test(c)) out.push(`drop the flag that turns the profile off: ${c}`);
  }
  const lines = config.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  for (const want of ['model_provider = "openai"', 'forced_login_method = "chatgpt"', 'default_permissions = "review"']) {
    if (!lines.includes(want)) out.push(`config.toml needs the line ${want}`);
  }
  for (const l of lines) {
    if (/= "write"|":root"|sandbox_mode|network/.test(l)) out.push(`config.toml widens what Codex can reach: ${l}`);
  }
  return out;
}

const REVIEW_DIR = join(PLUGIN, 'skills', 'codex-review');
const REVIEW_SKILL = readFileSync(join(REVIEW_DIR, 'SKILL.md'), 'utf8');
const REVIEW_CONFIG = readFileSync(join(REVIEW_DIR, 'config.toml'), 'utf8');

test('codex-review pins Codex, skips install scripts and keeps Codex inside its own settings', () => {
  assert.deepEqual(codexReviewFindings(REVIEW_SKILL, REVIEW_CONFIG), []);
});

test('the codex-review check fails each loosened command or setting (negative control)', () => {
  const swap = (text, from, to) => {
    assert.ok(text.includes(from), from);
    return text.replaceAll(from, to);
  };
  const skill = (from, to) => codexReviewFindings(swap(REVIEW_SKILL, from, to), REVIEW_CONFIG).join('\n');
  const config = (from, to) => codexReviewFindings(REVIEW_SKILL, swap(REVIEW_CONFIG, from, to)).join('\n');
  assert.match(skill('@openai/codex@0.180.0', '@openai/codex@latest'), /pin an exact version/);
  assert.match(skill('--ignore-scripts ', ''), /--ignore-scripts/);
  assert.match(skill('--ignore-scripts ', '--ignore-scripts false '), /--ignore-scripts/);
  assert.match(skill('CODEX_HOME=~/.codex-review ', ''), /own CODEX_HOME/);
  assert.match(skill('codex exec review', 'codex exec -s read-only review'), /turns the profile off/);
  assert.match(skill('codex exec review', 'codex exec --dangerously-bypass-hook-trust review'), /turns the profile off/);
  assert.match(config('forced_login_method = "chatgpt"', ''), /needs the line forced_login_method/);
  assert.match(config('model_provider = "openai"', 'model_provider = "other"'), /needs the line model_provider/);
  assert.match(config('":minimal" = "read"', '":root" = "read"'), /widens what Codex can reach/);
  assert.match(config('"." = "read"', '"." = "write"'), /widens what Codex can reach/);
  assert.match(codexReviewFindings('no commands', REVIEW_CONFIG).join(), /no install/);
});
