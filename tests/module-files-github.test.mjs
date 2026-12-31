// Tests for the vendored github module files under plugins/house/modules/
// (github/{scan-dist-secrets.mjs,cleanup-worktree.sh}, with the
// 25-secret-content and pr-checks templates that run the scanner).
//
// These are the literal files a consuming repo gets copied into
// scripts/house/** by `house render` (module.json's files[] entries) — they
// are tested here directly at their files/ source path, not through the
// render pipeline (that's tests/cli-house.test.mjs's job). One file per
// module; the helpers they share are in module-files-helpers.mjs.
//
// Every sandbox is a throwaway dir under the OS tmpdir. No network calls.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, copyFileSync, rmSync, readFileSync, symlinkSync, statSync, existsSync, renameSync, chmodSync } from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { ROOT, mktemp, makeRepoWithOrigin } from './module-files-helpers.mjs';
import { spawnCpuSync } from './spawn-cpu.mjs';

const SCAN_SECRETS = join(ROOT, 'plugins/house/modules/github/files/scan-dist-secrets.mjs');
const CLEANUP_SH = join(ROOT, 'plugins/house/modules/github/files/cleanup-worktree.sh');

// ===========================================================================
// github/scan-dist-secrets.mjs
// ===========================================================================

test('scan-dist-secrets: catches a planted real-looking token in a fixture dist/ (positive control)', () => {
  const dir = mktemp('house-scan-dist-');
  const distDir = join(dir, 'dist');
  mkdirSync(distDir, { recursive: true });
  writeFileSync(
    join(distDir, 'index.html'),
    '<html>sk-ant-api03-FAKE0000000000000000000000000000000000000000</html>',
  );
  const res = spawnSync(process.execPath, [
    SCAN_SECRETS,
    `--dist-dir=${distDir}`,
    `--vars-file=${join(dir, 'does-not-exist.vars')}`,
  ], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /LEAK/);
  assert.match(res.stderr, /sk-ant-/);
});

test('scan-dist-secrets: a clean dist/ passes (negative control)', () => {
  const dir = mktemp('house-scan-dist-');
  const distDir = join(dir, 'dist');
  mkdirSync(distDir, { recursive: true });
  writeFileSync(join(distDir, 'index.html'), '<html>hello, nothing secret here</html>');
  const res = spawnSync(process.execPath, [
    SCAN_SECRETS,
    `--dist-dir=${distDir}`,
    `--vars-file=${join(dir, 'does-not-exist.vars')}`,
  ], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /clean/);
});

// #932: a build that moved its output can leave the old directory behind, empty.
test('scan-dist-secrets: an existing --dist-dir that holds no files fails instead of passing as clean (#932)', () => {
  const dir = mktemp('house-scan-dist-');
  const empty = join(dir, 'dist');
  mkdirSync(empty);
  const emptyTree = join(dir, 'public');
  mkdirSync(join(emptyTree, 'assets'), { recursive: true });
  for (const distDir of [empty, emptyTree]) {
    const res = spawnSync(process.execPath, [
      SCAN_SECRETS,
      `--dist-dir=${distDir}`,
      `--vars-file=${join(dir, 'does-not-exist.vars')}`,
    ], { encoding: 'utf8' });
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(res.stderr, /holds no files.*--dist-dir/);
    assert.doesNotMatch(res.stdout, /clean/);
  }
});

test('scan-dist-secrets: --patterns extends detection with a project-specific marker', () => {
  const dir = mktemp('house-scan-dist-');
  const distDir = join(dir, 'dist');
  mkdirSync(distDir, { recursive: true });
  writeFileSync(join(distDir, 'index.html'), '<html>zz_project_specific_marker_value</html>');
  const patternsFile = join(dir, 'patterns.json');
  writeFileSync(patternsFile, JSON.stringify(['zz_project_specific_marker_value']));
  const res = spawnSync(process.execPath, [
    SCAN_SECRETS,
    `--dist-dir=${distDir}`,
    `--vars-file=${join(dir, 'does-not-exist.vars')}`,
    `--patterns=${patternsFile}`,
  ], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /LEAK/);
});

// ---------------------------------------------------------------------------
// scan-dist-secrets --staged / --history (#402)
//
// Token-shaped strings are built from parts so this file never holds a
// literal that push protection or the scanner itself would flag.
// ---------------------------------------------------------------------------

const pgUrl = (password, host, scheme = 'postgresql') => scheme + '://' + 'app_user:' + password + '@' + host + '/main';
const PG_PASSWORD = 'Zz9made' + 'upPassw0rd';

const SECRET_CANARIES = {
  'aws-access-key-id': ['AK' + 'IA' + 'ZZTESTKEY0000000'],
  'github-token': ['gh' + 'p_' + 'a'.repeat(36), 'gh' + 'o_' + 'a'.repeat(36), 'gh' + 'u_' + 'a'.repeat(36),
    'gh' + 's_' + 'a'.repeat(36), 'gh' + 'r_' + 'a'.repeat(36), 'github' + '_pat_' + 'b'.repeat(70)],
  'slack-token': ['xo' + 'xb-' + '123456789012-1234567890123-abcdefghijklmnopqrstuvwx',
    'xo' + 'xp-' + '1234567890-1234567890-1234567890-0123456789abcdef0123456789abcdef',
    'xo' + 'xs-' + '123456789012-123456789012-123456789012-0123456789abcdef0123456789abcdef', // legacy
    'xo' + 'xa-2-' + '123456789012-1234567890123-0123456789abcdef0123456789abcdef',
    'xo' + 'xe.xo' + 'xp-1-' + 'A1'.repeat(30)],
  'stripe-live-key': ['sk' + '_live_' + 'a1'.repeat(12)],
  'google-api-key': ['AI' + 'za' + 'A'.repeat(35)],
  'private-key-header': ['-----BEGIN ' + 'RSA PRIVATE' + ' KEY-----', '-----BEGIN ' + 'OPENSSH PRIVATE' + ' KEY-----'],
  'anthropic-key': ['sk-' + 'ant-' + 'api03-' + 'x'.repeat(40)],
  'openai-key': ['sk-' + 'proj-' + 'y'.repeat(40)],
  'postgres-url-password': [
    pgUrl('npg_' + 'Ab3'.repeat(4), 'ep-made-up-000000.us-east-2.aws.neon.tech'),
    pgUrl(PG_PASSWORD, 'ep-made-up-000000-pooler.us-east-2.aws.neon.tech:6543', 'postgres'),
  ],
};

// One-character-short or wrong-prefix lookalikes: the rules anchor on prefix and length.
const SECRET_NEAR_MISSES = [
  'AK' + 'IA' + 'ZZTESTKEY000000', // 15 after the prefix
  'gh' + 'p_' + 'a'.repeat(35),
  'gh' + 'x_' + 'a'.repeat(36),
  'xo' + 'xb-' + '123-456',
  'xo' + 'xb-' + 'header-nav-item-primary-link-active-state', // CSS-like class, no digit groups
  'xo' + 'xb-' + '1234-placeholder',
  'xo' + 'xb-' + '0000-0000-XXXXXXXXXX',
  'sk' + '_live_' + 'short',
  'sk' + '_test_' + 'a1'.repeat(12),
  'AI' + 'za' + 'A'.repeat(34),
  '-----BEGIN ' + 'PUBLIC' + ' KEY-----',
  'sk-' + 'ant-' + 'api03-' + 'x'.repeat(10),
  'sk-' + 'proj-' + 'y'.repeat(10),
  'AK' + 'IA' + 'IOSFODNN7EXAMPLE', // AWS's documented example key
];

const GIT_TEST_ENV = (() => {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  for (const k of Object.keys(env)) if (k.startsWith('GIT_') && !['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'].includes(k)) delete env[k];
  return env;
})();

function gitIn(dir, ...args) {
  return execFileSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8', env: GIT_TEST_ENV });
}

function newScanRepo() {
  const dir = mktemp('house-scan-git-');
  gitIn(dir, 'init', '-q');
  return dir;
}

function scanGitMode(dir, ...args) {
  return spawnSync(process.execPath, [SCAN_SECRETS, ...args, `--repo=${dir}`], { encoding: 'utf8', env: GIT_TEST_ENV });
}

test('scan-dist-secrets: --self-test covers every rule, --staged, --history, --rev and the allowlist', () => {
  const res = spawnSync(process.execPath, [SCAN_SECRETS, '--self-test'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /self-test OK/);
  assert.match(res.stdout, /9 rules, --staged, --history, --rev, allowlist/);
});

for (const [rule, values] of Object.entries(SECRET_CANARIES)) {
  test(`scan-dist-secrets --staged: rule ${rule} fires on a staged canary and names the file, never the value (positive control)`, () => {
    for (const value of values) {
      const dir = newScanRepo();
      writeFileSync(join(dir, 'notes.txt'), `token = ${value}\n`);
      gitIn(dir, 'add', 'notes.txt');
      const res = scanGitMode(dir, '--staged');
      assert.equal(res.status, 1, res.stderr);
      assert.match(res.stderr, new RegExp(`notes\\.txt.*matches "${rule}"`));
      assert.ok(!res.stderr.includes(value) && !res.stdout.includes(value), 'the value must never be printed');
    }
  });
}

test('scan-dist-secrets --staged: clean content and near-miss lookalikes pass (negative control)', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'a.txt'), 'plain prose\n' + SECRET_NEAR_MISSES.join('\n') + '\n');
  gitIn(dir, 'add', 'a.txt');
  const res = scanGitMode(dir, '--staged');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /clean/);
});

test('scan-dist-secrets: a database address with its password is caught in both git modes, and never printed (#1073)', () => {
  for (const value of SECRET_CANARIES['postgres-url-password']) {
    const dir = newScanRepo();
    writeFileSync(join(dir, 'conn.txt'), `DATABASE_URL=${value}\n`);
    gitIn(dir, 'add', 'conn.txt');
    const staged = scanGitMode(dir, '--staged');
    gitIn(dir, 'commit', '-q', '-m', 'plant');
    for (const res of [staged, scanGitMode(dir, '--history')]) {
      assert.equal(res.status, 1, res.stdout);
      assert.match(res.stderr, /conn\.txt.*matches "postgres-url-password"/);
      const out = res.stdout + res.stderr;
      assert.ok(!out.includes(value) && !out.includes(value.split(/[:@]/)[2]), 'the value must never be printed');
    }
  }
});

test('scan-dist-secrets: a database address that is a placeholder, local or without a password passes both git modes (#1073)', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'ok.txt'), [
    'postgres' + '://' + 'user:pass@host/db',
    pgUrl(PG_PASSWORD, 'db.example.com'),
    pgUrl(PG_PASSWORD, 'db.example.org:5432'),
    pgUrl(PG_PASSWORD, 'db.internal.test'),
    pgUrl(PG_PASSWORD, 'db.invalid'),
    pgUrl(PG_PASSWORD, 'localhost:5432'),
    pgUrl('${DATABASE_PASSWORD_1}', 'db.made-up.neon.tech'),
    pgUrl('<password-123456>', 'db.made-up.neon.tech'),
    pgUrl('{{password-123456}}', 'db.made-up.neon.tech'),
    pgUrl('Zz9short_pw', 'db.made-up.neon.tech'), // 11 characters
    pgUrl('NoDigitsInThisPassword', 'db.made-up.neon.tech'),
    pgUrl('123456789012345', 'db.made-up.neon.tech'),
    'postgres' + '://' + 'app_user@db.made-up.neon.tech/main',
    'postgres' + '://' + 'db.made-up.neon.tech:5432/main',
  ].join('\n') + '\n');
  gitIn(dir, 'add', 'ok.txt');
  const staged = scanGitMode(dir, '--staged');
  gitIn(dir, 'commit', '-q', '-m', 'placeholders');
  for (const res of [staged, scanGitMode(dir, '--history')]) {
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /clean/);
  }
});

test('scan-dist-secrets --staged: catches an IP, underscore or test.com host, a $ inside the password, no user and a +driver scheme (#1073)', () => {
  const shapes = {
    'a $ inside the password': pgUrl('Abcd$ef12345', 'db.made-up.neon.tech'),
    'an IPv4 host': pgUrl(PG_PASSWORD, '10.20.30.40:5432'),
    'a host under test.com': pgUrl(PG_PASSWORD, 'db.test.com'),
    'a host under test.net': pgUrl(PG_PASSWORD, 'db.test.net'),
    'a host under test.org': pgUrl(PG_PASSWORD, 'db.test.org'),
    'a host with an underscore': pgUrl(PG_PASSWORD, 'db_primary.made-up.internal'),
    'a host that only starts like a reserved one': pgUrl(PG_PASSWORD, 'db.example.community.io'),
    'an empty user': 'postgres' + '://:' + PG_PASSWORD + '@db.made-up.neon.tech/main',
    'a +driver scheme': pgUrl(PG_PASSWORD, 'db.made-up.neon.tech', 'postgresql+psycopg2'),
  };
  const dir = newScanRepo();
  const files = Object.keys(shapes).map((what, i) => [what, `shape${i}.txt`]);
  for (const [what, file] of files) writeFileSync(join(dir, file), shapes[what] + '\n');
  gitIn(dir, 'add', '-A');
  const res = scanGitMode(dir, '--staged');
  assert.deepEqual(files.filter(([, file]) => !res.stderr.includes(`${file} matches "postgres-url-password"`)).map(([what]) => what), []);
});

test('scan-dist-secrets --staged: passes reserved hosts in any case and encoded or %-format placeholders (#1073)', () => {
  const shapes = {
    'a capital in example.com': pgUrl(PG_PASSWORD, 'db.Example.com'),
    'a trailing dot': pgUrl(PG_PASSWORD, 'db.example.com.'),
    'an encoded placeholder': pgUrl('%3Cpassword-123456%3E', 'db.made-up.neon.tech'),
    'a %-format placeholder': pgUrl('%(DB_PASSWORD_1)s', 'db.made-up.neon.tech'),
    'host.docker.internal': pgUrl(PG_PASSWORD, 'host.docker.internal:5432'),
    'a loopback address': pgUrl(PG_PASSWORD, '127.0.1.1:5432'),
    'the any address': pgUrl(PG_PASSWORD, '0.0.0.0:5432'),
    'a .LocalHost name': pgUrl(PG_PASSWORD, 'db.LocalHost'),
  };
  const dir = newScanRepo();
  const files = Object.keys(shapes).map((what, i) => [what, `shape${i}.txt`]);
  for (const [what, file] of files) writeFileSync(join(dir, file), shapes[what] + '\n');
  gitIn(dir, 'add', '-A');
  const res = scanGitMode(dir, '--staged');
  assert.deepEqual(files.filter(([, file]) => res.stderr.includes(`${file} matches`)).map(([what]) => what), []);
  assert.equal(res.status, 0, res.stderr);
});

test('scan-dist-secrets --staged: a megabyte of address-like text with no password scans in under 5 s of CPU (#1073)', () => {
  const dir = newScanRepo();
  const units = { 'list.txt': 'postgres' + '://a:b1,', 'urls.json': '"postgres' + '://localhost:5432?sslmode=require",' };
  for (const [file, unit] of Object.entries(units)) writeFileSync(join(dir, file), unit.repeat(Math.ceil(1_000_000 / unit.length)));
  gitIn(dir, 'add', '-A');
  const res = spawnCpuSync(process.execPath, [SCAN_SECRETS, '--staged', `--repo=${dir}`], { encoding: 'utf8', env: GIT_TEST_ENV });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.cpuMs < 5000, `--staged used ${res.cpuMs} ms of CPU`);
});

test('scan-dist-secrets --staged: reads the index, not the working tree', () => {
  const dir = newScanRepo();
  const secret = SECRET_CANARIES['github-token'][0];
  writeFileSync(join(dir, 'a.txt'), secret + '\n');
  gitIn(dir, 'add', 'a.txt');
  writeFileSync(join(dir, 'a.txt'), 'scrubbed after staging\n');
  assert.equal(scanGitMode(dir, '--staged').status, 1, 'staged secret still hits though the file on disk is clean');

  const dir2 = newScanRepo();
  writeFileSync(join(dir2, 'a.txt'), 'clean\n');
  gitIn(dir2, 'add', 'a.txt');
  writeFileSync(join(dir2, 'a.txt'), secret + '\n'); // unstaged edit: not part of this commit
  assert.equal(scanGitMode(dir2, '--staged').status, 0);
});

test('scan-dist-secrets --staged: skips a binary blob that holds a canary shape', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'b.bin'), Buffer.concat([Buffer.from([0, 1, 2, 0]), Buffer.from(SECRET_CANARIES['openai-key'][0])]));
  gitIn(dir, 'add', 'b.bin');
  const res = scanGitMode(dir, '--staged');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /skipped 1 binary/);
});

test('scan-dist-secrets --staged: a vars-file value pasted into a staged file is caught by name', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, '.dev.vars'), 'MY_API_TOKEN=zz_vars_value_0123456789\n');
  writeFileSync(join(dir, 'config.js'), 'const t = "zz_vars_value_0123456789";\n');
  gitIn(dir, 'add', 'config.js');
  const res = scanGitMode(dir, '--staged');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /config\.js.*matches "MY_API_TOKEN"/);
});

test('scan-dist-secrets: a hit on a vars-file value says which file held it, in both git modes, and no other hit does (#1083)', () => {
  const value = 'zz_vars_value_0123456789';
  const vars = join(mktemp('house-vars-'), 'main.dev.vars');
  writeFileSync(vars, `MY_API_TOKEN=${value}\n`);
  const dir = newScanRepo();
  writeFileSync(join(dir, 'config.js'), `const t = "${value}";\n`);
  gitIn(dir, 'add', 'config.js');
  const run = (mode) => scanGitMode(dir, mode, `--vars-file=${vars}`);
  const staged = run('--staged');
  gitIn(dir, 'commit', '-q', '-m', 'add');
  for (const res of [staged, run('--history')]) {
    assert.equal(res.status, 1, res.stderr);
    assert.ok(res.stderr.includes(`"MY_API_TOKEN" is a value from ${vars}`), res.stderr);
    assert.match(res.stderr, /CI and a worktree do not have[^]*rotate[^]*public[^]*\.house\/secret-allow/);
    assert.ok(!res.stderr.includes(value) && !res.stdout.includes(value), 'the value must never be printed');
  }

  writeFileSync(join(dir, 'config.js'), `const t = "${SECRET_CANARIES['github-token'][0]}";\n`);
  writeFileSync(join(dir, 'other.js'), 'zz_pattern_value_0123456789\n');
  writeFileSync(join(dir, 'patterns.json'), '["zz_pattern_value_0123456789"]');
  gitIn(dir, 'add', 'config.js', 'other.js');
  const others = scanGitMode(dir, '--staged', `--vars-file=${vars}`, `--patterns=${join(dir, 'patterns.json')}`);
  assert.equal(others.status, 1, others.stderr);
  assert.match(others.stderr, /"github-token"[^]*"pattern#0"|"pattern#0"[^]*"github-token"/);
  assert.doesNotMatch(others.stderr, /is a value from/);

  // A name a pattern also holds cannot be traced to the vars file.
  writeFileSync(join(dir, 'patterns.json'), '[{"name":"MY_API_TOKEN","value":"zz_pattern_value_0123456789"}]');
  const shared = scanGitMode(dir, '--staged', `--vars-file=${vars}`, `--patterns=${join(dir, 'patterns.json')}`);
  assert.match(shared.stderr, /other\.js.*matches "MY_API_TOKEN"/);
  assert.doesNotMatch(shared.stderr, /is a value from/);

  // Nor can the name of a built-in rule.
  writeFileSync(vars, 'github-token=zz_unrelated_0123456789\n');
  const builtIn = scanGitMode(dir, '--staged', `--vars-file=${vars}`);
  assert.match(builtIn.stderr, /config\.js.*matches "github-token"/);
  assert.doesNotMatch(builtIn.stderr, /is a value from/);
});

test('scan-dist-secrets --staged: 200 small staged files scan in under 2 s of CPU', () => {
  const dir = newScanRepo();
  for (let i = 0; i < 200; i++) writeFileSync(join(dir, `f${i}.txt`), `file ${i}\nconst x = ${i};\n`);
  gitIn(dir, 'add', '-A');
  // CPU time, not wall (#422): `npm run verify` runs suites side by side, and on
  // a loaded machine a scan that needs a few hundred ms of CPU waits past a
  // wall bound with nothing wrong. What this guards, a git spawn per blob
  // instead of one `cat-file --batch` stream, is CPU the scan and its git
  // children burn, so it moves this bound as much as a wall one.
  const res = spawnCpuSync(process.execPath, [SCAN_SECRETS, '--staged', `--repo=${dir}`], { encoding: 'utf8', env: GIT_TEST_ENV });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /200 blob/);
  assert.ok(res.cpuMs < 2000, `--staged over 200 files used ${res.cpuMs} ms of CPU`);
});

test('scan-dist-secrets --history: finds a secret committed and then deleted, with its commit and path (positive control)', () => {
  const dir = newScanRepo();
  const secret = SECRET_CANARIES['stripe-live-key'][0];
  writeFileSync(join(dir, 'app.js'), `const k = "${secret}";\n`);
  gitIn(dir, 'add', 'app.js');
  gitIn(dir, 'commit', '-q', '-m', 'add key');
  const sha = gitIn(dir, 'rev-parse', 'HEAD').trim();
  rmSync(join(dir, 'app.js'));
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'remove key');
  const res = scanGitMode(dir, '--history');
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, new RegExp(`app\\.js \\(oldest commit ${sha.slice(0, 12)}\\) matches "stripe-live-key"`));
  assert.ok(!res.stderr.includes(secret));
});

test('scan-dist-secrets --history: finds a secret that exists only on a side branch', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'a.txt'), 'base\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'base');
  gitIn(dir, 'checkout', '-q', '-b', 'side');
  writeFileSync(join(dir, 'side.txt'), SECRET_CANARIES['aws-access-key-id'][0] + '\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'side');
  gitIn(dir, 'checkout', '-q', '-');
  const res = scanGitMode(dir, '--history');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /side\.txt.*matches "aws-access-key-id"/);
});

// #431: CI judges the history the checked-out commit carries, not every branch
// the clone fetched. A fixture one open PR moves to a new path (waived only on
// that PR's branch) must not fail the scan on every other PR.
function repoWithMovedFixtureOnOtherBranch() {
  const dir = newScanRepo();
  const secret = SECRET_CANARIES['github-token'][0];
  mkdirSync(join(dir, '.house'));
  mkdirSync(join(dir, 'fixtures'));
  writeFileSync(join(dir, 'fixtures', 'old.txt'), secret + '\n');
  writeFileSync(join(dir, '.house', 'secret-allow'), 'fixtures/old.txt github-token  # planted fixture\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'base');
  gitIn(dir, 'checkout', '-q', '-b', 'other-pr');
  gitIn(dir, 'mv', 'fixtures/old.txt', 'fixtures/new.txt');
  writeFileSync(join(dir, '.house', 'secret-allow'), 'fixtures/new.txt github-token  # planted fixture, moved\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'move the fixture');
  gitIn(dir, 'checkout', '-q', '-');
  return dir;
}

test('scan-dist-secrets --history --rev=HEAD: a blob only another branch holds, at a path only that branch waives, is not judged (negative control)', () => {
  const dir = repoWithMovedFixtureOnOtherBranch();
  const all = scanGitMode(dir, '--history');
  assert.equal(all.status, 1, 'without --rev every ref is read, so the other branch fails this checkout');
  assert.match(all.stderr, /fixtures\/new\.txt.*matches "github-token"/);
  const res = scanGitMode(dir, '--history', '--rev=HEAD');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /clean — history/);
  assert.match(res.stdout, /waived fixtures\/old\.txt github-token/);
});

test('scan-dist-secrets --history --rev=HEAD: a secret reachable from HEAD still fails, even when later deleted, and a side branch merged into HEAD counts (positive control)', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'a.txt'), 'base\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'base');
  gitIn(dir, 'checkout', '-q', '-b', 'side');
  writeFileSync(join(dir, 'side.txt'), SECRET_CANARIES['aws-access-key-id'][0] + '\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'side');
  gitIn(dir, 'checkout', '-q', '-');
  assert.equal(scanGitMode(dir, '--history', '--rev=HEAD').status, 0, 'not merged yet, so not carried');
  gitIn(dir, 'merge', '-q', '--no-ff', '-m', 'merge side', 'side');
  writeFileSync(join(dir, 'gone.txt'), SECRET_CANARIES['stripe-live-key'][0] + '\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'add');
  rmSync(join(dir, 'gone.txt'));
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'remove');
  const res = scanGitMode(dir, '--history', '--rev=HEAD');
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /side\.txt.*matches "aws-access-key-id"/);
  assert.match(res.stderr, /gone\.txt.*matches "stripe-live-key"/);
});

test('scan-dist-secrets --history --rev: an unknown rev or an option-shaped one is an error, and --rev needs --history', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'a.txt'), 'base\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'base');
  const unknown = scanGitMode(dir, '--history', '--rev=no-such-ref');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /ERROR/);
  const option = scanGitMode(dir, '--history', '--rev=--all');
  assert.equal(option.status, 2);
  assert.match(option.stderr, /--rev/);
  const staged = scanGitMode(dir, '--staged', '--rev=HEAD');
  assert.equal(staged.status, 2);
  assert.match(staged.stderr, /--rev/);
});

test('scan-dist-secrets --history --rev: a root file named HEAD does not make the rev ambiguous', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'HEAD'), 'not a ref\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'a file named HEAD');
  const res = scanGitMode(dir, '--history', '--rev=HEAD');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /clean — history/);
});

test('scan-dist-secrets --history --rev: an exclusion (^HEAD) or a repeated --rev is refused, never read as a clean scan of nothing', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'a.txt'), SECRET_CANARIES['github-token'][0] + '\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'a secret');
  const negated = scanGitMode(dir, '--history', '--rev=^HEAD');
  assert.equal(negated.status, 2, negated.stdout);
  assert.match(negated.stderr, /--rev/);
  const twice = scanGitMode(dir, '--history', '--rev=HEAD', '--rev=HEAD');
  assert.equal(twice.status, 2, twice.stdout);
  assert.match(twice.stderr, /--rev.*once/);
});

test('scan-dist-secrets --history: a clean history passes (negative control)', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'a.txt'), SECRET_NEAR_MISSES.join('\n') + '\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'one');
  const res = scanGitMode(dir, '--history');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /clean — history/);
});

test('scan-dist-secrets --history: an empty repo passes, and a shallow clone is refused (fail closed)', () => {
  assert.equal(scanGitMode(newScanRepo(), '--history').status, 0);

  const src = newScanRepo();
  for (const n of ['one', 'two']) {
    writeFileSync(join(src, `${n}.txt`), n + '\n');
    gitIn(src, 'add', '-A');
    gitIn(src, 'commit', '-q', '-m', n);
  }
  const shallow = join(mktemp('house-scan-shallow-'), 'clone');
  execFileSync('git', ['clone', '-q', '--depth', '1', `file://${src}`, shallow], { env: GIT_TEST_ENV });
  const res = scanGitMode(shallow, '--history');
  assert.equal(res.status, 2);
  assert.match(res.stderr, /shallow clone/);
});

test('scan-dist-secrets: outside a repository the git modes error out rather than pass', () => {
  const dir = mktemp('house-scan-norepo-');
  for (const mode of ['--staged', '--history']) {
    const res = spawnSync(process.execPath, [SCAN_SECRETS, mode], { encoding: 'utf8', cwd: dir, env: { ...GIT_TEST_ENV, GIT_CEILING_DIRECTORIES: dirname(dir) } });
    assert.equal(res.status, 2, mode);
    assert.match(res.stderr, /ERROR/);
  }
});

test('scan-dist-secrets: .house/secret-allow waives one path and rule, not another', () => {
  const dir = newScanRepo();
  const key = SECRET_CANARIES['github-token'][0];
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs', 'example.md'), key + '\n');
  writeFileSync(join(dir, 'src.js'), key + '\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'two files');

  mkdirSync(join(dir, '.house'));
  writeFileSync(join(dir, '.house', 'secret-allow'), '# docs show a fake token on purpose\ndocs/** github-token  # example in the docs\n');
  const res = scanGitMode(dir, '--history');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /src\.js/);
  assert.ok(!res.stderr.includes('example.md'), 'the waived path is not reported');

  writeFileSync(join(dir, '.house', 'secret-allow'), 'docs/** openai-key  # wrong rule\nsrc.js github-token  # reason\n');
  const wrong = scanGitMode(dir, '--history');
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /example\.md/, 'a waiver for another rule does not hide this one');
  assert.ok(!wrong.stderr.includes('src.js'));

  writeFileSync(join(dir, '.house', 'secret-allow'), 'docs/** github-token  # reason\nsrc.js github-token  # reason\n');
  assert.equal(scanGitMode(dir, '--history').status, 0);
});

test('scan-dist-secrets: a malformed allowlist line is an error, not a silent waiver', () => {
  const dir = newScanRepo();
  mkdirSync(join(dir, '.house'));
  writeFileSync(join(dir, '.house', 'secret-allow'), 'docs/**\n');
  const res = scanGitMode(dir, '--history');
  assert.equal(res.status, 2);
  assert.match(res.stderr, /secret-allow:1/);
  writeFileSync(join(dir, '.house', 'secret-allow'), '# ok\n*.md github-token extra\n');
  const three = scanGitMode(dir, '--history');
  assert.equal(three.status, 2);
  assert.match(three.stderr, /secret-allow:2/);
});

// ---- rework after the independent refuter (#402) ----

function commitAt(dir, msg, date) {
  return execFileSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false',
    '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', msg], { env: { ...GIT_TEST_ENV, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } });
}

test('scan-dist-secrets --staged: a symlink replaced by a file holding a key is scanned (type change)', () => {
  const dir = newScanRepo();
  symlinkSync('target.txt', join(dir, 'link'));
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'link');
  rmSync(join(dir, 'link'));
  writeFileSync(join(dir, 'link'), SECRET_CANARIES['github-token'][0] + '\n');
  gitIn(dir, 'add', '-A');
  const res = scanGitMode(dir, '--staged');
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /link.*matches "github-token"/);
});

test('scan-dist-secrets --history: a key only in the root commit is found even with log.showRoot=false', () => {
  const dir = newScanRepo();
  gitIn(dir, 'config', 'log.showRoot', 'false');
  writeFileSync(join(dir, 'root.txt'), SECRET_CANARIES['openai-key'][0] + '\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'root');
  writeFileSync(join(dir, 'other.txt'), 'x\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'second');
  const res = scanGitMode(dir, '--history');
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /root\.txt.*matches "openai-key"/);
});

test('scan-dist-secrets --history: a blob a tag points at directly is scanned, lightweight and annotated', () => {
  for (const annotated of [false, true]) {
    const dir = newScanRepo();
    writeFileSync(join(dir, 'a.txt'), 'base\n');
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-q', '-m', 'base');
    writeFileSync(join(dir, 'loose.txt'), SECRET_CANARIES['google-api-key'][0] + '\n');
    const oid = gitIn(dir, 'hash-object', '-w', 'loose.txt').trim();
    rmSync(join(dir, 'loose.txt'));
    gitIn(dir, 'tag', ...(annotated ? ['-a', '-m', 'm'] : []), 'blobtag', oid);
    const res = scanGitMode(dir, '--history');
    assert.equal(res.status, 1, `annotated=${annotated}: ${res.stderr}`);
    assert.match(res.stderr, /refs\/tags\/blobtag.*matches "google-api-key"/);
  }
});

test('scan-dist-secrets --history: "oldest commit" is the earliest by commit date, not the last one listed', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'k.txt'), SECRET_CANARIES['stripe-live-key'][0] + ' one\n');
  gitIn(dir, 'add', '-A');
  commitAt(dir, 'first made, dated later', '2030-01-01T00:00:00Z');
  const later = gitIn(dir, 'rev-parse', 'HEAD').trim();
  writeFileSync(join(dir, 'k.txt'), SECRET_CANARIES['stripe-live-key'][0] + ' two\n');
  gitIn(dir, 'add', '-A');
  commitAt(dir, 'second made, dated earlier', '2020-01-01T00:00:00Z');
  const earlier = gitIn(dir, 'rev-parse', 'HEAD').trim();
  const res = scanGitMode(dir, '--history');
  assert.equal(res.status, 1);
  assert.match(res.stderr, new RegExp(`oldest commit ${earlier.slice(0, 12)}, and 1 later`));
  assert.ok(!res.stderr.includes(later.slice(0, 12)));
});

test('scan-dist-secrets: a key glued after a word character or underscore is still caught', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'env.txt'), 'GITHUB_TOKEN_' + SECRET_CANARIES['github-token'][0] + '\nfoo_' + SECRET_CANARIES['aws-access-key-id'][0] + '\n');
  gitIn(dir, 'add', '-A');
  const res = scanGitMode(dir, '--staged');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /"github-token"/);
  assert.match(res.stderr, /"aws-access-key-id"/);
});

test('scan-dist-secrets: the git modes skip plain-word and bare-number vars values and hostnames, keep the rest', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, '.dev.vars'), [
    'ENVIRONMENT=development', 'PORT_NUMBER=1234567890', 'DB_URL=postgres://user:Zz9pass_word1@localhost-db-host:5432/app', 'SECRET_THING=zz_vars_value_0123456789', '',
  ].join('\n'));
  writeFileSync(join(dir, 'ok.txt'), 'development 1234567890 localhost-db-host\n');
  gitIn(dir, 'add', 'ok.txt');
  const ok = scanGitMode(dir, '--staged');
  assert.equal(ok.status, 0, ok.stderr);

  writeFileSync(join(dir, 'pw.txt'), 'Zz9pass_word1\n');
  gitIn(dir, 'add', 'pw.txt');
  const pw = scanGitMode(dir, '--staged');
  assert.equal(pw.status, 1);
  assert.match(pw.stderr, /pw\.txt.*matches "DB_URL:password"/);
});

test('scan-dist-secrets: a key after URL-encoding or a literal \\n, \\r or \\t escape is still caught', () => {
  const key = SECRET_CANARIES['github-token'][0];
  for (const lead of ['token%3D', 'a%0A', 'line\\n', 'line\\r', 'line\\t']) {
    const dir = newScanRepo();
    writeFileSync(join(dir, 'blob.txt'), lead + key + '\n');
    gitIn(dir, 'add', '-A');
    const res = scanGitMode(dir, '--staged');
    assert.equal(res.status, 1, `lead ${lead}: ${res.stderr}`);
    assert.match(res.stderr, /"github-token"/);
  }
  const dir = newScanRepo(); // negative control: a plain letter before the prefix is still a longer word
  writeFileSync(join(dir, 'blob.txt'), 'xyz' + key + ' and 3D' + key + '\n');
  gitIn(dir, 'add', '-A');
  assert.equal(scanGitMode(dir, '--staged').status, 0);
});

test('scan-dist-secrets: the git modes skip a URL with no password and a lowercase-words value, keep a URL password', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, '.dev.vars'), [
    'API=http://localhost:8787', 'REGION=production-us', 'MODE=very_long_mode_name', 'DB=postgres://u:Qq7password_x9@dbhost.internal/app', '',
  ].join('\n'));
  writeFileSync(join(dir, 'README.md'), 'Run at http://localhost:8787 in production-us with very_long_mode_name\n');
  gitIn(dir, 'add', 'README.md');
  const ok = scanGitMode(dir, '--staged');
  assert.equal(ok.status, 0, ok.stderr);

  writeFileSync(join(dir, 'conn.txt'), 'Qq7password_x9\n');
  gitIn(dir, 'add', 'conn.txt');
  const pw = scanGitMode(dir, '--staged');
  assert.equal(pw.status, 1);
  assert.match(pw.stderr, /conn\.txt.*matches "DB:password"/);
});

test('scan-dist-secrets: an allowlist line with no reason is an error naming the line', () => {
  const dir = newScanRepo();
  mkdirSync(join(dir, '.house'));
  writeFileSync(join(dir, '.house', 'secret-allow'), '# header\ndocs/** github-token\n');
  const res = scanGitMode(dir, '--history');
  assert.equal(res.status, 2);
  assert.match(res.stderr, /secret-allow:2.*reason/);
});

test('scan-dist-secrets: each applied waiver prints its path, rule and reason', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'fixture.md'), SECRET_CANARIES['github-token'][0] + '\n');
  mkdirSync(join(dir, '.house'));
  writeFileSync(join(dir, '.house', 'secret-allow'), 'fixture.md github-token  # documented fake\n');
  gitIn(dir, 'add', '-A');
  const res = scanGitMode(dir, '--staged');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /waived fixture\.md github-token: documented fake/);
});

test('scan-dist-secrets --staged: reads the allowlist from the index, so an unstaged waiver waives nothing', () => {
  const dir = newScanRepo();
  writeFileSync(join(dir, 'fixture.md'), SECRET_CANARIES['github-token'][0] + '\n');
  gitIn(dir, 'add', 'fixture.md');
  mkdirSync(join(dir, '.house'));
  writeFileSync(join(dir, '.house', 'secret-allow'), 'fixture.md github-token  # local only\n');
  assert.equal(scanGitMode(dir, '--staged').status, 1, 'working-tree-only waiver is ignored');
  gitIn(dir, 'add', '.house/secret-allow');
  assert.equal(scanGitMode(dir, '--staged').status, 0, 'once staged it applies');
});

test('scan-dist-secrets: a pattern hit is named pattern#N or by its object name, never by its value (all modes)', () => {
  const dir = mktemp('house-scan-pat-');
  mkdirSync(join(dir, 'dist'));
  const plain = 'zz_plain_pattern_value_111';
  const named = 'zz_named_pattern_value_222';
  const fromEnv = 'zz_env_pattern_value_333';
  writeFileSync(join(dir, 'dist', 'a.html'), `${plain} ${named} ${fromEnv}`);
  writeFileSync(join(dir, 'patterns.json'), JSON.stringify([plain, { name: 'MY_NAMED', value: named }]));
  const res = spawnSync(process.execPath, [SCAN_SECRETS, `--dist-dir=${join(dir, 'dist')}`, `--vars-file=${join(dir, 'none')}`,
    `--patterns=${join(dir, 'patterns.json')}`], { encoding: 'utf8', env: { ...process.env, SCAN_DIST_SECRETS_PATTERNS: fromEnv } });
  assert.equal(res.status, 1);
  for (const v of [plain, named, fromEnv]) assert.ok(!res.stderr.includes(v) && !res.stdout.includes(v), 'value leaked');
  assert.match(res.stderr, /marker "pattern#0"/);

  const repo = newScanRepo();
  writeFileSync(join(repo, 'f.txt'), `${named} ${fromEnv}\n`);
  gitIn(repo, 'add', '-A');
  const staged = spawnSync(process.execPath, [SCAN_SECRETS, '--staged', `--repo=${repo}`, `--patterns=${join(dir, 'patterns.json')}`],
    { encoding: 'utf8', env: { ...GIT_TEST_ENV, SCAN_DIST_SECRETS_PATTERNS: fromEnv } });
  assert.equal(staged.status, 1);
  assert.match(staged.stderr, /"MY_NAMED"/);
  assert.match(staged.stderr, /"pattern#2"/);
  for (const v of [plain, named, fromEnv]) assert.ok(!staged.stderr.includes(v), 'value leaked');
});

test('scan-dist-secrets: dist mode is unchanged by the git modes (sk-ant- literal still trips)', () => {
  const dir = mktemp('house-scan-dist-');
  mkdirSync(join(dir, 'dist'));
  writeFileSync(join(dir, 'dist', 'a.html'), 'sk-' + 'ant-' + 'short');
  const res = spawnSync(process.execPath, [SCAN_SECRETS, `--dist-dir=${join(dir, 'dist')}`, `--vars-file=${join(dir, 'none')}`], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /marker "sk-ant-"/);
});

// ---- named key formats and errors in dist mode (#1004) ----

/**
 * A repo with the scanner vendored where render puts it, so .house/secret-allow
 * and waiver paths resolve from its root, and `files` written under it.
 */
function distRepo(files) {
  const dir = mktemp('house-scan-dist-');
  const script = join(dir, 'scripts', 'house', 'scan-dist-secrets.mjs');
  mkdirSync(dirname(script), { recursive: true });
  copyFileSync(SCAN_SECRETS, script);
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  return { dir, scan: () => spawnSync(process.execPath, [script], { encoding: 'utf8' }) };
}

const PEM_BODY = 'MIIE' + 'vQ'.repeat(30);

test('scan-dist-secrets: dist mode catches every named key format and never prints the value (#1004)', () => {
  for (const [rule, canaries] of Object.entries(SECRET_CANARIES)) {
    for (const canary of canaries) {
      const planted = rule === 'private-key-header' ? `${canary}\n${PEM_BODY}` : canary;
      const res = distRepo({ 'dist/js/app.js': `const k = "${planted}";` }).scan();
      assert.equal(res.status, 1, `${rule}: ${res.stdout}`);
      // The built-in sk-ant- and postgres markers sit inside these two and are checked first.
      if (!['anthropic-key', 'postgres-url-password'].includes(rule)) assert.match(res.stderr, new RegExp(`dist/js/app\\.js matches "${rule}"`));
      assert.ok(!(res.stdout + res.stderr).includes(canary), `${rule}: value leaked`);
    }
  }
});

test('scan-dist-secrets: dist mode passes near-miss lookalikes, and the clean line counts the rules (#1004)', () => {
  const lookalikes = SECRET_NEAR_MISSES.filter((s) => !s.startsWith('sk-' + 'ant-')); // the sk-ant- marker takes any length
  const res = distRepo({ 'dist/app.js': lookalikes.join('\n') }).scan();
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /clean — 1 file\(s\), 9 rule\(s\)/);
});

test('scan-dist-secrets: dist mode passes a bare private key header and catches one with key material after it (#1004)', () => {
  const header = SECRET_CANARIES['private-key-header'][0];
  const pkcs8 = '-----BEGIN ' + 'PRIVATE' + ' KEY-----';
  const bare = distRepo({ 'dist/jose.js': `if (pem.indexOf("${pkcs8}") !== 0) throw new TypeError('"pkcs8" must be PKCS#8 formatted string'); "${header}"` }).scan();
  assert.equal(bare.status, 0, bare.stderr);
  const far = distRepo({ 'dist/a.js': header + ' '.repeat(201) + PEM_BODY }).scan();
  assert.equal(far.status, 0, far.stderr);
  const bodies = {
    'a newline': `\n${PEM_BODY}`,
    'an escaped newline': `\\n${PEM_BODY}`,
    'a Proc-Type line': `\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,${'0F'.repeat(16)}\n\n${PEM_BODY}`,
    'the last allowed gap': ' '.repeat(200) + PEM_BODY,
  };
  for (const [what, body] of Object.entries(bodies)) {
    const res = distRepo({ 'dist/a.js': header + body }).scan();
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, /"private-key-header"/, what);
  }
});

test('scan-dist-secrets: dist mode applies a waiver, prints it, and still reads the later files and rules (#1004)', () => {
  const google = SECRET_CANARIES['google-api-key'][0];
  const github = SECRET_CANARIES['github-token'][0];
  const allow = 'dist/a/*.js google-api-key  # public browser key\n';
  const waived = distRepo({ '.house/secret-allow': allow, 'dist/a/map.js': google }).scan();
  assert.equal(waived.status, 0, waived.stderr);
  assert.match(waived.stdout, /waived dist\/a\/map\.js google-api-key: public browser key/);
  const cases = {
    'a later file': { 'dist/a/map.js': google, 'dist/b.js': github },
    'another rule in the waived file': { 'dist/a/map.js': `${google} ${github}` },
    'the waived rule at another path': { 'dist/b.js': google },
  };
  for (const [what, files] of Object.entries(cases)) {
    assert.equal(distRepo({ '.house/secret-allow': allow, ...files }).scan().status, 1, what);
  }
});

test('scan-dist-secrets: dist mode exits 2 on a bad allowlist line (#1004)', () => {
  const res = distRepo({ '.house/secret-allow': '# ok\ndist/** google-api-key\n', 'dist/a.js': 'fine' }).scan();
  assert.equal(res.status, 2, res.stdout);
  assert.match(res.stderr, /secret-allow:2.*reason/);
});

test('scan-dist-secrets: dist mode exits 2 on an entry it cannot read, naming it (#1004)', () => {
  const { dir, scan } = distRepo({ 'dist/a.js': 'fine' });
  symlinkSync(join(dir, 'gone'), join(dir, 'dist', 'dangling.js'));
  const res = scan();
  assert.equal(res.status, 2, res.stdout);
  assert.match(res.stderr, /ERROR.*dangling\.js/);
});

test('scan-dist-secrets: dist mode exits 2 on a file with no read permission, naming it (#1004)', { skip: process.getuid?.() === 0 ? 'root reads any file; the unprivileged CI jobs run this' : false }, () => {
  const { dir, scan } = distRepo({ 'dist/a.js': 'fine', 'dist/locked.js': 'fine' });
  chmodSync(join(dir, 'dist', 'locked.js'), 0o000);
  const res = scan();
  assert.equal(res.status, 2, res.stdout);
  assert.match(res.stderr, /ERROR.*cannot read .*locked\.js/);
  assert.doesNotMatch(res.stdout, /clean/);
});

test('scan-dist-secrets: a URL password is also matched decoded, and a malformed escape does not throw (#1004)', () => {
  const cases = { 'Zz9%40pass%21word': 'Zz9@pass!word', '50%off%21Zz9word': '50%off!Zz9word' };
  for (const [encoded, decoded] of Object.entries(cases)) {
    const vars = { '.dev.vars': `DB_URL=mysql://user:${encoded}@db.internal/app\n` };
    for (const [what, value] of Object.entries({ decoded, encoded })) {
      const res = distRepo({ ...vars, 'dist/a.js': `pw = "${value}"` }).scan();
      assert.equal(res.status, 1, `${what} ${value}`);
      assert.match(res.stderr, /marker "DB_URL:password"/, what);
    }
  }
  const dir = newScanRepo();
  writeFileSync(join(dir, '.dev.vars'), 'DB_URL=mysql://user:Zz9%40pass%21word@db.internal/app\n');
  writeFileSync(join(dir, 'pw.txt'), 'Zz9@pass!word\n');
  gitIn(dir, 'add', 'pw.txt');
  const staged = scanGitMode(dir, '--staged');
  assert.equal(staged.status, 1, staged.stdout);
  assert.match(staged.stderr, /pw\.txt matches "DB_URL:password"/);
});

// ---------------------------------------------------------------------------
// templates/pre-commit.d/25-secret-content and the pr-checks step (#402)
// ---------------------------------------------------------------------------

const SECRET_CONTENT_HOOK = join(ROOT, 'plugins/house/templates/pre-commit.d/25-secret-content');
const PR_CHECKS_TEMPLATE = join(ROOT, 'plugins/house/templates/pr-checks.yml');

function hookRepo({ withScanner }) {
  const dir = newScanRepo();
  mkdirSync(join(dir, '.git', 'hooks'), { recursive: true });
  copyFileSync(SECRET_CONTENT_HOOK, join(dir, '.git', 'hooks', 'pre-commit'));
  execFileSync('chmod', ['755', join(dir, '.git', 'hooks', 'pre-commit')]);
  if (withScanner) {
    mkdirSync(join(dir, 'scripts', 'house'), { recursive: true });
    copyFileSync(SCAN_SECRETS, join(dir, 'scripts', 'house', 'scan-dist-secrets.mjs'));
  }
  return dir;
}

// core.hooksPath=/dev/null in gitIn would disable the hook under test.
function commitWithHook(dir, env = GIT_TEST_ENV) {
  return spawnSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false',
    'commit', '-q', '-m', 'm'], { encoding: 'utf8', env });
}

test('25-secret-content: refuses a commit whose staged content holds a key (positive control)', () => {
  const dir = hookRepo({ withScanner: true });
  writeFileSync(join(dir, 'notes.txt'), SECRET_CANARIES['anthropic-key'][0] + '\n');
  gitIn(dir, 'add', 'notes.txt');
  const res = commitWithHook(dir);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /notes\.txt.*anthropic-key/);
});

test('25-secret-content: an ordinary commit passes (negative control)', () => {
  const dir = hookRepo({ withScanner: true });
  writeFileSync(join(dir, 'notes.txt'), 'nothing here\n');
  gitIn(dir, 'add', 'notes.txt');
  assert.equal(commitWithHook(dir).status, 0);
});

test('25-secret-content: a missing scanner warns and lets the commit through, since CI is the gate', () => {
  const dir = hookRepo({ withScanner: false });
  writeFileSync(join(dir, 'notes.txt'), SECRET_CANARIES['anthropic-key'][0] + '\n');
  gitIn(dir, 'add', 'notes.txt');
  const res = commitWithHook(dir);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /was not scanned/);
});

test('25-secret-content: a missing node warns and lets the commit through', () => {
  const dir = hookRepo({ withScanner: true });
  writeFileSync(join(dir, 'notes.txt'), SECRET_CANARIES['anthropic-key'][0] + '\n');
  gitIn(dir, 'add', 'notes.txt');
  // A PATH holding only git and the shell tools the hook needs, no node.
  const bin = mktemp('house-scan-bin-');
  for (const tool of ['git', 'bash', 'env', 'dirname', 'cat']) {
    const found = spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
    if (found) execFileSync('ln', ['-s', found, join(bin, tool)]);
  }
  const res = commitWithHook(dir, { ...GIT_TEST_ENV, PATH: bin });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /node not found/);
});

test('pr-checks template: a secret-scan job checks out full history and runs the scanner over HEAD\'s history only', () => {
  const yml = readFileSync(PR_CHECKS_TEMPLATE, 'utf8');
  const job = yml.slice(yml.indexOf('  secret-scan:'));
  assert.match(job, /fetch-depth: 0/);
  assert.match(job, /run: node scripts\/house\/scan-dist-secrets\.mjs --history --rev=HEAD\n/);
  assert.match(job, /actions\/checkout@[0-9a-f]{40}/);
});

// ===========================================================================
// github/arm-git-hooks.sh (ADR 0019)
// ===========================================================================

const ARM_PLUGIN = join(ROOT, 'plugins/house/hooks/arm-git-hooks.sh');

test('arm-git-hooks.sh: the github module vendors the plugin hook itself, executable, so one script arms the floor everywhere', () => {
  const moduleDir = join(ROOT, 'plugins/house/modules/github');
  const { files } = JSON.parse(readFileSync(join(moduleDir, 'module.json'), 'utf8'));
  const entry = files.find((f) => f.dest === 'scripts/house/arm-git-hooks.sh');
  assert.equal(join(moduleDir, entry.src), ARM_PLUGIN);
  assert.ok(statSync(ARM_PLUGIN).mode & 0o100, 'the plugin hook lost its execute bit');
});

test('arm-git-hooks.sh: run from scripts/house/, the not-rendered hint names `house render --apply`, not a CLI path that does not exist there', () => {
  const repo = mktemp('house-arm-vendored-');
  execFileSync('git', ['init', '-q', repo]);
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify({ branchPolicy: 'pr', modules: { github: { enabled: true } } })}\n`);
  mkdirSync(join(repo, 'scripts', 'house'), { recursive: true });
  copyFileSync(ARM_PLUGIN, join(repo, 'scripts', 'house', 'arm-git-hooks.sh'));
  const res = spawnSync('bash', [join(repo, 'scripts', 'house', 'arm-git-hooks.sh'), '--repo', repo], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /git-hook floor not rendered here \(missing: .*; run: house render --apply\)/);
  // From the plugin, the hint still names the plugin's own CLI.
  const fromPlugin = spawnSync('bash', [ARM_PLUGIN, '--repo', repo], { encoding: 'utf8' });
  assert.match(fromPlugin.stdout, /run: node \S+\/plugins\/house\/scripts\/house render --apply\)/);
});

// ===========================================================================
// github/cleanup-worktree.sh
// ===========================================================================

test('cleanup-worktree.sh: bash -n syntax check', () => {
  const res = spawnSync('bash', ['-n', CLEANUP_SH], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
});

test('cleanup-worktree.sh: shellcheck, if available (informational when not installed)', (t) => {
  if (spawnSync('sh', ['-c', 'command -v shellcheck']).status !== 0) {
    t.skip('shellcheck not installed here, so cleanup-worktree.sh is not linted; it runs on CI, whose ubuntu runners ship shellcheck');
    return;
  }
  const res = spawnSync('shellcheck', [CLEANUP_SH], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stdout + res.stderr);
});

// #115: the remote delete can be refused by the harness's classifier, and the
// setting that makes the step unnecessary is the owner's. Both are reported in
// words the user can act on; the network calls themselves are not exercised
// here (no gh, no remote), so this pins the text the script prints.
test('cleanup-worktree.sh: reports head-branch deletion off and hands a refused remote delete to the user', () => {
  const src = readFileSync(CLEANUP_SH, 'utf8');
  assert.match(src, /deleteBranchOnMerge/);
  assert.match(src, /automatic head-branch deletion OFF/);
  assert.match(src, /gh repo edit \$REPO --delete-branch-on-merge/);
  assert.match(src, /run this yourself/);
  assert.match(src, /gh api -X DELETE repos\/\$REPO\/git\/refs\/heads\/\$ref_path"$/m);
});

// #252: `gh pr merge --delete-branch` already removed the remote branch, so the
// script must say "already deleted" and not hand over a manual command. A fake
// `gh` on PATH stands in for the API; a local bare repo is the real origin.
// #584: the fake also answers `gh pr list`, since the script now refuses to
// remove a worktree whose branch is not provably merged. `pr` picks the answer:
// 'merged' (PR head is the worktree HEAD as it is before `dirty` runs), 'open',
// 'none', or 'fail' (gh errors); `noGh` leaves gh off PATH. `commit` runs
// before that HEAD is read, `dirty` after.
// #593: `commitPr` picks the answer to the by-commit lookup (`gh api
// repos/{owner}/{repo}/commits/<sha>/pulls`): 'none', 'fail' (gh errors),
// 'body' (a 422 JSON body on stdout, exit 1), 'other' (merged at HEAD under
// the head ref `commitRef`), 'stale' (merged, but at another head). `pushRef`
// pushes the worktree HEAD to that remote ref name; a fake DELETE removes the
// ref it names. `otherRemote` puts a commit the worktree does not hold on the
// remote `feat/x`, as when an open PR's branch shares the local branch's name.
// #602: `pr` also takes 'stale' (merged, but at another head) and 'spaced'
// (merged at HEAD with a trailing space, a line the script's awk match takes
// but its exact match rejects); `sha256` makes the repos SHA-256 ones.
// #617: `beforeWorktree` runs on the main checkout before the worktree is made,
// `extraEnv` adds to the script's environment, `script` swaps the script run
// (a path, or a function of {work}), and `gitShim` logs the script's `git fetch` and `git merge` calls.
// #882: `listPr` picks the answer to the merged-PR list (`gh pr list --state
// merged`): 'none', 'other' (merged at HEAD under `commitRef`), 'stale' (merged,
// but at another head), 'fail' (gh errors after printing the 'other' line).
// #915: `prHead` returns the sha the branch lookup's 'merged' and the commit
// lookup's 'other' answer as the merged PR's head, in place of the worktree HEAD.
// #1031: `apiHead` and `apiClosed` answer the two REST lists the script reads when
// `gh pr list` fails (`pulls?head=` and `pulls?state=closed`): 'fail' (gh errors with
// a JSON body), or a function of the worktree HEAD returning {pages} (JSON pages, run
// through the system jq with the script's own --jq filter; only `--paginate` gets past
// the first) or {raw} (a body printed as it is, exit 0). The fake fills in an api
// endpoint's placeholders as real gh does, the `:owner`, `:repo` and `:branch` forms
// included, so the log holds what GitHub would receive. `wtName` names the worktree.
// `repoView: 'fail'` makes `gh repo view` fail, and `apiRepo` then answers the
// `gh api repos/{owner}/{repo}` fallback: a name, or 'fail' (a JSON body, exit 1).
function runCleanupWithFakeGh({ branch = 'feat/x', sha256 = false, pushBranch = false, pushRef, otherRemote = false, ghDeletes = false, pr = 'merged', commitPr = 'none', commitRef = 'readable/name', listPr = 'none', args = [], commit, dirty, noGh = false, spaceInPath = false, targetMain = false, commitEmptyFirst = 0, beforeWorktree, extraEnv = {}, script = CLEANUP_SH, gitShim = false, failIgnoredScan = false, failLs = false, prHead, apiHead = 'fail', apiClosed = 'fail', wtName = 'wt', repoView = 'ok', apiRepo = 'fail' } = {}) {
  const priorHash = process.env.GIT_DEFAULT_HASH;
  if (sha256) process.env.GIT_DEFAULT_HASH = 'sha256';
  let made;
  try {
    made = makeRepoWithOrigin('main');
  } finally {
    if (priorHash === undefined) delete process.env.GIT_DEFAULT_HASH;
    else process.env.GIT_DEFAULT_HASH = priorHash;
  }
  const { base, origin } = made;
  let work = made.work;
  if (spaceInPath) {
    work = join(base, 'my work');
    renameSync(made.work, work);
  }
  const wt = join(base, wtName);
  if (beforeWorktree) beforeWorktree({ work, origin, base });
  execFileSync('git', ['-C', work, 'worktree', 'add', '-q', '-b', branch, wt]);
  execFileSync('git', ['-C', wt, 'config', 'user.email', 'test@example.com']);
  execFileSync('git', ['-C', wt, 'config', 'user.name', 'House Test']);
  if (commit) commit(wt);
  if (pushBranch) execFileSync('git', ['-C', work, 'push', '-q', 'origin', branch]);
  if (pushRef) execFileSync('git', ['-C', wt, 'push', '-q', 'origin', `HEAD:refs/heads/${pushRef}`]);
  if (otherRemote) {
    const tree = execFileSync('git', ['-C', work, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
    const other = execFileSync('git', ['-C', work, 'commit-tree', '-p', 'HEAD', '-m', 'other', tree], { encoding: 'utf8' }).trim();
    execFileSync('git', ['-C', work, 'push', '-q', 'origin', `${other}:refs/heads/${branch}`]);
  }
  const head = execFileSync('git', ['-C', wt, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const mergedHead = prHead ? prHead({ wt, origin }) : head;
  if (dirty) dirty(wt);
  // Lines are the shape the script's --jq prints: STATE SHA, and STATE SHA REF for the commit lookup.
  const prLines = { merged: `MERGED ${mergedHead}`, open: `OPEN ${head}`, stale: `MERGED ${'0'.repeat(40)}`, spaced: `MERGED ${head} `, none: '', fail: '' }[pr];
  const commitLines = {
    none: '',
    fail: '',
    body: '{"message":"No commit found for SHA","status":"422"}',
    other: `MERGED ${mergedHead} ${commitRef}`,
    stale: `MERGED ${'0'.repeat(40)} ${commitRef}`,
  }[commitPr];
  const commitFails = commitPr === 'fail' || commitPr === 'body';
  const listLines = {
    none: '',
    other: `MERGED ${head} ${commitRef}`,
    stale: `MERGED ${'0'.repeat(40)} ${commitRef}`,
    fail: `MERGED ${head} ${commitRef}`,
  }[listPr];
  const apiAnswer = (name, answer) => {
    if (answer === 'fail') return `echo '{"message":"Forbidden","status":"403"}'; echo "gh: Forbidden (HTTP 403)" >&2; exit 1`;
    const { pages, raw } = answer(head);
    if (raw !== undefined) {
      writeFileSync(join(base, `${name}-raw`), raw);
      return `cat "${base}/${name}-raw"`;
    }
    const files = pages.map((page, i) => {
      const file = join(base, `${name}-${i + 1}.json`);
      writeFileSync(file, JSON.stringify(page));
      return `"${file}"`;
    });
    return `if [[ " $* " == *" --paginate "* ]]; then cat ${files.join(' ')}; else cat ${files[0]}; fi | jq -r "\${!#}"`;
  };
  const bin = join(base, 'bin');
  mkdirSync(bin);
  let env;
  if (noGh) {
    // Only the tools the script reaches before its refusal, so `command -v gh` fails.
    for (const tool of ['git', 'awk', 'grep', 'sort', 'mktemp', 'rm']) {
      // The system rm first: a Claude Code session puts a wrapper before it on PATH, which looks for
      // the next rm there and so cannot run from this folder.
      const lookup = tool === 'rm' ? 'command -pv rm || command -v rm' : `command -v ${tool}`;
      const found = execFileSync('bash', ['-c', lookup], { encoding: 'utf8' }).trim();
      symlinkSync(found, join(bin, tool));
    }
    env = { ...process.env, PATH: bin };
  } else {
    writeFileSync(join(bin, 'gh'), [
      '#!/usr/bin/env bash',
      // gh's own placeholder rule: `{name}`, or `:name` ending at a word boundary.
      'if [[ "$1" == api ]]; then',
      '  args=()',
      '  for a in "$@"; do',
      `    [[ "$a" == repos/* ]] && a="$(printf '%s' "$a" | sed -E -e 's/\\{owner\\}/o/g' -e 's/\\{repo\\}/r/g' -e 's/\\{branch\\}/main/g' -e 's/:owner($|[^A-Za-z0-9_])/o\\1/g' -e 's/:repo($|[^A-Za-z0-9_])/r\\1/g' -e 's/:branch($|[^A-Za-z0-9_])/main\\1/g')"`,
      '    args+=("$a")',
      '  done',
      '  set -- "${args[@]}"',
      'fi',
      `echo "$*" >> "${base}/gh-args.log"`,
      'case "$*" in',
      `  "pr list --state merged"*) echo "${listLines}"${listPr === 'fail' ? '; echo "gh: boom" >&2; exit 1' : ''} ;;`,
      `  "pr list"*) ${pr === 'fail' ? 'echo "gh: boom" >&2; exit 1' : `echo "${prLines}"`} ;;`,
      ...(repoView === 'fail' ? ['  "repo view "*) echo "gh: Forbidden (HTTP 403)" >&2; exit 1 ;;'] : []),
      '  "repo view --json nameWithOwner"*) echo o/r ;;',
      '  "repo view --json deleteBranchOnMerge"*) echo true ;;',
      `  "api repos/o/r --jq .full_name") ${apiRepo === 'fail' ? `echo '{"message":"Forbidden"}'; exit 1` : `echo '${apiRepo}'`} ;;`,
      `  "api repos/"*"/commits/"*"/pulls"*) ${commitEmptyFirst ? `n=$(cat "${base}/commit-calls" 2>/dev/null || echo 0); echo $((n + 1)) > "${base}/commit-calls"; [ "$n" -lt ${commitEmptyFirst} ] && exit 0; ` : ''}${commitFails ? `${commitLines ? `echo '${commitLines}'; ` : ''}echo "gh: No commit found (HTTP 422)" >&2; exit 1` : `echo "${commitLines}"`} ;;`,
      `  "api "*"/pulls?head="*) ${apiAnswer('head', apiHead)} ;;`,
      `  "api "*"/pulls?state=closed"*) ${apiAnswer('closed', apiClosed)} ;;`,
      '  "api -X DELETE"*) ' + (ghDeletes ? `ref="\${4#*/git/refs/heads/}"; printf -v ref '%b' "\${ref//%/\\\\x}"; git -C "${origin}" branch -D "$ref" >/dev/null` : 'echo "gh: Forbidden (HTTP 403)" >&2; exit 1') + ' ;;',
      'esac',
      '',
    ].join('\n'), { mode: 0o755 });
    env = { ...process.env, HOUSE_CLEANUP_LOOKUP_DELAY: '0', PATH: `${bin}:${process.env.PATH}` };
  }
  // An ls that fails and prints nothing, as on an unreadable listing.
  if (failLs) writeFileSync(join(bin, 'ls'), '#!/usr/bin/env bash\nexit 2\n', { mode: 0o755 });
  if (gitShim || failIgnoredScan) {
    const realGit = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(bin, 'git'), [
      '#!/usr/bin/env bash',
      `case "$1" in fetch|merge) echo "$*" >> "${base}/git-calls.log" ;; esac`,
      // Fails only the ignored-files scan, as a git that errors on that one call.
      ...(failIgnoredScan ? ['case "$*" in *--ignored=matching*) echo "git: boom" >&2; exit 128 ;; esac'] : []),
      `exec "${realGit}" "$@"`,
      '',
    ].join('\n'), { mode: 0o755 });
  }
  const res = spawnSync('/bin/bash', [typeof script === 'function' ? script({ work }) : script, ...args, targetMain ? work : wt], { encoding: 'utf8', cwd: work, env: { ...env, ...extraEnv } });
  const branchPresent = spawnSync('git', ['-C', work, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`]).status === 0;
  return { ...res, wt, work, base, branchPresent };
}

test('cleanup-worktree.sh: a remote branch the merge already deleted is reported gone, with no manual command', () => {
  const res = runCleanupWithFakeGh({ pushBranch: false, ghDeletes: false });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /remote branch already deleted/);
  assert.doesNotMatch(res.stdout, /run this yourself|not deleted/);
});

test('cleanup-worktree.sh: a present remote branch is deleted through gh', () => {
  const res = runCleanupWithFakeGh({ pushBranch: true, ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /remote branch deleted/);
  assert.doesNotMatch(res.stdout, /run this yourself/);
});

test('cleanup-worktree.sh: a present remote branch that gh refuses to delete prints the manual command', () => {
  const res = runCleanupWithFakeGh({ pushBranch: true, ghDeletes: false });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /not deleted: the call was refused/);
  assert.match(res.stdout, /run this yourself/);
});

// #968: git allows `#` and `%` in a branch name, and unencoded either one makes
// the DELETE name a different ref.
for (const [branch, encoded] of [['fix/a#12', 'fix/a%2312'], ['fix/100%', 'fix/100%25'], ['fix/é', 'fix/%C3%A9']]) {
  test(`cleanup-worktree.sh: the DELETE for ${branch} names it percent-encoded, keeping the slash`, () => {
    const res = runCleanupWithFakeGh({ branch, pushBranch: true, ghDeletes: false });
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(ghLog(res).split('\n').filter((l) => l.startsWith('api -X DELETE')), [`api -X DELETE repos/o/r/git/refs/heads/${encoded}`]);
    // The command handed to the user names the same ref as the call.
    assert.ok(res.stdout.includes(`    gh api -X DELETE repos/o/r/git/refs/heads/${encoded}\n`), res.stdout);
  });
}

// #617: one call does the whole post-merge cleanup. Run from the default branch,
// the script first brings that checkout up to origin (so it is the current copy
// of itself that runs), and at the end prunes the deleted remote branch's ref.
// `originMovesOn` is a second clone pushing a commit to origin's main, which
// leaves the main checkout behind; the new tip is read back from origin.
const originMovesOn = ({ base, origin }) => {
  const other = join(base, 'other');
  // -b main: on a runner whose git defaults to master, origin's HEAD names an
  // unborn master, so a plain clone has no local main to push (CI, PR #618).
  execFileSync('git', ['clone', '-q', '-b', 'main', origin, other]);
  execFileSync('git', ['-C', other, 'config', 'user.email', 'test@example.com']);
  execFileSync('git', ['-C', other, 'config', 'user.name', 'House Test']);
  writeFileSync(join(other, 'n'), 'new\n');
  execFileSync('git', ['-C', other, 'add', 'n']);
  execFileSync('git', ['-C', other, 'commit', '-q', '-m', 'merged elsewhere']);
  execFileSync('git', ['-C', other, 'push', '-q', 'origin', 'main']);
};
const headOf = (dir) => execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const originMain = (res) => execFileSync('git', ['-C', join(res.base, 'origin.git'), 'rev-parse', 'main'], { encoding: 'utf8' }).trim();
const gitCalls = (res) => (existsSync(join(res.base, 'git-calls.log')) ? readFileSync(join(res.base, 'git-calls.log'), 'utf8').trim().split('\n') : []);

test('cleanup-worktree.sh: a default-branch checkout behind origin is fast-forwarded before the worktree is removed', () => {
  const res = runCleanupWithFakeGh({ beforeWorktree: originMovesOn });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(headOf(res.work), originMain(res));
  assert.match(res.stdout, /fast-forwarded main/);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: a default-branch checkout with uncommitted tracked changes is not fast-forwarded, a note says why, and removal still proceeds', () => {
  const res = runCleanupWithFakeGh({
    beforeWorktree: (ctx) => {
      originMovesOn(ctx);
      writeFileSync(join(ctx.work, 'f'), 'edited\n');
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.notEqual(headOf(res.work), originMain(res));
  assert.match(res.stdout, /not fast-forwarded: .*uncommitted/);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: a checkout on another branch (DEPLOY_FROM=any) is not fetched or fast-forwarded at the start, a note says so, and removal still proceeds', () => {
  const res = runCleanupWithFakeGh({
    gitShim: true,
    extraEnv: { DEPLOY_FROM: 'any' },
    beforeWorktree: (ctx) => {
      originMovesOn(ctx);
      execFileSync('git', ['-C', ctx.work, 'checkout', '-q', '-b', 'other-work']);
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.notEqual(headOf(res.work), originMain(res));
  assert.match(res.stdout, /on other-work, not main; not fast-forwarded/);
  assert.deepEqual(gitCalls(res), ['fetch --prune origin'], 'only the closing prune runs');
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: --dry-run does no fetch and no merge, and leaves a behind checkout behind', () => {
  const res = runCleanupWithFakeGh({ gitShim: true, args: ['--dry-run'], beforeWorktree: originMovesOn });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(gitCalls(res), []);
  assert.notEqual(headOf(res.work), originMain(res));
  assert.ok(existsSync(res.wt));
});

test('cleanup-worktree.sh: the remote branch it deleted leaves no tracking ref behind', () => {
  const res = runCleanupWithFakeGh({ pushBranch: true, ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /remote branch deleted/);
  const tracking = spawnSync('git', ['-C', res.work, 'rev-parse', '--verify', '-q', 'refs/remotes/origin/feat/x']);
  assert.notEqual(tracking.status, 0, 'refs/remotes/origin/feat/x must be pruned');
});

test('cleanup-worktree.sh: the closing prune also runs on the exit that deletes no remote branch', () => {
  const res = runCleanupWithFakeGh({ gitShim: true, pr: 'none', commitPr: 'other' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /remote branches untouched/);
  assert.deepEqual(gitCalls(res), ['fetch --prune origin', 'fetch --prune origin']);
});

test('cleanup-worktree.sh: a copy changed by the fast-forward is re-run once, and the new copy finishes the job', () => {
  const real = readFileSync(CLEANUP_SH, 'utf8');
  const res = runCleanupWithFakeGh({
    script: ({ work }) => join(work, 'scripts/house/cleanup-worktree.sh'),
    beforeWorktree: ({ work }) => {
      mkdirSync(join(work, 'scripts/house'), { recursive: true });
      const copy = join(work, 'scripts/house/cleanup-worktree.sh');
      writeFileSync(copy, `${real}\n# stale copy\n`, { mode: 0o755 });
      execFileSync('git', ['-C', work, 'add', '.']);
      execFileSync('git', ['-C', work, 'commit', '-q', '-m', 'stale script']);
      writeFileSync(copy, real, { mode: 0o755 });
      execFileSync('git', ['-C', work, 'commit', '-q', '-am', 'current script']);
      execFileSync('git', ['-C', work, 'push', '-q', 'origin', 'main']);
      execFileSync('git', ['-C', work, 'reset', '-q', '--hard', 'HEAD~1']);
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.match(/re-running the updated copy/g).length, 1);
  assert.ok(!existsSync(res.wt));
  assert.equal(readFileSync(join(res.work, 'scripts/house/cleanup-worktree.sh'), 'utf8'), real);
});

// #584: nothing is removed unless the branch's work is provably merged and
// nothing local would be lost. Refusal is exit 3 with every reason on stderr.
function assertKept(res, reasonPattern) {
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stderr, reasonPattern);
  assert.ok(existsSync(res.wt), 'the worktree must still exist');
  assert.ok(res.branchPresent, 'the local branch must still exist');
}

const commitFile = (wt) => {
  writeFileSync(join(wt, 'g'), 'y\n');
  execFileSync('git', ['-C', wt, 'add', 'g']);
  execFileSync('git', ['-C', wt, 'commit', '-q', '-m', 'work']);
};

test('cleanup-worktree.sh: a merged PR whose head is the worktree HEAD is removed', () => {
  const res = runCleanupWithFakeGh({ commit: commitFile });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.ok(!res.branchPresent);
});

// #593: the session pushes `HEAD:<readable-name>`, so the PR's head ref is not
// the local worktree branch and `gh pr list --head` finds nothing. The commit
// lookup finds the PR by the worktree's HEAD instead.
const originBranches = (res) => execFileSync('git', ['-C', join(res.base, 'origin.git'), 'branch', '--list'], { encoding: 'utf8' });
const ghLog = (res) => readFileSync(join(res.base, 'gh-args.log'), 'utf8');

// A pass found only by commit says nothing about any remote branch, so the
// worktree and local branch go and the remote step is skipped whole: no DELETE.
const NOTE_BY_COMMIT = /note: the merged PR was found by commit, not by branch name \(head ref %REF%\); no remote branch is deleted/;

test('cleanup-worktree.sh: a PR merged under another branch name is found by HEAD commit, noted, and no remote branch is deleted', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', commitPr: 'other', pushRef: 'readable/name', ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.ok(!res.branchPresent);
  assert.match(res.stdout, new RegExp(NOTE_BY_COMMIT.source.replace('%REF%', 'readable\\/name')));
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
  assert.match(originBranches(res), /readable\/name/);
});

// The refuter's case: a worktree made at `develop`'s tip with no commits matches
// the merged PR from `develop`.
test('cleanup-worktree.sh: a worktree at another branch tip deletes no remote branch', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', commitPr: 'other', commitRef: 'develop', pushRef: 'develop', ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
  assert.match(originBranches(res), /develop/);
});

// The second refuter's case: local feat/x sits at develop's merged tip while the
// remote feat/x holds other commits behind an open PR. That branch is not ours.
test('cleanup-worktree.sh: a same-named remote branch with other commits is not deleted on a pass found by commit', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', commitPr: 'other', commitRef: 'develop', pushRef: 'develop', otherRemote: true, ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.ok(!res.branchPresent);
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
  assert.match(originBranches(res), /feat\/x/);
});

test('cleanup-worktree.sh: a pass found by the branch lookup still deletes the remote branch of that name', () => {
  const res = runCleanupWithFakeGh({ pr: 'merged', commitPr: 'other', pushBranch: true, ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.match(ghLog(res), /api -X DELETE repos\/o\/r\/git\/refs\/heads\/feat\/x$/m);
  assert.doesNotMatch(originBranches(res), /feat\/x/);
  assert.doesNotMatch(res.stdout, /found by commit/);
  assert.doesNotMatch(ghLog(res), /pr list --state merged/);
  assert.doesNotMatch(ghLog(res), /--jq \.full_name/);
});

// #602: the branch lookup answers MERGED at an older sha (a PR since extended by
// more commits) while the commit lookup finds a merged PR at HEAD under another
// ref. That is a pass found only by commit, so remote feat/x must survive.
test('cleanup-worktree.sh: a stale branch-lookup PR plus a merged PR at HEAD under another ref deletes no remote branch', () => {
  const res = runCleanupWithFakeGh({ pr: 'stale', commitPr: 'other', commitRef: 'other', pushBranch: true, ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.ok(!res.branchPresent);
  assert.match(res.stdout, new RegExp(NOTE_BY_COMMIT.source.replace('%REF%', 'other')));
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
  assert.match(originBranches(res), /feat\/x/);
});

// The remote step needs an explicit branch-lookup pass. A line the awk match
// accepts but the exact match rejects (trailing space) is no such pass, even
// with no commit-lookup evidence to name a ref.
test('cleanup-worktree.sh: a branch-lookup line that only loosely matches HEAD does not delete the remote branch', () => {
  const res = runCleanupWithFakeGh({ pr: 'spaced', pushBranch: true, ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
  assert.match(originBranches(res), /feat\/x/);
});

// A SHA-256 repo has 64-hex shas; the commit lookup must accept them.
const sha256Supported = (() => {
  try {
    execFileSync('git', ['init', '-q', '--object-format=sha256', mktemp('house-sha256-')]);
    return true;
  } catch {
    return false;
  }
})();

test('cleanup-worktree.sh: a 64-hex sha from the commit lookup is accepted in a SHA-256 repo', { skip: sha256Supported ? false : 'git cannot make a SHA-256 repo here' }, () => {
  const res = runCleanupWithFakeGh({ sha256: true, pr: 'none', commitPr: 'other', pushRef: 'readable/name', ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.match(res.stdout, new RegExp(NOTE_BY_COMMIT.source.replace('%REF%', 'readable\\/name')));
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
});

test('cleanup-worktree.sh: a commit-lookup PR merged at a head this clone does not hold is refused, saying so', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', commitPr: 'stale' });
  assertKept(res, /differs from the merged PR head 0{40}: that commit is not in this clone, so the two cannot be compared \(fetch it with: git fetch origin 0{40}, then re-run\)/);
  assert.doesNotMatch(res.stderr, /after the merge/);
});

// #915: a branch merged into another branch that shipped as one PR. HEAD is an
// ancestor of that PR's head, so every commit in the worktree was in the PR.
const headOfChild = (dir, parent) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit-tree', '-p', parent, '-m', 'integration', `${parent}^{tree}`], { encoding: 'utf8', env: GIT_TEST_ENV }).trim();
const descendantHead = ({ wt }) => headOfChild(wt, headOf(wt));

function assertRemovedAsAncestor(res, ref) {
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.ok(!existsSync(res.wt), 'the worktree must be gone');
  assert.ok(!res.branchPresent, 'the local branch must be gone');
  assert.ok(res.stdout.includes(`note: local HEAD is an ancestor of the merged PR head (head ref ${ref}); no remote branch is deleted`), res.stdout);
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
}

test('cleanup-worktree.sh: HEAD inside a merged PR found by commit is removed, noted, and no remote branch is deleted', () => {
  const res = runCleanupWithFakeGh({ commit: commitFile, prHead: descendantHead, pr: 'none', commitPr: 'other', commitRef: 'integration', ghDeletes: true });
  assertRemovedAsAncestor(res, 'integration');
});

test('cleanup-worktree.sh: HEAD behind a merged PR found by the branch name is removed, and the remote branch stays', () => {
  const res = runCleanupWithFakeGh({ commit: commitFile, prHead: descendantHead, pushBranch: true, ghDeletes: true });
  assertRemovedAsAncestor(res, 'feat/x');
  assert.match(originBranches(res), /feat\/x/);
});

test('cleanup-worktree.sh: every merged head is compared, so one missing locally does not hide a later one holding HEAD', () => {
  const res = runCleanupWithFakeGh({ commit: commitFile, prHead: descendantHead, pr: 'stale', commitPr: 'other', commitRef: 'integration' });
  assertRemovedAsAncestor(res, 'integration');
});

test('cleanup-worktree.sh: a merged PR head that only a replace ref makes a descendant of HEAD is refused', () => {
  const res = runCleanupWithFakeGh({
    commit: commitFile,
    prHead: ({ wt }) => {
      const merged = headOfChild(wt, `${headOf(wt)}~1`);
      execFileSync('git', ['-C', wt, 'replace', merged, descendantHead({ wt })]);
      return merged;
    },
  });
  assertKept(res, /is not an ancestor of it/);
});

// The head is on origin only, and the clone is set up to download a missing
// object on demand, so a comparison that allowed that would pass, not refuse.
test('cleanup-worktree.sh: a merged PR head held only by origin is refused and not downloaded', () => {
  let remoteHead;
  const res = runCleanupWithFakeGh({
    prHead: ({ wt, origin }) => {
      remoteHead = headOfChild(origin, headOf(wt));
      execFileSync('git', ['-C', origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true']);
      for (const [key, value] of [['core.repositoryformatversion', '1'], ['extensions.partialClone', 'origin'], ['remote.origin.promisor', 'true']]) {
        execFileSync('git', ['-C', wt, 'config', key, value]);
      }
      return remoteHead;
    },
  });
  assertKept(res, new RegExp(`merged PR head ${remoteHead}: that commit is not in this clone`));
  const held = spawnSync('git', ['-C', res.work, 'cat-file', '-e', remoteHead], { env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } });
  assert.notEqual(held.status, 0, 'the head commit must not have been downloaded');
});

test('cleanup-worktree.sh: a failing commit lookup adds no evidence, so a branch with no PR is still refused', () => {
  assertKept(runCleanupWithFakeGh({ pr: 'none', commitPr: 'fail' }), /no merged PR/);
});

// #605: GitHub's commit-to-PR association lags a few seconds behind a merge,
// so an empty commit lookup is asked again before the script refuses.
const commitLookups = (res) => ghLog(res).split('\n').filter((l) => /commits\/.*\/pulls/.test(l)).length;

test('cleanup-worktree.sh: a commit lookup that is empty at first and finds the merged PR on a later attempt passes', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', commitPr: 'other', commitEmptyFirst: 2, pushRef: 'readable/name' });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.equal(commitLookups(res), 3);
});

test('cleanup-worktree.sh: a commit lookup that stays empty is retried a bounded number of times, then refused', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', commitPr: 'none' });
  assertKept(res, /PR states found: none/);
  assert.equal(commitLookups(res), 3);
});

// #882: the commit-to-PR association can lag a merge by more than the retries
// cover, so the list of merged PRs is read as well, filtered to the exact HEAD.
test('cleanup-worktree.sh: a merge only the merged-PR list knows about is removed, noted, and no remote branch is deleted', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', listPr: 'other', pushRef: 'readable/name', ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.ok(!res.branchPresent);
  assert.match(res.stdout, new RegExp(NOTE_BY_COMMIT.source.replace('%REF%', 'readable\\/name')));
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
  assert.match(originBranches(res), /readable\/name/);
});

test('cleanup-worktree.sh: a merged-PR list entry at another head is no evidence, so the worktree is kept', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', listPr: 'stale' });
  assertKept(res, /PR states found: none/);
  assert.match(ghLog(res), /pr list --state merged/);
});

test('cleanup-worktree.sh: a failing merged-PR list adds no evidence, so a branch with no PR is still refused', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', listPr: 'fail' });
  assertKept(res, /PR states found: none/);
  assert.match(ghLog(res), /pr list --state merged/);
});

test('cleanup-worktree.sh: an error body from the commit lookup never reaches the refusal message', () => {
  const res = runCleanupWithFakeGh({ pr: 'none', commitPr: 'body' });
  assertKept(res, /no merged PR/);
  assert.doesNotMatch(res.stderr, /\{"message"/);
});

test('cleanup-worktree.sh: an open PR is refused with exit 3 and the worktree is kept', () => {
  assertKept(runCleanupWithFakeGh({ pr: 'open' }), /no merged PR/);
});

test('cleanup-worktree.sh: no PR for the branch is refused with exit 3', () => {
  assertKept(runCleanupWithFakeGh({ pr: 'none' }), /no merged PR/);
});

test('cleanup-worktree.sh: local commits after the merged PR head are refused', () => {
  assertKept(runCleanupWithFakeGh({ dirty: commitFile }), /differs from the merged PR head [0-9a-f]+ and is not an ancestor of it: .*commits made after the merge/);
});

test('cleanup-worktree.sh: a modified tracked file is refused', () => {
  const res = runCleanupWithFakeGh({ dirty: (wt) => writeFileSync(join(wt, 'f'), 'changed\n') });
  assertKept(res, /uncommitted changes/);
  assert.match(res.stderr, /M f/);
});

test('cleanup-worktree.sh: an untracked file is refused', () => {
  const res = runCleanupWithFakeGh({ dirty: (wt) => writeFileSync(join(wt, 'scratch.txt'), 'z\n') });
  assertKept(res, /uncommitted changes/);
  assert.match(res.stderr, /scratch\.txt/);
});

test('cleanup-worktree.sh: every refusal reason is printed on stderr', () => {
  const res = runCleanupWithFakeGh({ pr: 'open', dirty: (wt) => writeFileSync(join(wt, 'scratch.txt'), 'z\n') });
  assertKept(res, /no merged PR/);
  assert.match(res.stderr, /uncommitted changes/);
});

test('cleanup-worktree.sh: an untracked node_modules alone does not block removal', () => {
  const res = runCleanupWithFakeGh({
    dirty: (wt) => {
      mkdirSync(join(wt, 'node_modules'));
      writeFileSync(join(wt, 'node_modules', 'x.js'), '1\n');
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
});

// #789: an ignored entry is safe to delete only when it is rebuildable output
// (by its last path segment) or a regular file the main checkout holds
// byte-identical at the same path. Anything else exists nowhere else: refused
// with exit 3 unless --delete-ignored.
const IGNORE_RULES = '*.log\n*.env\n*.lnk\nnode_modules/\ndist/\nmydist/\ndrafts/\n*.DS_Store\n';
const commitIgnore = (wt) => {
  writeFileSync(join(wt, '.gitignore'), IGNORE_RULES);
  execFileSync('git', ['-C', wt, 'add', '.gitignore']);
  execFileSync('git', ['-C', wt, 'commit', '-q', '-m', 'ignore']);
};
const unsafeLog = (wt) => writeFileSync(join(wt, 'keep-me.log'), 'precious\n');

test('cleanup-worktree.sh: an ignored file that exists nowhere else is refused and kept', () => {
  const res = runCleanupWithFakeGh({ commit: commitIgnore, dirty: unsafeLog });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.match(res.stderr, /^ {2}keep-me\.log$/m);
  assert.match(res.stderr, /--delete-ignored/);
  assert.ok(existsSync(join(res.wt, 'keep-me.log')), 'the ignored file must still exist');
});

test('cleanup-worktree.sh: a failed ignored-file listing is refused, never read as nothing ignored', () => {
  const res = runCleanupWithFakeGh({ commit: commitIgnore, dirty: unsafeLog, failIgnoredScan: true });
  assertKept(res, /could not list ignored files/);
  assert.ok(existsSync(join(res.wt, 'keep-me.log')), 'the ignored file must still exist');
});

test('cleanup-worktree.sh: --dry-run reports the same ignored-file refusal', () => {
  const res = runCleanupWithFakeGh({ commit: commitIgnore, dirty: unsafeLog, args: ['--dry-run'] });
  assertKept(res, /ignored files that exist nowhere else/);
});

test('cleanup-worktree.sh: --delete-ignored removes the worktree and lists what it deletes', () => {
  const res = runCleanupWithFakeGh({ commit: commitIgnore, dirty: unsafeLog, args: ['--delete-ignored'] });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /these ignored files will be deleted[^]*keep-me\.log/);
  assert.ok(!existsSync(res.wt));
  assert.ok(!res.branchPresent);
});

test('cleanup-worktree.sh: node_modules, other rebuildable names and an empty ignored directory alone do not refuse', () => {
  const res = runCleanupWithFakeGh({
    commit: commitIgnore,
    dirty: (wt) => {
      mkdirSync(join(wt, 'node_modules'));
      writeFileSync(join(wt, 'node_modules', 'x.js'), '1\n');
      mkdirSync(join(wt, 'dist'));
      writeFileSync(join(wt, 'dist', 'b.js'), '2\n');
      mkdirSync(join(wt, 'packages', 'a', 'node_modules'), { recursive: true });
      writeFileSync(join(wt, 'packages', 'a', 'node_modules', 'y.js'), '3\n');
      writeFileSync(join(wt, '.DS_Store'), 'd\n');
      mkdirSync(join(wt, 'drafts')); // an empty ignored directory holds nothing
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /dist\//);
  assert.doesNotMatch(res.stdout, /x\.js/);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: an ignored symlink alone does not refuse, and its target outside the worktree stays', () => {
  let target;
  const res = runCleanupWithFakeGh({
    commit: commitIgnore,
    dirty: (wt) => {
      target = join(wt, '..', 'shared-fixture');
      mkdirSync(target);
      writeFileSync(join(target, 'f.csv'), 'labels\n');
      symlinkSync(target, join(wt, 'shared.lnk'));
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.ok(existsSync(join(target, 'f.csv')), 'the symlink target must be left alone');
});

test('cleanup-worktree.sh: a name that only ends in a rebuildable name is not rebuildable', () => {
  const res = runCleanupWithFakeGh({
    commit: commitIgnore,
    dirty: (wt) => {
      mkdirSync(join(wt, 'mydist'));
      writeFileSync(join(wt, 'mydist', 'a.js'), '1\n');
      writeFileSync(join(wt, 'x.DS_Store'), 'd\n');
    },
  });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.match(res.stderr, /^ {2}mydist\/$/m);
  assert.match(res.stderr, /^ {2}x\.DS_Store$/m);
});

// An ignored directory is empty only when it was listed and the listing printed
// nothing.
const draftsFile = (name) => (wt) => {
  mkdirSync(join(wt, 'drafts'));
  writeFileSync(join(wt, 'drafts', name), 'precious\n');
};

for (const [what, opts] of [
  ['that ls cannot list', { dirty: draftsFile('plan.md'), failLs: true }],
  ['holding only a newline-named file', { dirty: draftsFile('\n') }],
]) {
  test(`cleanup-worktree.sh: an ignored directory ${what} is not read as empty`, () => {
    const res = runCleanupWithFakeGh({ commit: commitIgnore, ...opts });
    assertKept(res, /ignored files that exist nowhere else/);
    assert.match(res.stderr, /^ {2}drafts\/$/m);
  });
}

// #861: a repo names extra rebuildable folders (exact last-path-segment names) in
// house.json's github worktreeRebuildableFolders slot, read from the main checkout.
const commitSecondBuild = (wt) => {
  writeFileSync(join(wt, '.gitignore'), `${IGNORE_RULES}dist-web/\ndist-docs/\n`);
  execFileSync('git', ['-C', wt, 'add', '.gitignore']);
  execFileSync('git', ['-C', wt, 'commit', '-q', '-m', 'ignore']);
};
const secondBuildOutput = (wt) => {
  mkdirSync(join(wt, 'dist-web'));
  writeFileSync(join(wt, 'dist-web', 'a.js'), '1\n');
};
const listFolders = (folders) => ({ work }) => writeFileSync(join(work, 'house.json'), JSON.stringify({
  modules: { github: { config: { worktreeRebuildableFolders: folders } } },
}));
const hasJq = spawnSync('sh', ['-c', 'command -v jq']).status === 0;
const needsJq = hasJq ? {} : { skip: 'jq not installed here, so the house.json-driven rebuildable-folder check does not run; it runs on CI, whose ubuntu runners ship jq' };

test('cleanup-worktree.sh: a folder named in worktreeRebuildableFolders is deleted and cleanup proceeds', needsJq, () => {
  const res = runCleanupWithFakeGh({ commit: commitSecondBuild, dirty: secondBuildOutput, beforeWorktree: listFolders(['dist-web']) });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.ok(!res.branchPresent);
});

test('cleanup-worktree.sh: an ignored folder not in worktreeRebuildableFolders is still refused, and the refusal names the slot', needsJq, () => {
  const res = runCleanupWithFakeGh({
    commit: commitSecondBuild,
    dirty: (wt) => {
      secondBuildOutput(wt);
      mkdirSync(join(wt, 'dist-docs'));
      writeFileSync(join(wt, 'dist-docs', 'b.js'), '2\n');
    },
    beforeWorktree: listFolders(['dist-web']),
  });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.match(res.stderr, /^ {2}dist-docs\/$/m);
  assert.doesNotMatch(res.stderr, /^ {2}dist-web\/$/m);
  assert.match(res.stderr, /worktreeRebuildableFolders/);
});

test('cleanup-worktree.sh: a malformed or path-bearing worktreeRebuildableFolders entry adds nothing and is reported', needsJq, () => {
  for (const folders of [['dist-web/'], ['sub/dist-web'], ['.'], ['..'], [''], [42], 'dist-web', { a: 'dist-web' }]) {
    const res = runCleanupWithFakeGh({ commit: commitSecondBuild, dirty: secondBuildOutput, beforeWorktree: listFolders(folders) });
    assertKept(res, /ignored files that exist nowhere else/);
    assert.match(res.stderr, /^ {2}dist-web\/$/m, JSON.stringify(folders));
    assert.match(res.stderr, /worktreeRebuildableFolders in house\.json/, JSON.stringify(folders));
  }
});

test('cleanup-worktree.sh: an ignored name holding a newline is not matched by its separately listed pieces', needsJq, () => {
  const res = runCleanupWithFakeGh({
    commit: (wt) => {
      writeFileSync(join(wt, '.gitignore'), `${IGNORE_RULES}dist-web*/\n`);
      execFileSync('git', ['-C', wt, 'add', '.gitignore']);
      execFileSync('git', ['-C', wt, 'commit', '-q', '-m', 'ignore']);
    },
    dirty: (wt) => {
      mkdirSync(join(wt, 'dist-web\nfoo'));
      writeFileSync(join(wt, 'dist-web\nfoo', 'plan.md'), 'precious\n');
    },
    beforeWorktree: listFolders(['dist-web', 'foo']),
  });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.ok(existsSync(join(res.wt, 'dist-web\nfoo', 'plan.md')), 'the file must still exist');
});

test('cleanup-worktree.sh: an entry holding a NUL adds nothing and is counted as malformed', needsJq, () => {
  const res = runCleanupWithFakeGh({ commit: commitSecondBuild, dirty: secondBuildOutput, beforeWorktree: listFolders(['dist-\u0000web']) });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.match(res.stderr, /^ {2}dist-web\/$/m);
  assert.match(res.stderr, /worktreeRebuildableFolders in house\.json has 1 entries/);
});

test('cleanup-worktree.sh: a listing only in the worktree house.json does not count', needsJq, () => {
  const res = runCleanupWithFakeGh({
    commit: (wt) => {
      commitSecondBuild(wt);
      writeFileSync(join(wt, 'house.json'), JSON.stringify({ modules: { github: { config: { worktreeRebuildableFolders: ['dist-web'] } } } }));
      execFileSync('git', ['-C', wt, 'add', 'house.json']);
      execFileSync('git', ['-C', wt, 'commit', '-q', '-m', 'list it']);
    },
    dirty: secondBuildOutput,
  });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.match(res.stderr, /^ {2}dist-web\/$/m);
});

test('cleanup-worktree.sh: a slot that is present but not an array (false, a number) prints the not-an-array line', needsJq, () => {
  for (const value of [false, 0, '']) {
    const res = runCleanupWithFakeGh({ commit: commitSecondBuild, dirty: secondBuildOutput, beforeWorktree: listFolders(value) });
    assertKept(res, /ignored files that exist nowhere else/);
    assert.match(res.stderr, /worktreeRebuildableFolders in house\.json is not an array/, JSON.stringify(value));
  }
});

test('cleanup-worktree.sh: an explicit null slot is the same as no slot and prints nothing', needsJq, () => {
  const res = runCleanupWithFakeGh({ commit: commitSecondBuild, dirty: secondBuildOutput, beforeWorktree: listFolders(null) });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.doesNotMatch(res.stderr, /worktreeRebuildableFolders in house\.json/);
});

test('cleanup-worktree.sh: without a worktreeRebuildableFolders slot an unlisted second build is refused, as before', () => {
  const res = runCleanupWithFakeGh({ commit: commitSecondBuild, dirty: secondBuildOutput });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.match(res.stderr, /^ {2}dist-web\/$/m);
  assert.doesNotMatch(res.stderr, /worktreeRebuildableFolders in house\.json/);
});

// #1075: a repo can keep hand-saved files in out/, so it is not a built-in
// rebuildable name; a repo whose out/ is build output lists it in the slot.
const commitOutIgnore = (wt) => {
  writeFileSync(join(wt, '.gitignore'), `${IGNORE_RULES}out/\n`);
  execFileSync('git', ['-C', wt, 'add', '.gitignore']);
  execFileSync('git', ['-C', wt, 'commit', '-q', '-m', 'ignore']);
};
const outNotes = (wt) => {
  mkdirSync(join(wt, 'out'));
  writeFileSync(join(wt, 'out', 'notes.md'), 'precious\n');
};

test('cleanup-worktree.sh: a file that exists only in an ignored out/ is refused and kept', () => {
  const res = runCleanupWithFakeGh({ commit: commitOutIgnore, dirty: outNotes });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.match(res.stderr, /^ {2}out\/$/m);
  assert.ok(existsSync(join(res.wt, 'out', 'notes.md')), 'the file must still exist');
});

test('cleanup-worktree.sh: out listed in worktreeRebuildableFolders is deleted and cleanup proceeds', needsJq, () => {
  const res = runCleanupWithFakeGh({
    commit: commitOutIgnore,
    dirty: outNotes,
    beforeWorktree: ({ work }) => writeFileSync(join(work, 'house.json'), JSON.stringify({
      modules: { github: { config: { worktreeRebuildableFolders: ['out'] } } },
    })),
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: a dist/ with files and an empty ignored out/ do not refuse', () => {
  const res = runCleanupWithFakeGh({
    commit: commitOutIgnore,
    dirty: (wt) => {
      mkdirSync(join(wt, 'dist'));
      writeFileSync(join(wt, 'dist', 'b.js'), '2\n');
      mkdirSync(join(wt, 'out'));
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: --delete-ignored removes a worktree with a file in out/ and lists out/', () => {
  const res = runCleanupWithFakeGh({ commit: commitOutIgnore, dirty: outNotes, args: ['--delete-ignored'] });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /these ignored files will be deleted[^]*out\//);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: an ignored file byte-identical to the main checkout copy does not refuse', () => {
  const res = runCleanupWithFakeGh({
    commit: commitIgnore,
    beforeWorktree: ({ work }) => writeFileSync(join(work, 'keep-me.log'), 'precious\n'),
    dirty: unsafeLog,
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: an ignored file whose main checkout copy differs is refused', () => {
  const res = runCleanupWithFakeGh({
    commit: commitIgnore,
    beforeWorktree: ({ work }) => writeFileSync(join(work, 'keep-me.log'), 'other\n'),
    dirty: unsafeLog,
  });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.match(res.stderr, /keep-me\.log/);
});

test('cleanup-worktree.sh: an unknown ignored directory is refused, and a path with a space is listed whole', () => {
  const res = runCleanupWithFakeGh({
    commit: commitIgnore,
    dirty: (wt) => {
      mkdirSync(join(wt, 'drafts'));
      writeFileSync(join(wt, 'drafts', 'a.md'), 'draft\n');
      writeFileSync(join(wt, 'my notes.log'), 'n\n');
    },
  });
  assertKept(res, /ignored files that exist nowhere else/);
  assert.match(res.stderr, /^ {2}drafts\/$/m);
  assert.match(res.stderr, /^ {2}my notes\.log$/m);
});

test('cleanup-worktree.sh: --dry-run on a passing case exits 0 and changes nothing', () => {
  const res = runCleanupWithFakeGh({ args: ['--dry-run'] });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /dry run/);
  assert.ok(existsSync(res.wt));
  assert.ok(res.branchPresent);
});

test('cleanup-worktree.sh: --dry-run on a refused case still exits 3', () => {
  assertKept(runCleanupWithFakeGh({ pr: 'open', args: ['--dry-run'] }), /no merged PR/);
});

test('cleanup-worktree.sh: --allow-unmerged removes a clean worktree whose PR is open', () => {
  const res = runCleanupWithFakeGh({ pr: 'open', args: ['--allow-unmerged'] });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: --allow-unmerged still refuses a dirty worktree', () => {
  const res = runCleanupWithFakeGh({
    pr: 'none',
    args: ['--allow-unmerged'],
    dirty: (wt) => writeFileSync(join(wt, 'scratch.txt'), 'z\n'),
  });
  assertKept(res, /uncommitted changes/);
});

test('cleanup-worktree.sh: a failing gh pr list and a failing gh api are refused, naming both', () => {
  assertKept(runCleanupWithFakeGh({ pr: 'fail' }), /gh pr list and gh api both failed for feat\/x, so its PR state cannot be verified/);
});

// #1031: `gh pr list` is refused in a cloud session, so the same state is read from
// the REST list with `gh api`, which answers with whole pull objects.
const pull = (sha, { ref = 'feat/x', repo = 'o/r', state = 'closed', merged = true } = {}) => ({
  state,
  merged_at: merged ? '2026-01-01T00:00:00Z' : null,
  head: { ref, sha, repo: repo === null ? null : { full_name: repo } },
  base: { ref: 'main', repo: { full_name: 'o/r' } },
});
const pages = (...build) => (head) => ({ pages: build.map((page) => page(head)) });
const OTHER_SHA = '0'.repeat(40);

test('cleanup-worktree.sh: with gh pr list failing, a PR gh api reports merged at HEAD is removed, remote branch included', needsJq, () => {
  const res = runCleanupWithFakeGh({ commit: commitFile, pr: 'fail', apiHead: pages((h) => [pull(h)]), pushBranch: true, ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.ok(!res.branchPresent);
  assert.match(ghLog(res), /^api --paginate repos\/o\/r\/pulls\?head=o%3Afeat\/x&state=all&per_page=100 /m);
  assert.match(ghLog(res), /api -X DELETE repos\/o\/r\/git\/refs\/heads\/feat\/x$/m);
  assert.doesNotMatch(originBranches(res), /feat\/x/);
});

for (const [label, entry, refusal] of [
  ['an open PR', (h) => pull(h, { state: 'open', merged: false }), /no merged PR .*PR states found: OPEN/],
  ['a PR closed without a merge', (h) => pull(h, { merged: false }), /no merged PR .*PR states found: CLOSED/],
  ['a PR merged at another head', () => pull(OTHER_SHA), /differs from the merged PR head 0{40}/],
  ['a PR from a same-named branch in a fork', (h) => pull(h, { repo: 'someone/r' }), /PR states found: none/],
  ['a PR whose head repository is gone', (h) => pull(h, { repo: null }), /PR states found: none/],
  ['a PR from another branch, as an ignored head filter returns,', (h) => pull(h, { ref: 'feat/x2' }), /PR states found: none/],
]) {
  test(`cleanup-worktree.sh: with gh pr list failing, ${label} from gh api is refused`, needsJq, () => {
    const res = runCleanupWithFakeGh({ commit: commitFile, pr: 'fail', apiHead: pages((h) => [entry(h)]), pushBranch: true, ghDeletes: true });
    assertKept(res, refusal);
    assert.match(originBranches(res), /feat\/x/);
  });
}

test('cleanup-worktree.sh: the gh api route reads every page, so a merge on the second one counts', needsJq, () => {
  const res = runCleanupWithFakeGh({ pr: 'fail', apiHead: pages(() => [pull(OTHER_SHA)], (h) => [pull(h)]) });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
});

for (const [label, apiHead] of [
  ['an error object', pages(() => ({ message: 'Forbidden', status: '403' }))],
  ['a page that is not JSON', () => ({ raw: '<html>refused</html>\n' })],
]) {
  test(`cleanup-worktree.sh: ${label} from gh api with exit 0 is a failure, never an empty PR list`, needsJq, () => {
    const res = runCleanupWithFakeGh({ pr: 'fail', apiHead });
    assertKept(res, /gh pr list and gh api both failed/);
    assert.doesNotMatch(res.stderr, /Forbidden|<html>/);
  });
}

test('cleanup-worktree.sh: the gh api head filter names the branch percent-encoded', needsJq, () => {
  const branch = 'feat/a#b&c';
  const res = runCleanupWithFakeGh({ branch, pr: 'fail', apiHead: pages((h) => [pull(h, { ref: branch })]) });
  assert.equal(res.status, 0, res.stderr);
  assert.match(ghLog(res), /pulls\?head=o%3Afeat\/a%23b%26c&state=all/);
});

// gh fills in `:owner`, `:repo` and `:branch` too, so a colon before a branch named
// like one of them sends a head filter GitHub cannot parse, and it ignores it.
for (const branch of ['repo-cleanup', 'owner-fix', 'branch-x']) {
  test(`cleanup-worktree.sh: the head filter for ${branch} reaches GitHub intact`, needsJq, () => {
    const res = runCleanupWithFakeGh({ branch, pr: 'fail', apiHead: pages((h) => [pull(h, { ref: branch })]) });
    assert.equal(res.status, 0, res.stderr);
    assert.ok(ghLog(res).includes(`repos/o/r/pulls?head=o%3A${branch}&state=all`), ghLog(res));
  });
}

// An ignored filter answers with every branch's PRs, so only the compare stands
// between another branch's merge and this branch's remote delete. macOS awk under
// a UTF-8 locale calls some different names equal, these two among them.
const hasUtf8Locale = /^en_US\.utf-?8$/im.test(spawnSync('locale', ['-a'], { encoding: 'utf8' }).stdout ?? '');
const needsUtf8Locale = needsJq.skip ? needsJq : hasUtf8Locale ? {} : { skip: 'the en_US.UTF-8 locale is not installed here, so a compare that follows the locale cannot be shown' };

test("cleanup-worktree.sh: another branch's merged PR never deletes this remote branch, under a UTF-8 locale", needsUtf8Locale, () => {
  const res = runCleanupWithFakeGh({
    branch: 'repo-\u2460', pr: 'fail', apiHead: pages((h) => [pull(h, { ref: 'repo-\u2461' })]), commitPr: 'other', commitRef: 'repo-\u2461',
    otherRemote: true, ghDeletes: true, extraEnv: { LC_ALL: 'en_US.UTF-8' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
  assert.match(originBranches(res), /repo-\u2460/);
});

// A push under another name, with the commit-to-PR association still lagging: only
// the merged list can show the merge, and it too is read through gh api.
const mergedListCase = (entry) => runCleanupWithFakeGh({ pr: 'fail', listPr: 'fail', apiHead: pages(() => []), apiClosed: pages((h) => [entry(h)]), pushRef: 'readable/name', ghDeletes: true });

test('cleanup-worktree.sh: with gh pr list failing, the merged list is read through gh api and deletes no remote branch', needsJq, () => {
  const res = mergedListCase((h) => pull(h, { ref: 'readable/name' }));
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
  assert.match(res.stdout, new RegExp(NOTE_BY_COMMIT.source.replace('%REF%', 'readable\\/name')));
  assert.doesNotMatch(ghLog(res), /api -X DELETE/);
  assert.match(originBranches(res), /readable\/name/);
});

for (const [label, entry] of [
  ['unmerged', (h) => pull(h, { ref: 'readable/name', merged: false })],
  ['merged at another head', () => pull(OTHER_SHA, { ref: 'readable/name' })],
  ['from a fork', (h) => pull(h, { ref: 'readable/name', repo: 'someone/r' })],
]) {
  test(`cleanup-worktree.sh: a merged-list entry from gh api that is ${label} is no evidence`, needsJq, () => {
    assertKept(mergedListCase(entry), /PR states found: none/);
  });
}

test('cleanup-worktree.sh: a missing gh is refused with exit 3', () => {
  assertKept(runCleanupWithFakeGh({ noGh: true }), /cannot be verified/);
});

// #584 refuter findings: each of these let lost work through.
test('cleanup-worktree.sh: an untracked file is still refused when status.showUntrackedFiles is no', () => {
  const res = runCleanupWithFakeGh({
    dirty: (wt) => {
      execFileSync('git', ['-C', wt, 'config', 'status.showUntrackedFiles', 'no']);
      writeFileSync(join(wt, 'scratch.txt'), 'z\n');
    },
  });
  assertKept(res, /uncommitted changes/);
  assert.match(res.stderr, /scratch\.txt/);
});

test('cleanup-worktree.sh: a worktree whose status cannot be read is refused', () => {
  const res = runCleanupWithFakeGh({
    dirty: (wt) => {
      const index = execFileSync('git', ['-C', wt, 'rev-parse', '--absolute-git-dir'], { encoding: 'utf8' }).trim();
      writeFileSync(join(index, 'index'), 'not an index\n');
    },
  });
  assertKept(res, /could not read worktree status/);
});

const trackNodeModules = (wt) => {
  mkdirSync(join(wt, 'node_modules'));
  writeFileSync(join(wt, 'node_modules', 't.js'), '1\n');
  execFileSync('git', ['-C', wt, 'add', '-f', 'node_modules/t.js']);
  execFileSync('git', ['-C', wt, 'commit', '-q', '-m', 'track']);
};

test('cleanup-worktree.sh: a tracked file modified under node_modules is refused', () => {
  const res = runCleanupWithFakeGh({
    commit: trackNodeModules,
    dirty: (wt) => writeFileSync(join(wt, 'node_modules', 't.js'), '2\n'),
  });
  assertKept(res, /uncommitted changes/);
});

test('cleanup-worktree.sh: a rename out of node_modules is refused', () => {
  const res = runCleanupWithFakeGh({
    commit: trackNodeModules,
    dirty: (wt) => {
      mkdirSync(join(wt, 'src'));
      execFileSync('git', ['-C', wt, 'mv', 'node_modules/t.js', 'src/t.js']);
    },
  });
  assertKept(res, /uncommitted changes/);
});

test('cleanup-worktree.sh: a skip-worktree entry is refused, since status cannot see edits to it', () => {
  const res = runCleanupWithFakeGh({
    dirty: (wt) => {
      execFileSync('git', ['-C', wt, 'update-index', '--skip-worktree', 'f']);
      writeFileSync(join(wt, 'f'), 'hidden edit\n');
    },
  });
  assertKept(res, /skip-worktree or assume-unchanged/);
});

test('cleanup-worktree.sh: an assume-unchanged entry is refused', () => {
  const res = runCleanupWithFakeGh({
    dirty: (wt) => {
      execFileSync('git', ['-C', wt, 'update-index', '--assume-unchanged', 'f']);
      writeFileSync(join(wt, 'f'), 'hidden edit\n');
    },
  });
  assertKept(res, /skip-worktree or assume-unchanged/);
});

test('cleanup-worktree.sh: a non-cone sparse checkout does not count as a hidden edit', () => {
  const res = runCleanupWithFakeGh({
    commit: (wt) => {
      mkdirSync(join(wt, 'd'));
      writeFileSync(join(wt, 'd', 'a'), '1\n');
      execFileSync('git', ['-C', wt, 'add', 'd/a']);
      execFileSync('git', ['-C', wt, 'commit', '-q', '-m', 'd']);
    },
    dirty: (wt) => execFileSync('git', ['-C', wt, 'sparse-checkout', 'set', '--no-cone', 'd'], { stdio: 'ignore' }),
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: an untracked node_modules holding a path git quotes does not block removal', () => {
  const res = runCleanupWithFakeGh({
    dirty: (wt) => {
      mkdirSync(join(wt, 'node_modules'));
      writeFileSync(join(wt, 'node_modules', 'sp ace.js'), '1\n');
      writeFileSync(join(wt, 'node_modules', 'x.js'), '1\n');
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: gh pr list is asked for more than its default 30 PRs', () => {
  const res = runCleanupWithFakeGh();
  assert.equal(res.status, 0, res.stderr);
  assert.match(readFileSync(join(res.base, 'gh-args.log'), 'utf8'), /pr list .*--limit [0-9]{3,}/);
});

test('cleanup-worktree.sh: the main worktree is refused when its path has a space', () => {
  const res = runCleanupWithFakeGh({ spaceInPath: true, targetMain: true });
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stderr, /refusing to clean up the main worktree/);
});

test('cleanup-worktree.sh: a linked worktree is still removed when the main checkout path has a space', () => {
  const res = runCleanupWithFakeGh({ spaceInPath: true });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(res.wt));
});

test('cleanup-worktree.sh: an unknown flag is a usage error', () => {
  const res = runCleanupWithFakeGh({ args: ['--nope'] });
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stderr, /usage:/);
});

test('cleanup-worktree.sh: refuses to operate on the current (main) checkout', () => {
  const { work } = makeRepoWithOrigin('main');
  const res = spawnSync('bash', [CLEANUP_SH, work], { encoding: 'utf8', cwd: work });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /refusing to clean up the main worktree/);
});

test('cleanup-worktree.sh: refuses when the checkout is not on the (configured) default branch', () => {
  const { work } = makeRepoWithOrigin('main');
  execFileSync('git', ['-C', work, 'checkout', '-q', '-b', 'feature/x']);
  const other = mktemp('house-not-a-worktree-');
  const res = spawnSync('bash', [CLEANUP_SH, other], { encoding: 'utf8', cwd: work });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /must run from the main checkout on main/);
});

test('cleanup-worktree.sh: refuses a path that is not a registered worktree of the repo', () => {
  const { work } = makeRepoWithOrigin('main');
  const other = mktemp('house-not-a-worktree-');
  const res = spawnSync('bash', [CLEANUP_SH, other], { encoding: 'utf8', cwd: work });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /is not a registered worktree/);
});

test('cleanup-worktree.sh: honors house.json defaultBranch for the preflight, not a hardcoded "master"', (t) => {
  const { work } = makeRepoWithOrigin('release');
  writeFileSync(join(work, 'house.json'), JSON.stringify({ defaultBranch: 'release' }));
  execFileSync('git', ['-C', work, 'add', 'house.json']);
  execFileSync('git', ['-C', work, 'commit', '-q', '-m', 'add house.json']);

  if (spawnSync('sh', ['-c', 'command -v jq']).status !== 0) {
    t.skip('jq not installed here, so the house.json-driven branch resolution check does not run; it runs on CI, whose ubuntu runners ship jq');
    return;
  }

  execFileSync('git', ['-C', work, 'checkout', '-q', '-b', 'feature/x']);
  const other = mktemp('house-not-a-worktree-');
  const res = spawnSync('bash', [CLEANUP_SH, other], { encoding: 'utf8', cwd: work });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /must run from the release checkout on release/);
});

// resolve_kill_list is defined before the script's teardown body and the
// script returns early when sourced (BASH_SOURCE[0] != $0), so a test can
// source it and call the function directly without triggering the teardown.
function sourceAndResolveKillList(cwd, env, bashBin) {
  // spawnSync resolves the executable itself against `env.PATH` when `env`
  // is overridden, so a test that strips PATH down to a single directory
  // must give the bash binary's absolute path rather than the bare name.
  return spawnSync(bashBin || 'bash', ['-c', `source "${CLEANUP_SH}"; resolve_kill_list`], {
    encoding: 'utf8',
    cwd,
    env: env || process.env,
  });
}

test('cleanup-worktree.sh: resolve_kill_list defaults to node and npm without a worktreeKillProcesses slot', () => {
  const { work } = makeRepoWithOrigin('main');
  const res = sourceAndResolveKillList(work);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, 'node\nnpm\n');
});

test('cleanup-worktree.sh: resolve_kill_list honors house.json worktreeKillProcesses slot', (t) => {
  const { work } = makeRepoWithOrigin('main');
  writeFileSync(join(work, 'house.json'), JSON.stringify({
    modules: { github: { config: { worktreeKillProcesses: ['deno', 'vite'] } } },
  }));

  if (spawnSync('sh', ['-c', 'command -v jq']).status !== 0) {
    t.skip('jq not installed here, so the house.json-driven kill-list resolution check does not run; it runs on CI, whose ubuntu runners ship jq');
    return;
  }

  const res = sourceAndResolveKillList(work);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, 'deno\nvite\n');
});

test('cleanup-worktree.sh: resolve_kill_list falls back to the default without jq on PATH', () => {
  const { work } = makeRepoWithOrigin('main');
  writeFileSync(join(work, 'house.json'), JSON.stringify({
    modules: { github: { config: { worktreeKillProcesses: ['deno', 'vite'] } } },
  }));

  // A PATH containing only git (via a symlink), so `command -v jq` fails
  // inside the script the same way it would on a machine without jq
  // installed, while `git rev-parse --show-toplevel` still resolves.
  const gitPath = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const binDir = mktemp('house-nobin-');
  execFileSync('ln', ['-s', gitPath, join(binDir, 'git')]);

  const res = sourceAndResolveKillList(work, { ...process.env, PATH: binDir }, '/bin/bash');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, 'node\nnpm\n');
});

test('cleanup-worktree.sh: resolve_kill_list falls back to the default and warns when the slot is not an array', (t) => {
  const { work } = makeRepoWithOrigin('main');
  writeFileSync(join(work, 'house.json'), JSON.stringify({
    modules: { github: { config: { worktreeKillProcesses: { not: 'an array' } } } },
  }));

  if (spawnSync('sh', ['-c', 'command -v jq']).status !== 0) {
    t.skip('jq not installed here, so the non-array kill-list resolution check does not run; it runs on CI, whose ubuntu runners ship jq');
    return;
  }

  const res = sourceAndResolveKillList(work);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, 'node\nnpm\n');
  assert.match(res.stderr, /worktreeKillProcesses/);
});

test('cleanup-worktree.sh: resolve_kill_list honors an explicit empty array as "kill nothing"', (t) => {
  const { work } = makeRepoWithOrigin('main');
  writeFileSync(join(work, 'house.json'), JSON.stringify({
    modules: { github: { config: { worktreeKillProcesses: [] } } },
  }));

  if (spawnSync('sh', ['-c', 'command -v jq']).status !== 0) {
    t.skip('jq not installed here, so the empty-array kill-list resolution check does not run; it runs on CI, whose ubuntu runners ship jq');
    return;
  }

  const res = sourceAndResolveKillList(work);
  assert.equal(res.status, 0, res.stderr);
  // Empty output, not the default: an explicit [] is not overridden, and
  // the scan loop's read-loop then has nothing to match, so the kill step
  // is a no-op.
  assert.equal(res.stdout, '');
});

test('cleanup-worktree.sh: resolve_kill_list keeps only the string entries of a mixed-type array', (t) => {
  const { work } = makeRepoWithOrigin('main');
  writeFileSync(join(work, 'house.json'), JSON.stringify({
    modules: { github: { config: { worktreeKillProcesses: ['node', 123, 'npm', false] } } },
  }));

  if (spawnSync('sh', ['-c', 'command -v jq']).status !== 0) {
    t.skip('jq not installed here, so the mixed-type kill-list resolution check does not run; it runs on CI, whose ubuntu runners ship jq');
    return;
  }

  const res = sourceAndResolveKillList(work);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, 'node\nnpm\n');
});

// #923: Claude Code locks the worktrees it makes, and one --force does not
// remove a locked one. A lock naming a dead process is stale; any other refuses.
const lockWorktree = (reason) => (wt) =>
  execFileSync('git', ['-C', wt, 'worktree', 'lock', ...(reason === undefined ? [] : ['--reason', reason]), wt]);
// A child that has exited and been reaped: its pid names no process.
const deadPid = () => spawnSync(process.execPath, ['--version']).pid;
const isLocked = (res) =>
  /^locked/m.test(execFileSync('git', ['-C', res.work, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' }));

test('cleanup-worktree.sh: a lock naming a dead process is released and the worktree removed (#923)', () => {
  const pid = deadPid();
  const res = runCleanupWithFakeGh({ dirty: lockWorktree(`claude session s (pid ${pid} start Wed Dec 23 01:11:18 2026)`) });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, new RegExp(`pid ${pid}, which is no longer running`));
  assert.match(res.stdout, /git worktree unlock/);
  assert.ok(!existsSync(res.wt));
  assert.ok(!res.branchPresent);
});

test('cleanup-worktree.sh: a live-pid lock is refused, naming the reason and the unlock command, with nothing changed (#923)', () => {
  const reason = `claude agent agent-a1 (pid ${process.pid} start Fri Nov 27 22:37:21 2026)`;
  const res = runCleanupWithFakeGh({ dirty: lockWorktree(reason) });
  assertKept(res, /is locked/);
  assert.ok(res.stderr.includes(reason), res.stderr);
  assert.match(res.stderr, /git worktree unlock \S+\/wt$/m);
  assert.doesNotMatch(res.stdout, /scanning for processes/);
  assert.ok(isLocked(res), 'the lock must remain');
});

// The process scan kills what runs in the worktree directory itself. The tests
// start their own processes, and list `sleep` as the kill target in house.json.
const hasLsof = spawnSync('sh', ['-c', 'command -v lsof']).status === 0;
const needsLsof = needsJq.skip ? needsJq : hasLsof ? {} : { skip: 'lsof is not installed here, so the script finds no processes' };
const killSleep = ({ work }) => writeFileSync(join(work, 'house.json'), JSON.stringify({
  modules: { github: { config: { worktreeKillProcesses: ['sleep'] } } },
}));

// Runs the cleanup with one process in the worktree and one in each directory
// `elsewhere` names, and reports which of them the script killed.
function runWithProcesses(options, elsewhere = []) {
  const children = [];
  const start = (cwd) => {
    const child = spawn('sleep', ['60'], { cwd, stdio: 'ignore' });
    children.push(child);
    return child.pid;
  };
  let inside;
  let outside;
  try {
    const res = runCleanupWithFakeGh({
      ...options,
      beforeWorktree: killSleep,
      dirty: (wt) => {
        inside = start(wt);
        outside = elsewhere.map((dir) => {
          const cwd = join(dirname(wt), dir);
          mkdirSync(cwd, { recursive: true });
          return start(cwd);
        });
      },
    });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const killed = [...res.stdout.matchAll(/killing .* \(pid (\d+)\)/g)].map((m) => Number(m[1]));
    return { res, inside, outside, killed };
  } finally {
    for (const child of children) child.kill('SIGKILL');
  }
}

for (const [label, wtName, extraEnv] of [
  ['a space', 'my wt', {}],
  ['a backslash', 'wt\\back', {}],
  ['a non-ASCII character, in the C locale,', 'wt-\u00e9', { LC_ALL: 'C' }],
]) {
  test(`cleanup-worktree.sh: a process in a worktree whose path holds ${label} is found`, needsLsof, () => {
    const { inside, killed } = runWithProcesses({ wtName, extraEnv });
    assert.deepEqual(killed, [inside]);
  });
}

test('cleanup-worktree.sh: only the worktree directory is matched, not a sibling a locale calls equal or a subdirectory', needsLsof.skip ? needsLsof : needsUtf8Locale, () => {
  const { inside, killed } = runWithProcesses({ wtName: 'wt-\u2461', extraEnv: { LC_ALL: 'en_US.UTF-8' } }, ['wt-\u2460', 'wt-\u2461/sub']);
  assert.deepEqual(killed, [inside]);
});

// A cloud session may refuse `gh repo view` as it refuses `gh pr list`.
test('cleanup-worktree.sh: with gh repo view failing, the name comes from gh api and the remote branch is deleted', () => {
  const res = runCleanupWithFakeGh({ repoView: 'fail', apiRepo: 'o/r', pushBranch: true, ghDeletes: true });
  assert.equal(res.status, 0, res.stderr);
  assert.match(ghLog(res), /api -X DELETE repos\/o\/r\/git\/refs\/heads\/feat\/x$/m);
  assert.doesNotMatch(originBranches(res), /feat\/x/);
});

for (const [label, apiRepo] of [['fails too', 'fail'], ['answers something other than owner/name', 'o/r/x']]) {
  test(`cleanup-worktree.sh: with gh repo view failing and gh api one that ${label}, the branch stays and the command is printed`, () => {
    const res = runCleanupWithFakeGh({ repoView: 'fail', apiRepo, pushBranch: true, ghDeletes: true });
    assert.equal(res.status, 0, res.stderr);
    assert.ok(!existsSync(res.wt));
    assert.doesNotMatch(ghLog(res), /api -X DELETE/);
    assert.match(originBranches(res), /feat\/x/);
    assert.match(res.stdout, /remote branch not deleted: neither gh repo view nor gh api gave the repository's name/);
    assert.ok(res.stdout.includes('    gh api -X DELETE repos/{owner}/{repo}/git/refs/heads/feat/x\n'), res.stdout);
  });
}

test('cleanup-worktree.sh: without gh the branch stays, and the printed command names it for gh to fill in', () => {
  const res = runCleanupWithFakeGh({ noGh: true, args: ['--allow-unmerged'], pushBranch: true });
  assert.equal(res.status, 0, res.stderr);
  assert.match(originBranches(res), /feat\/x/);
  assert.ok(res.stdout.includes('    gh api -X DELETE repos/{owner}/{repo}/git/refs/heads/feat/x\n'), res.stdout);
});

// The lock is found by the worktree's path. A sibling listed first, whose name the
// locale calls equal, must not lend its stale lock to a worktree still in use.
test("cleanup-worktree.sh: a sibling's stale lock never releases this worktree's live one, under a UTF-8 locale", needsUtf8Locale, () => {
  const res = runCleanupWithFakeGh({
    wtName: 'wt-\u2461',
    beforeWorktree: ({ work, base }) => {
      const sibling = join(base, 'wt-\u2460');
      execFileSync('git', ['-C', work, 'worktree', 'add', '-q', '-b', 'sibling', sibling]);
      lockWorktree(`claude session s (pid ${deadPid()} start Wed Dec 23 01:11:18 2026)`)(sibling);
    },
    dirty: lockWorktree(`claude agent agent-a1 (pid ${process.pid} start Fri Nov 27 22:37:21 2026)`),
    extraEnv: { LC_ALL: 'en_US.UTF-8' },
  });
  assertKept(res, /is locked .*is still running/);
});

test('cleanup-worktree.sh: a lock with no pid, or no reason, is refused and kept (#923)', () => {
  for (const reason of [`on a USB drive, ticket ${deadPid()}`, undefined]) {
    const res = runCleanupWithFakeGh({ dirty: lockWorktree(reason) });
    assertKept(res, /is locked.*names no process/);
    assert.ok(res.stderr.includes(reason ?? 'no reason given'), res.stderr);
    assert.match(res.stderr, /git worktree unlock \S+\/wt$/m);
    assert.ok(isLocked(res), 'the lock must remain');
  }
});

test('cleanup-worktree.sh: a dead-pid lock stays in place on --dry-run and when another check refuses (#923)', () => {
  const lock = lockWorktree(`claude session s (pid ${deadPid()} start Wed Dec 23 01:11:18 2026)`);
  const dry = runCleanupWithFakeGh({ dirty: lock, args: ['--dry-run'] });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /would remove/);
  assert.ok(isLocked(dry), 'a dry run changes nothing');
  const refused = runCleanupWithFakeGh({ pr: 'open', dirty: lock });
  assertKept(refused, /no merged PR/);
  assert.ok(isLocked(refused), 'a refused run changes nothing');
});
