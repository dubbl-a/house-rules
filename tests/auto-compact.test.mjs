// #595, #597: the auto-compact state that `house doctor` and the cost advisor
// report. The reader (plugins/house/scripts/auto-compact.mjs) is tested on its
// own for precedence; doctor is driven as the real CLI over a temp
// CLAUDE_CONFIG_DIR and a scrubbed environment, so no run reads this machine.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { autoCompactStatus } from '../plugins/house/scripts/auto-compact.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'plugins/house/scripts/house');

const DIRS = [];
after(() => { for (const d of DIRS) rmSync(d, { recursive: true, force: true }); });
const scratch = (prefix) => { const d = mkdtempSync(join(tmpdir(), prefix)); DIRS.push(d); return d; };

const writeJson = (file, obj) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(obj)); };
const configWith = (settings) => { const d = scratch('auto-compact-config-'); if (settings) writeJson(join(d, 'settings.json'), settings); return d; };

function repo() {
  const dir = scratch('auto-compact-repo-');
  writeFileSync(join(dir, 'README.md'), '# hi\n');
  const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', ...a], { cwd: dir, stdio: 'pipe' });
  git('-c', 'init.defaultBranch=work', 'init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  return dir;
}

const cleanEnv = (extra = {}) => {
  const env = { ...process.env, HOUSE_RELEASES_URL: 'http://127.0.0.1:1/', HOME: scratch('auto-compact-home-'), ...extra };
  for (const k of ['DISABLE_AUTO_COMPACT', 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'GITHUB_TOKEN', 'HOUSE_RELEASES_FIXTURE']) if (!(k in extra)) delete env[k];
  return env;
};

function doctor(repoDir, { settings, env = {} } = {}) {
  const r = spawnSync(process.execPath, [CLI, 'doctor', '--repo', repoDir], {
    encoding: 'utf8', timeout: 60000, env: cleanEnv({ CLAUDE_CONFIG_DIR: configWith(settings), ...env }),
  });
  assert.equal(r.status, 0, `doctor exits 0 whatever the auto-compact state\n${r.stdout}${r.stderr}`);
  const line = r.stdout.split('\n').find((l) => l.startsWith('auto-compact:'));
  assert.ok(line, `doctor prints an auto-compact line\n${r.stdout}`);
  return line;
}

// ── the reader ───────────────────────────────────────────────────────────

test('autoCompactStatus: nothing set means on, with no window', () => {
  const s = autoCompactStatus({ env: {}, configDir: configWith(null) });
  assert.deepEqual(s, { enabled: true, offBy: null, window: null, windowSource: null, ignored: null });
});

test('autoCompactStatus: DISABLE_AUTO_COMPACT beats autoCompactEnabled true, and a falsy value does not count', () => {
  const configDir = configWith({ autoCompactEnabled: true });
  const off = autoCompactStatus({ env: { DISABLE_AUTO_COMPACT: '1' }, configDir });
  assert.equal(off.enabled, false);
  assert.match(off.offBy, /DISABLE_AUTO_COMPACT/);
  for (const v of ['', '0', 'false']) assert.equal(autoCompactStatus({ env: { DISABLE_AUTO_COMPACT: v }, configDir }).enabled, true, `"${v}"`);
});

test('autoCompactStatus: settings scopes go local over project over user, and the first that decides names itself', () => {
  const root = repo();
  const configDir = configWith({ autoCompactEnabled: false, autoCompactWindow: 300000 });
  let s = autoCompactStatus({ env: {}, repoRoot: root, configDir });
  assert.equal(s.enabled, false);
  assert.equal(s.offBy, 'autoCompactEnabled false in user settings');
  assert.equal(s.windowSource, 'autoCompactWindow in user settings');
  writeJson(join(root, '.claude/settings.json'), { autoCompactEnabled: true, autoCompactWindow: 400000 });
  s = autoCompactStatus({ env: {}, repoRoot: root, configDir });
  assert.equal(s.enabled, true, 'project true decides before user false');
  assert.equal(s.window, 400000);
  writeJson(join(root, '.claude/settings.local.json'), { autoCompactEnabled: false, autoCompactWindow: 500000 });
  s = autoCompactStatus({ env: {}, repoRoot: root, configDir });
  assert.equal(s.offBy, 'autoCompactEnabled false in local settings');
  assert.equal(s.window, 500000);
  assert.equal(s.windowSource, 'autoCompactWindow in local settings');
});

test('autoCompactStatus: the window env var beats every settings file and is kept as typed', () => {
  const s = autoCompactStatus({ env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300k' }, configDir: configWith({ autoCompactWindow: 500000 }) });
  assert.equal(s.window, '300k');
  assert.match(s.windowSource, /CLAUDE_CODE_AUTO_COMPACT_WINDOW/);
});

test('autoCompactStatus: an out-of-range or non-number window is ignored and named, never used (negative control)', () => {
  for (const bad of [99999, 1000001, '500000', 'auto', 2.5]) {
    const s = autoCompactStatus({ env: {}, configDir: configWith({ autoCompactWindow: bad }) });
    assert.equal(s.window, null, String(bad));
    assert.equal(s.ignored, 'autoCompactWindow in user settings', String(bad));
  }
});

test('autoCompactStatus: an unreadable or unparseable settings file sets nothing', () => {
  const d = scratch('auto-compact-config-');
  writeFileSync(join(d, 'settings.json'), '{ not json');
  assert.equal(autoCompactStatus({ env: {}, configDir: d }).enabled, true);
});

// ── doctor ───────────────────────────────────────────────────────────────

test('doctor: autoCompactEnabled false says off, and that idle compaction is off too, naming the rule', () => {
  const line = doctor(repo(), { settings: { autoCompactEnabled: false } });
  assert.match(line, /^auto-compact: off \(autoCompactEnabled false in user settings\); idle compaction is off too/);
  assert.match(line, /Keep a session to one task/);
});

test('doctor: DISABLE_AUTO_COMPACT=1 says off with the environment as the source, over a settings file that says on', () => {
  const line = doctor(repo(), { settings: { autoCompactEnabled: true }, env: { DISABLE_AUTO_COMPACT: '1' } });
  assert.match(line, /^auto-compact: off \(DISABLE_AUTO_COMPACT in the environment\); idle compaction is off too/);
});

test('doctor: a window set says on with the window and where it came from', () => {
  assert.match(doctor(repo(), { settings: { autoCompactWindow: 500000 } }), /^auto-compact: on, window 500000 \(autoCompactWindow in user settings\)$/);
  assert.match(doctor(repo(), { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300k' } }), /^auto-compact: on, window 300k \(CLAUDE_CODE_AUTO_COMPACT_WINDOW in the environment\)$/);
});

test('doctor: no window set says it fires near the full window and points at the rule', () => {
  const line = doctor(repo());
  assert.match(line, /^auto-compact: on, no window set; it fires near the full model window/);
  assert.match(line, /autoCompactWindow below the default/);
  assert.match(line, /Keep a session to one task/);
});

test('doctor: a project settings file is read, local over project over user', () => {
  const dir = repo();
  writeJson(join(dir, '.claude/settings.json'), { autoCompactWindow: 400000 });
  assert.match(doctor(dir, { settings: { autoCompactWindow: 900000 } }), /window 400000 \(autoCompactWindow in project settings\)/);
  writeJson(join(dir, '.claude/settings.local.json'), { autoCompactEnabled: false });
  assert.match(doctor(dir), /^auto-compact: off \(autoCompactEnabled false in local settings\)/);
});

test('doctor --json carries the same facts', () => {
  const r = spawnSync(process.execPath, [CLI, 'doctor', '--json', '--repo', repo()], {
    encoding: 'utf8', timeout: 60000, env: cleanEnv({ CLAUDE_CONFIG_DIR: configWith({ autoCompactEnabled: false }) }),
  });
  assert.equal(r.status, 0);
  const j = JSON.parse(r.stdout);
  assert.equal(j.autoCompact.enabled, false);
  assert.match(j.autoCompact.line, /^auto-compact: off/);
});
