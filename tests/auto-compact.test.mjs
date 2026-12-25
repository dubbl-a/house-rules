// #595, #597: the auto-compact state that `house doctor` and the cost advisor
// report. The reader (plugins/house/scripts/auto-compact.mjs) is tested on its
// own for precedence; doctor is driven as the real CLI over a temp
// CLAUDE_CONFIG_DIR and a scrubbed environment, so no run reads this machine.
import './tmp-sandbox.mjs';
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
  for (const k of ['DISABLE_AUTO_COMPACT', 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_AUTOCOMPACT_PCT_OVERRIDE', 'GITHUB_TOKEN', 'HOUSE_RELEASES_FIXTURE']) if (!(k in extra)) delete env[k];
  return env;
};

function doctor(repoDir, { settings, env = {} } = {}) {
  const r = spawnSync(process.execPath, [CLI, 'doctor', '--repo', repoDir], {
    encoding: 'utf8', timeout: 60000, env: cleanEnv({ CLAUDE_CONFIG_DIR: configWith(settings), ...env }),
  });
  assert.equal(r.status, 0, `doctor exits 0 whatever the auto-compact state\n${r.stdout}${r.stderr}`);
  const line = r.stdout.split('\n').find((l) => l.startsWith('auto-compact:'));
  assert.ok(line, `doctor prints an auto-compact line\n${r.stdout}`);
  // The action, when the state has one, is on the line below; it is returned with its line.
  const lines = r.stdout.split('\n');
  const next = lines[lines.indexOf(line) + 1];
  return next.startsWith('  next: ') ? `${line}\n${next}` : line;
}

// ── the reader ───────────────────────────────────────────────────────────

test('autoCompactStatus: nothing set means on, with no window', () => {
  const s = autoCompactStatus({ env: {}, configDir: configWith(null) });
  assert.deepEqual(s, { enabled: true, offBy: null, window: null, tokens: null, windowSource: null, perModel: null, pctOverride: null, ignored: null });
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
  assert.match(line, /\n {2}next: .*Keep a session to one task/);
});

test('doctor: DISABLE_AUTO_COMPACT=1 says off with the environment as the source, over a settings file that says on', () => {
  const line = doctor(repo(), { settings: { autoCompactEnabled: true }, env: { DISABLE_AUTO_COMPACT: '1' } });
  assert.match(line, /^auto-compact: off \(DISABLE_AUTO_COMPACT in the environment\); idle compaction is off too/);
});

test('doctor: a window set says on with the window and where it came from', () => {
  assert.match(doctor(repo(), { settings: { autoCompactWindow: 300000 } }), /^auto-compact: on, window 300000 \(autoCompactWindow in user settings\)$/);
  assert.match(doctor(repo(), { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300k' } }), /^auto-compact: on, window 300k \(CLAUDE_CODE_AUTO_COMPACT_WINDOW in the environment\)$/);
  assert.match(doctor(repo(), { settings: { autoCompactWindow: 400000 } }), /^auto-compact: on, window 400000 \(autoCompactWindow in user settings\)$/, 'a window at the 400K auto window raises nothing (negative control)');
});

// Claude Code 2.1.334: with no window set, most current 1M models compact at the `auto`
// window near 400K, and a set window replaces it, so one above 400K can raise their trigger.
test('doctor: a window above the 400K auto window says it raises the trigger on most current 1M models', () => {
  assert.match(doctor(repo(), { settings: { autoCompactWindow: 500000 } }), /^auto-compact: on, window 500000 \(autoCompactWindow in user settings\); that is above the 400K auto window most current 1M models get as Claude Code 2\.1\.334 rolls it out, so it can raise their trigger\n  next: ask whether that was meant; never edit the setting unasked$/);
  assert.match(doctor(repo(), { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '1M' } }), /^auto-compact: on, window 1M \(CLAUDE_CODE_AUTO_COMPACT_WINDOW in the environment\); that is above the 400K auto window/);
});

test('autoCompactStatus: tokens is the set window in tokens, and null when none is set', () => {
  assert.equal(autoCompactStatus({ env: {}, configDir: configWith({ autoCompactWindow: 500000 }) }).tokens, 500000);
  assert.equal(autoCompactStatus({ env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '0.5M' }, configDir: configWith(null) }).tokens, 500000);
  assert.equal(autoCompactStatus({ env: {}, configDir: configWith(null) }).tokens, null);
  assert.equal(autoCompactStatus({ env: {}, configDir: configWith(perModelSettings()) }).tokens, null, 'an unresolved per-model window has no number (negative control)');
});

test('doctor: no window set names the 400K auto default and the full window, with advice the rule is not credited with', () => {
  const line = doctor(repo());
  assert.match(line, /^auto-compact: on, no window set; it fires at the default window: auto, near 400K on most current 1M models as Claude Code 2\.1\.334 rolls it out, and near the full model window otherwise\n/);
  assert.match(line, /where \/autocompact shows the full window, run \/autocompact <size> for that model, which saves per model in user settings and beats a top-level autoCompactWindow there/);
  assert.doesNotMatch(line, /below the default/, 'the default is no longer always the full window (negative control)');
  assert.doesNotMatch(line, /Keep a session to one task/, 'the rule says nothing about the window size (#921)');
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

// ── per-model windows, settings env blocks, bare env sizes, the percent override ──

const perModelSettings = (n = 400000) => ({ modelSettings: { 'claude-opus-5-5': { autoCompactWindow: n } } });

test('autoCompactStatus: a modelSettings window is recorded as per-model and not resolved, and beats the top-level one', () => {
  const s = autoCompactStatus({ env: {}, configDir: configWith({ ...perModelSettings(), autoCompactWindow: 300000 }) });
  assert.equal(s.perModel, 'user settings');
  assert.equal(s.window, null, 'no model is resolved, so no number is claimed');
  assert.equal(s.ignored, null);
  const root = repo();
  writeJson(join(root, '.claude/settings.local.json'), perModelSettings());
  assert.equal(autoCompactStatus({ env: {}, repoRoot: root, configDir: configWith(null) }).perModel, 'local settings');
  assert.equal(autoCompactStatus({ env: {}, configDir: configWith({ modelSettings: { m: { effortLevel: 'high' } } }) }).perModel, null, 'a model entry without a window is no window (negative control)');
  assert.equal(autoCompactStatus({ env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300k' }, configDir: configWith(perModelSettings()) }).window, '300k', 'the env var still wins');
  for (const v of ['auto', 50000, '400000']) {
    const s = autoCompactStatus({ env: {}, configDir: configWith({ ...perModelSettings(v), autoCompactWindow: 300000 }) });
    assert.equal(s.perModel, 'user settings', `per-model ${JSON.stringify(v)} still beats the top-level window for that model`);
    assert.equal(s.window, null, `per-model ${JSON.stringify(v)} beside a top-level window prints no number (negative control)`);
  }
});

test('autoCompactStatus: the env block of a settings file stands in for a missing process variable', () => {
  const off = autoCompactStatus({ env: {}, configDir: configWith({ env: { DISABLE_AUTO_COMPACT: '1' } }) });
  assert.equal(off.enabled, false);
  assert.equal(off.offBy, 'DISABLE_AUTO_COMPACT from env in user settings');
  const win = autoCompactStatus({ env: {}, configDir: configWith({ env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '400k' }, autoCompactWindow: 200000 }) });
  assert.equal(win.window, '400k');
  assert.equal(win.windowSource, 'CLAUDE_CODE_AUTO_COMPACT_WINDOW from env in user settings');
  const own = autoCompactStatus({ env: { DISABLE_AUTO_COMPACT: '0' }, configDir: configWith({ env: { DISABLE_AUTO_COMPACT: '1' } }) });
  assert.equal(own.enabled, true, 'a process variable that is set wins over the settings block');
  const root = repo();
  writeJson(join(root, '.claude/settings.json'), { env: { DISABLE_AUTO_COMPACT: '1' } });
  assert.equal(autoCompactStatus({ env: {}, repoRoot: root, configDir: configWith(null) }).offBy, 'DISABLE_AUTO_COMPACT from env in project settings');
});

test('autoCompactStatus: a bare env size below 100000 is tokens and is ignored, a suffix scales it (negative control)', () => {
  for (const bad of ['200', '99999', '2M', 'big', '50k']) {
    const s = autoCompactStatus({ env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: bad }, configDir: configWith(null) });
    assert.equal(s.window, null, bad);
    assert.equal(s.ignored, `CLAUDE_CODE_AUTO_COMPACT_WINDOW=${bad} in the environment`, bad);
  }
  for (const good of ['100000', '200k', '1M', '0.5M']) assert.equal(autoCompactStatus({ env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: good }, configDir: configWith(null) }).window, good, good);
  assert.equal(autoCompactStatus({ env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200' }, configDir: configWith({ autoCompactWindow: 300000 }) }).window, 300000, 'an ignored env size falls through to the setting');
});

test('autoCompactStatus: CLAUDE_AUTOCOMPACT_PCT_OVERRIDE counts from 1 to 99 (100 lowers nothing), from the environment or a settings env block', () => {
  assert.deepEqual(autoCompactStatus({ env: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '60' }, configDir: configWith(null) }).pctOverride, { value: '60', source: 'in the environment' });
  assert.deepEqual(autoCompactStatus({ env: {}, configDir: configWith({ env: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: 40 } }) }).pctOverride, { value: '40', source: 'from env in user settings' });
  for (const bad of ['0', '100', '101', 'half', '5.5']) assert.equal(autoCompactStatus({ env: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: bad }, configDir: configWith(null) }).pctOverride, null, bad);
});

test('doctor: a per-model window is reported as set per model, never as no window', () => {
  const line = doctor(repo(), { settings: perModelSettings() });
  assert.match(line, /^auto-compact: on, window not resolved: modelSettings in user settings holds a per-model autoCompactWindow, which beats a top-level one, and doctor does not know the running model\n {2}next: if \/autocompact shows the full window for the model you run, run \/autocompact <size> for that model, which saves per model in user settings and beats a top-level autoCompactWindow there$/);
  assert.doesNotMatch(line, /window \d/, 'no number is printed for an unresolved per-model window');
});

test('doctor: DISABLE_AUTO_COMPACT in the env block of settings says off, naming the block', () => {
  const line = doctor(repo(), { settings: { env: { DISABLE_AUTO_COMPACT: '1' } } });
  assert.match(line, /^auto-compact: off \(DISABLE_AUTO_COMPACT from env in user settings\); idle compaction is off too/);
  assert.match(doctor(repo(), { settings: { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '400k' } } }), /^auto-compact: on, window 400k \(CLAUDE_CODE_AUTO_COMPACT_WINDOW from env in user settings\)$/);
});

test('doctor: a bare env size below 100000 is named as ignored', () => {
  const line = doctor(repo(), { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200' } });
  assert.match(line, /^auto-compact: on, no window set \(CLAUDE_CODE_AUTO_COMPACT_WINDOW=200 in the environment is not a size from 100000 to 1000000 tokens, so it is ignored\); /);
});

test('doctor: a percent override says it lowers the trigger and drops the default-window wording', () => {
  const line = doctor(repo(), { env: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '60' } });
  assert.match(line, /^auto-compact: on, no window set; CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=60 in the environment lowers the trigger to that percent of the window\n  next: /);
  assert.doesNotMatch(line, /it fires at the default window/);
  assert.match(doctor(repo(), { settings: { autoCompactWindow: 300000, env: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '60' } } }), /^auto-compact: on, window 300000 \(autoCompactWindow in user settings\); CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=60 from env in user settings lowers the trigger further$/);
});
