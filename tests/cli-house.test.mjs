// Black-box tests for the house CLI (plugins/house/scripts/house).
//
// Every test copies the REAL CLI file into a throwaway FIXTURE plugin dir
// (its own modules/, payload/, .claude-plugin/) and invokes it as a
// subprocess against a throwaway TARGET git repo, so module-source
// resolution ("<scriptdir>/../modules/*/module.json", relative to the
// script's own location) is genuinely exercised rather than assumed.
//
// This file deliberately does NOT read from or depend on
// plugins/house/modules/**, plugins/house/skills/**,
// plugins/house/templates/**, or docs/decisions/** -- those trees are
// written by a separate, concurrent workflow. The fixture below is a
// minimal, self-contained stand-in: two modules (one "on" with literal
// paths, one "detect" with a single "$slot" path) plus a tiny fake
// payload/check.mjs that just exits 0.

import './tmp-sandbox.mjs';
import { test as nodeTest, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, symlinkSync, readdirSync,
  chmodSync, existsSync, statSync, rmSync, realpathSync, lstatSync, cpSync, renameSync,
} from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import nodePath, { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildFacts, renderBlock, splice } from '../scripts/gen-module-facts.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REAL_CLI_SRC = join(HERE, '..', 'plugins', 'house', 'scripts', 'house');
const SCHEMA_PATH = join(HERE, '..', 'plugins', 'house', 'schema', 'house.schema.json');
const SCHEMA = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));

// Every test here spawns the CLI synchronously, so node:test cannot overlap them
// inside one process and the file was the longest of the suite. The tests are
// dealt round-robin across SHARDS processes instead: this file runs shard 0, and
// cli-house.shard<n>.test.mjs imports it as `?shard=<n>` for the rest. Each test
// builds its own throwaway repos, so none depends on another. A missing shard
// file would drop its tests silently, so shard 0 refuses to run without them.
// Except for the read-only groups under sharedFixtureGroup below, no test
// shares a fixture with another.
const SHARDS = 4;
const SHARD = Number(new URL(import.meta.url).searchParams.get('shard') ?? 0);
if (SHARD === 0) {
  for (let n = 1; n < SHARDS; n++) {
    if (!existsSync(join(dirname(fileURLToPath(import.meta.url)), `cli-house.shard${n}.test.mjs`))) {
      throw new Error(`tests/cli-house.shard${n}.test.mjs is missing: its share of the CLI tests would not run`);
    }
  }
}
// Run alone, this file is only its share and looks complete; say so every time.
if (SHARD === 0) {
  console.log(`# cli-house: this file is shard 0 of ${SHARDS}; run node --test tests/cli-house*.test.mjs for all`);
}
let registered = 0;
const test = (...args) => (registered++ % SHARDS === SHARD ? nodeTest(...args) : undefined);

// A few groups of tests only read one fixture, so they build it once. Dealt
// round-robin, each test of a group would land in its own process and build
// it anyway, so a group takes one slot and all its tests run in one shard.
// The fixture is built on first use, in the shard that runs the group only.
// A group shares only what none of its tests writes: each test's own input
// (a log, a binary) stays its own.
function sharedFixtureGroup(build) {
  const slot = registered++ % SHARDS;
  let built;
  const fixture = () => (built ??= build());
  const groupTest = (...args) => (slot === SHARD ? nodeTest(...args) : undefined);
  return { test: groupTest, fixture };
}

const CLEANUP_DIRS = [];
after(() => {
  for (const d of CLEANUP_DIRS) { try { rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
});

function sha256Hex(s) { return createHash('sha256').update(s, 'utf8').digest('hex'); }

function writeTree(baseDir, files) {
  for (const [p, body] of Object.entries(files)) {
    const abs = join(baseDir, p);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, body);
  }
}

const ALPHA_BODY = `# Alpha rules

## Do the thing
Anchor: none (because fixture)

Body text for alpha.

## Don't
Anchor: none (because fixture)

Don't do the bad thing.
`;

const BETA_BODY = `# Beta rules

## Detect the thing
Anchor: none (because fixture)

Beta body text.

## Don't
Anchor: none (because fixture)

Don't do the bad thing either.
`;

const FAKE_CHECK_MJS = `#!/usr/bin/env node
// Fixture stand-in for payload/check.mjs: always exits 0, no real checks.
console.log('fake house check: ok');
process.exit(0);
`;

const DOCS_BODY = `# Docs rules

## Scan the thing
Anchor: none (because fixture)

Docs body text.

## Don't
Anchor: none (because fixture)

Don't do the bad thing either.
`;

/**
 * Build a throwaway fixture plugin dir: modules/alpha (default "on",
 * literal defaultPaths), modules/beta (default "detect", a single "$slot"
 * defaultPaths entry), a fake payload/check.mjs, a fake plugin.json (version
 * 9.9.9), and a COPY of the real CLI at scripts/house so source resolution
 * (<scriptdir>/../modules, <scriptdir>/../.claude-plugin/plugin.json) is
 * exercised against this fixture, not the real house package.
 *
 * `withDocsModule`: also write modules/docs (default "on"), the one name
 * `buildProposedManifest` special-cases for its probe-derived config
 * (docsConfigFromProbe). Opt-in, kept out of the two default fixture
 * modules, so only the tests that need it pay for the extra module in
 * house.json.
 */
function buildFixturePlugin({ withDocsModule = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'house-fixture-'));
  CLEANUP_DIRS.push(dir);
  const modules = {
    '.claude-plugin/plugin.json': `${JSON.stringify({ name: 'house', version: '9.9.9' }, null, 2)}\n`,
    'payload/check.mjs': FAKE_CHECK_MJS,
    'modules/alpha/module.json': `${JSON.stringify({
      name: 'alpha', default: 'on', rules: ['rules/alpha.md'], files: [], configSlots: [],
      defaultPaths: ['src/**', 'scripts/**'],
    }, null, 2)}\n`,
    'modules/alpha/rules/alpha.md': ALPHA_BODY,
    // `depth` declares a non-empty default (3) and nothing in defaultPaths
    // ever reads it; it exists so a test can prove init writes {} even for a
    // slot whose own spec says its default is not an empty array.
    'modules/beta/module.json': `${JSON.stringify({
      name: 'beta', default: 'detect', rules: ['rules/beta.md'], files: [],
      configSlots: ['slot', { name: 'depth', default: 3 }],
      defaultPaths: ['$slot'],
    }, null, 2)}\n`,
    'modules/beta/rules/beta.md': BETA_BODY,
  };
  if (withDocsModule) {
    modules['modules/docs/module.json'] = `${JSON.stringify({
      name: 'docs', default: 'on', rules: ['rules/docs.md'], files: [],
      configSlots: ['roots', 'haystackDirs'],
      defaultPaths: ['$roots'],
    }, null, 2)}\n`;
    modules['modules/docs/rules/docs.md'] = DOCS_BODY;
  }
  writeTree(dir, modules);
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  const cliPath = join(dir, 'scripts', 'house');
  copyFileSync(REAL_CLI_SRC, cliPath);
  chmodSync(cliPath, 0o755);
  return { dir, cliPath };
}

/** Throwaway git repo to act as the --repo target. */
// The default target carries a src/ and scripts/ file so the fixture alpha
// module's `src/**` and `scripts/**` globs match at least one tracked file and
// survive render's drop-zero-match filter (F1b). A test that wants a bare repo
// passes its own files.
function buildTargetRepo(files = { 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n' }, prefix = 'house-repo-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  CLEANUP_DIRS.push(dir);
  writeTree(dir, files);
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '-q'], { cwd: dir });
  execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'add', '-A'], { cwd: dir });
  execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'init', '--allow-empty'], { cwd: dir });
  return dir;
}

function commitAll(dir, message = 'update') {
  execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'add', '-A'], { cwd: dir });
  execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '-q', '-m', message, '--allow-empty'], { cwd: dir });
}

/**
 * Run the fixture CLI as a real subprocess. Returns {code, out, err}.
 *
 * Every call gets its own throwaway CLAUDE_CONFIG_DIR unless the caller
 * passes one in `env`: doctor now reads an InstructionsLoaded log under
 * <CLAUDE_CONFIG_DIR>/house/instructions-loaded/, and without this a run
 * here could read (or, via the hook tests, write) the real machine's own
 * log. Sandboxed on every call, not just doctor's, since it costs nothing
 * for the commands that never look at it.
 */
function runCli(cliPath, args, env = {}) {
  let configDir = env.CLAUDE_CONFIG_DIR;
  if (!configDir) {
    configDir = mkdtempSync(join(tmpdir(), 'house-config-'));
    CLEANUP_DIRS.push(configDir);
  }
  // Doctor also looks at machine state under HOME (the installed Claude Code
  // binary, for the deep-research fork's native-body check), so it gets a
  // throwaway HOME too unless the caller supplies one.
  let home = env.HOME;
  if (!home && args[0] === 'doctor') {
    home = mkdtempSync(join(tmpdir(), 'house-home-'));
    CLEANUP_DIRS.push(home);
  }
  const res = spawnSync(process.execPath, [cliPath, ...args], {
    encoding: 'utf8',
    // A refused local port unless the test injects a fixture: no test reaches the real releases API.
    env: { HOUSE_RELEASES_URL: 'http://127.0.0.1:1/', ...process.env, ...env, ...(home ? { HOME: home } : {}), CLAUDE_CONFIG_DIR: configDir },
  });
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
}

function writeHouseJson(repo, data) {
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  commitAll(repo, 'house.json');
}

const BASE_HOUSE_JSON = {
  version: '9.9.9',
  defaultBranch: 'main',
  branchPolicy: 'pr',
  protectedBranches: ['master', 'main'],
};

// ── init ─────────────────────────────────────────────────────────────────

test('init: refuses when house.json already exists', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'house.json': '{}\n' });
  const { code, err, out } = runCli(cliPath, ['init', '--repo', repo]);
  assert.equal(code, 1);
  assert.match(`${err}${out}`, /house\.json/);
  assert.match(err, /already exists/);
});

test('init --apply writes a schema-shaped house.json with probed modules', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo({ 'README.md': '# hi\n' });
  const { code } = runCli(cliPath, ['init', '--repo', repo, '--apply']);
  assert.equal(code, 0);

  const houseJsonPath = join(repo, 'house.json');
  assert.ok(existsSync(houseJsonPath));
  const data = JSON.parse(readFileSync(houseJsonPath, 'utf8'));

  // Schema-driven structural checks (plugins/house/schema/house.schema.json)
  for (const req of SCHEMA.required) assert.ok(req in data, `missing required key \`${req}\``);
  for (const key of Object.keys(data)) assert.ok(key in SCHEMA.properties, `unknown top-level key \`${key}\` not declared in the schema`);
  assert.match(data.version, new RegExp(SCHEMA.properties.version.pattern));
  assert.equal(data.version, '9.9.9'); // pulled from the fixture's plugin.json
  assert.equal(data.branchPolicy, 'pr');
  assert.deepEqual(data.protectedBranches, ['master', 'main']);
  // No origin remote: falls back to the repo's actual current branch. Not
  // hardcoded to "main" -- older `git` (pre-2.28, no init.defaultBranch
  // support) creates "master" here regardless of the -c flag in
  // buildTargetRepo(), so ask git itself what it actually named it.
  const actualBranch = execFileSync('git', ['-C', repo, 'branch', '--show-current'], { encoding: 'utf8' }).trim();
  assert.equal(data.defaultBranch, actualBranch);

  // Module probing: alpha is default "on" -> always enabled.
  assert.equal(data.modules.alpha.enabled, true);
  assert.deepEqual(data.modules.alpha.config, {});

  // beta is default "detect" with an unrecognized module name (not
  // "deployment"/"database"): no known probe, so it defaults to disabled.
  // Its config is {}, not its declared slot defaults (`slot: []`, `depth: 3`):
  // a future default reaches this repo instead of freezing today's value.
  assert.equal(data.modules.beta.enabled, false);
  assert.deepEqual(data.modules.beta.config, {});
});

// #883: Claude Code's memory docs name a CLAUDE.md that imports an existing
// AGENTS.md as a supported combination, so a repo that already has one is
// proposed the ADR 0026 shape. A repo without one gets no targets key.
test('init proposes targets claude-code and codex when the repo root has an AGENTS.md, and none otherwise', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'AGENTS.md': '# agents\n' });
  const { code, out } = runCli(cliPath, ['init', '--repo', repo, '--apply']);
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).targets, ['claude-code', 'codex']);
  assert.match(out, /targets: claude-code, codex \(this repo has an AGENTS\.md/);
  const plain = buildTargetRepo({ 'README.md': '# hi\n' });
  const res = runCli(cliPath, ['init', '--repo', plain, '--apply']);
  assert.equal(res.code, 0);
  assert.ok(!('targets' in JSON.parse(readFileSync(join(plain, 'house.json'), 'utf8'))), 'no AGENTS.md: no targets proposed');
  assert.doesNotMatch(res.out, /targets:/);
});

// A configured docs root that matches zero tracked .md files is a hard
// drift finding downstream (check.mjs's "zero-match root" check), not a
// warning, so proposing one at init would hand a fresh adopter a failing
// gate for a directory that merely happens to exist.
test('init --apply proposes no docs root for a docs/ directory holding no markdown', () => {
  const { cliPath } = buildFixturePlugin({ withDocsModule: true });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'docs/image.txt': 'not markdown\n' });
  const { code } = runCli(cliPath, ['init', '--repo', repo, '--apply']);
  assert.equal(code, 0);
  const data = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  assert.deepEqual(data.modules.docs.config.roots, [], 'docs/ exists but has no .md file anywhere under it');
});

test('init --apply proposes the docs root once a markdown file exists anywhere under it', () => {
  const { cliPath } = buildFixturePlugin({ withDocsModule: true });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'docs/nested/note.md': '# note\n' });
  const { code } = runCli(cliPath, ['init', '--repo', repo, '--apply']);
  assert.equal(code, 0);
  const data = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  assert.deepEqual(data.modules.docs.config.roots, ['docs'], 'a nested .md file is enough to qualify the directory');
});

// #265: init says where haystackDirs came from, and never rewrites house.json.
test('init seeds haystackDirs from the code dirs it finds and says so in the plan', () => {
  const { cliPath } = buildFixturePlugin({ withDocsModule: true });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'scripts/x.mjs': 'process.env.FOO_KEY;\n' });
  const { code, out } = runCli(cliPath, ['init', '--repo', repo, '--apply']);
  assert.equal(code, 0);
  const data = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  assert.deepEqual(data.modules.docs.config.haystackDirs, ['scripts']);
  assert.match(out, /haystackDirs: scripts \(code dirs found in this repo/);
});

test('init leaves an existing house.json untouched, an explicit empty haystackDirs included', () => {
  const { cliPath } = buildFixturePlugin({ withDocsModule: true });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'scripts/x.mjs': 'x\n' });
  const body = `${JSON.stringify({ modules: { docs: { enabled: true, config: { haystackDirs: [] } } } }, null, 2)}\n`;
  writeFileSync(join(repo, 'house.json'), body);
  const { code } = runCli(cliPath, ['init', '--repo', repo, '--apply']);
  assert.equal(code, 1);
  assert.equal(readFileSync(join(repo, 'house.json'), 'utf8'), body);
});

// ── render ───────────────────────────────────────────────────────────────

test('render: requires house.json (exit 2 when absent)', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  const { code, err } = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(code, 2);
  assert.match(err, /house\.json/);
});

test('render dry-run prints the plan and writes nothing', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  const { code, out } = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(code, 0);
  assert.match(out, /create\s+\.claude\/rules\/house\/alpha\.md/);
  // beta is disabled after init (generic detect module, no probe match), so
  // it does not appear in the plan at all.
  assert.doesNotMatch(out, /beta\.md/);

  assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', 'alpha.md')), 'dry run must not write the rule file');
  assert.ok(!existsSync(join(repo, '.house')), 'dry run must not create .house/');
});

test('render --apply vendors a rule with paths: frontmatter, the managed header, the correct body hash, and writes lock/INDEX/check.mjs', () => {
  const { cliPath, dir: fixtureDir } = buildFixturePlugin();
  const repo = buildTargetRepo();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  const { code } = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(code, 0);

  const ruleFile = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  assert.ok(existsSync(ruleFile));
  const content = readFileSync(ruleFile, 'utf8');
  const lines = content.split('\n');

  // paths: frontmatter, expanded from alpha's literal defaultPaths.
  assert.equal(lines[0], '---');
  assert.equal(lines[1], 'paths:');
  assert.equal(lines[2], '  - "src/**"');
  assert.equal(lines[3], '  - "scripts/**"');
  assert.equal(lines[4], '---');

  // Managed header: one line, exact format, with a correct body-sha256.
  const header = lines[5];
  const expectedBodyHash = sha256Hex(ALPHA_BODY);
  const expectedHeader = `<!-- house-managed v9.9.9 module=alpha source=modules/alpha/rules/alpha.md body-sha256=${expectedBodyHash} DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->`;
  assert.equal(header, expectedHeader);

  // Then the source body verbatim.
  const bodyStart = content.indexOf(`${header}\n`) + header.length + 1;
  assert.equal(content.slice(bodyStart), ALPHA_BODY);

  // .house/check.mjs is vendored byte-identical to the fixture's payload.
  const vendoredCheck = readFileSync(join(repo, '.house', 'check.mjs'), 'utf8');
  const sourceCheck = readFileSync(join(fixtureDir, 'payload', 'check.mjs'), 'utf8');
  assert.equal(vendoredCheck, sourceCheck);

  // .house/lock.json: {"files":[{path,module,source,bodySha256}]}
  const lock = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'));
  assert.ok(Array.isArray(lock.files));
  const alphaEntry = lock.files.find((e) => e.path === '.claude/rules/house/alpha.md');
  assert.ok(alphaEntry);
  assert.equal(alphaEntry.module, 'alpha');
  assert.equal(alphaEntry.source, 'modules/alpha/rules/alpha.md');
  assert.match(alphaEntry.bodySha256, /^[0-9a-f]{64}$/);

  // .house/INDEX.md names the file and its ## headings.
  const index = readFileSync(join(repo, '.house', 'INDEX.md'), 'utf8');
  assert.match(index, /\.claude\/rules\/house\/alpha\.md/);
  assert.match(index, /Do the thing/);
  assert.match(index, /Don't/);
});

test('render: a hand-edited vendored body is refused (naming the path), and --force-managed overwrites it', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  runCli(cliPath, ['render', '--repo', repo, '--apply']);

  const ruleFile = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  const original = readFileSync(ruleFile, 'utf8');
  writeFileSync(ruleFile, `${original}\nhand-edited line\n`);

  // A second file we can prove is untouched by the all-or-nothing refusal.
  const checkFile = join(repo, '.house', 'check.mjs');
  const checkBefore = readFileSync(checkFile, 'utf8');
  const checkMtimeBefore = statSync(checkFile).mtimeMs;

  const refused = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.out, /REFUSE/);
  assert.match(refused.out, /\.claude\/rules\/house\/alpha\.md/);

  // All-or-nothing: nothing was written, not even the unrelated clean file.
  assert.equal(readFileSync(ruleFile, 'utf8'), `${original}\nhand-edited line\n`);
  assert.equal(readFileSync(checkFile, 'utf8'), checkBefore);
  assert.equal(statSync(checkFile).mtimeMs, checkMtimeBefore);

  const forced = runCli(cliPath, ['render', '--repo', repo, '--apply', '--force-managed', '.claude/rules/house/alpha.md']);
  assert.equal(forced.code, 0);
  assert.equal(readFileSync(ruleFile, 'utf8'), original);
});

test('#910 render, enable and disable refuse a lock with conflict markers and write nothing; with no lock render adopts', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  runCli(cliPath, ['render', '--repo', repo, '--apply']);
  commitAll(repo, 'adopt');

  const lockPath = join(repo, '.house', 'lock.json');
  const lock = readFileSync(lockPath, 'utf8');
  writeFileSync(lockPath, `<<<<<<< HEAD\n${lock}=======\n${lock}>>>>>>> main\n`);
  const tree = () => ['status --porcelain --untracked-files=all', 'diff']
    .map((a) => execFileSync('git', a.split(' '), { cwd: repo, encoding: 'utf8' })).join('\n');
  const before = tree();

  for (const cmd of [['render'], ['enable', 'beta'], ['disable', 'alpha', '--why', 'x']]) {
    for (const apply of [[], ['--apply']]) {
      const args = [...cmd, '--repo', repo, ...apply];
      const r = runCli(cliPath, args);
      assert.equal(r.code, 2, `${args.join(' ')}: ${r.out}${r.err}`);
      assert.match(r.err, /lock\.json is not valid JSON.*merge conflict markers.*nothing was written/);
      assert.match(r.err, /either side.*`house render`/, 'names the way out');
      assert.equal(tree(), before, `${args.join(' ')} wrote something`);
    }
  }

  rmSync(lockPath);
  const adopted = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(adopted.code, 0, adopted.out + adopted.err);
  assert.ok(Array.isArray(JSON.parse(readFileSync(lockPath, 'utf8')).files));
});

test('render: a rule whose $slot expands to an empty config is skipped and reported, not written', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  writeHouseJson(repo, {
    ...BASE_HOUSE_JSON,
    modules: {
      alpha: { enabled: true, config: {} },
      beta: { enabled: true, config: { slot: [] } }, // enabled, but its only defaultPaths entry is "$slot" and the slot is empty
    },
  });

  const { code, out } = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(code, 0); // a skip is not a refusal
  assert.match(out, /skip\s+\.claude\/rules\/house\/beta\.md/);
  assert.match(out, /config slot|matched no file/);
  assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', 'beta.md')));
  // alpha, unaffected, still renders.
  assert.ok(existsSync(join(repo, '.claude', 'rules', 'house', 'alpha.md')));
});

test('render --apply is idempotent: a second run changes no file content or mtime', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  runCli(cliPath, ['render', '--repo', repo, '--apply']);

  const files = [
    join(repo, '.claude', 'rules', 'house', 'alpha.md'),
    join(repo, '.claude', 'rules', 'house', 'all-rules.md'),
    join(repo, '.house', 'lock.json'),
    join(repo, '.house', 'INDEX.md'),
    join(repo, '.house', 'check.mjs'),
    join(repo, 'house.json'),
  ];
  const before = files.map((f) => ({ f, mtime: statSync(f).mtimeMs, content: readFileSync(f, 'utf8') }));

  const second = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(second.code, 0);

  for (const b of before) {
    assert.equal(readFileSync(b.f, 'utf8'), b.content, `${b.f} content changed on an idempotent re-render`);
    assert.equal(statSync(b.f).mtimeMs, b.mtime, `${b.f} was rewritten (mtime changed) on an idempotent re-render`);
  }
});

// ── doctor ───────────────────────────────────────────────────────────────

test('doctor: prints the effective branch guard in each of the three states, and exits 0 always', () => {
  const { cliPath } = buildFixturePlugin();

  // 1) A substantive repo-local hook is reported as the repo guard, with the
  // caveat that the plugin hook also enforces (#583).
  const repoA = buildTargetRepo();
  mkdirSync(join(repoA, '.claude', 'hooks'), { recursive: true });
  writeFileSync(join(repoA, '.claude', 'hooks', 'no-direct-master.sh'), '#!/usr/bin/env bash\necho blocked >&2\nexit 2\n');
  const a = runCli(cliPath, ['doctor', '--repo', repoA]);
  assert.equal(a.code, 0);
  assert.match(a.out, /effective branch guard:\s*repo/);
  assert.match(a.out, /caveat: the plugin hook also enforces under branchPolicy "pr"/);
  assert.match(a.out, /drops the whole \.claude\/settings\.json/);

  // 1a) An `exit 0` stub does nothing: not `repo`, falls through to the policy,
  // and doctor names the stub (#583). The same file the checker calls a stub.
  const repoA0 = buildTargetRepo();
  writeHouseJson(repoA0, { ...BASE_HOUSE_JSON, modules: {} });
  mkdirSync(join(repoA0, '.claude', 'hooks'), { recursive: true });
  writeFileSync(join(repoA0, '.claude', 'hooks', 'no-direct-master.sh'), '#!/usr/bin/env bash\nexit 0\n');
  const a0 = runCli(cliPath, ['doctor', '--repo', repoA0]);
  assert.equal(a0.code, 0);
  assert.doesNotMatch(a0.out, /effective branch guard:\s*repo/);
  assert.match(a0.out, /effective branch guard:\s*plugin/);
  assert.match(a0.out, /no-direct-master\.sh has no substantive line/);
  assert.equal(JSON.parse(runCli(cliPath, ['doctor', '--json', '--repo', repoA0]).out).stubGuardScript, true);

  // 1b) A settings.json with a non-empty PreToolUse hook counts as "repo";
  // a bare `hooks` key, or a PostToolUse-only block, does NOT (doctor must
  // not report a repo guard that is not one).
  const repoA2 = buildTargetRepo();
  writeHouseJson(repoA2, { ...BASE_HOUSE_JSON, modules: {} });
  mkdirSync(join(repoA2, '.claude'), { recursive: true });
  writeFileSync(join(repoA2, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'x' }] }] } }, null, 2));
  const a2 = runCli(cliPath, ['doctor', '--repo', repoA2]);
  assert.equal(a2.code, 0);
  assert.match(a2.out, /effective branch guard:\s*repo/);
  for (const notAGuard of [{ hooks: {} }, { hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [] }] } }, { hooks: { PreToolUse: [] } }]) {
    writeFileSync(join(repoA2, '.claude', 'settings.json'), JSON.stringify(notAGuard, null, 2));
    const r = runCli(cliPath, ['doctor', '--repo', repoA2]);
    assert.match(r.out, /effective branch guard:\s*plugin/, `${JSON.stringify(notAGuard)} is not a repo guard`);
  }

  // 2) No repo hook, house.json present with branchPolicy "pr" -> "plugin".
  const repoB = buildTargetRepo();
  writeHouseJson(repoB, { ...BASE_HOUSE_JSON, modules: {} });
  const b = runCli(cliPath, ['doctor', '--repo', repoB]);
  assert.equal(b.code, 0);
  assert.match(b.out, /effective branch guard:\s*plugin/);
  assert.match(b.out, /caveat/i); // the "assumes the plugin is enabled" note

  // 3) No repo hook, house.json present with branchPolicy "direct" -> explicit NONE.
  const repoC = buildTargetRepo();
  writeHouseJson(repoC, { ...BASE_HOUSE_JSON, branchPolicy: 'direct', modules: {} });
  const c = runCli(cliPath, ['doctor', '--repo', repoC]);
  assert.equal(c.code, 0);
  assert.match(c.out, /effective branch guard:\s*NONE \(branchPolicy direct\)/);

  // 4) No repo hook, no house.json at all -> fail-open NONE.
  const repoD = buildTargetRepo();
  const d = runCli(cliPath, ['doctor', '--repo', repoD]);
  assert.equal(d.code, 0);
  assert.match(d.out, /effective branch guard:\s*NONE \(fail-open: no house\.json\)/);
});

// #305: the pin check compares house.json with the loaded plugin, never with
// upstream, so a pinned install never learns it is behind. The release line is
// advisory: it never changes the exit code and never blocks when offline.
function releasesFixture(body) {
  const dir = mkdtempSync(join(tmpdir(), 'house-releases-'));
  CLEANUP_DIRS.push(dir);
  const file = join(dir, 'releases.json');
  writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
  return file;
}
const rel = (tag, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, ...extra });

test('#305 doctor: prints how many releases the installed plugin is behind', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  const file = releasesFixture([rel('v10.0.1'), rel('v10.0.0', { prerelease: true }), rel('v9.9.10', { draft: true }), rel('v9.9.9'), rel('v9.9.8')]);
  const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_FIXTURE: file });
  assert.equal(r.code, 0);
  assert.match(r.out, /^latest release v10\.0\.1; installed v9\.9\.9 \(1 behind\)$/m);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], { HOUSE_RELEASES_FIXTURE: file }).out);
  assert.equal(j.latestRelease.latest, '10.0.1');
  assert.equal(j.latestRelease.behind, 1);
});

// #711: the recommended-packages advice. A small catalogue of the vendored shape; the real one is
// pinned in tests/module-files-testing.test.mjs and driven line by line in tests/doctor-skill.test.mjs.
const RP_CATALOGUE = JSON.stringify({
  asOf: '2026-12-14',
  entries: [{
    id: 'test-runner',
    recommend: { default: 'node --test', when: { package: 'vitest', range: '^5.1', resolvedMin: '5.1.0' } },
    needs: [{ name: 'module mocking', pattern: 'vi\\.mock\\(', scope: 'tests' }],
    acceptedReasons: ['small suite, no dependencies'],
    limits: ['A text search matches only the vi. spelling.'],
  }],
});
const rpTarget = (files) => buildTargetRepo({
  'README.md': '# hi\n',
  'package.json': JSON.stringify({ devDependencies: { vitest: '^5.1.0' } }),
  'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/vitest': { version: '5.1.2' } } }),
  'tests/a.test.mjs': "import { test } from 'vitest';\ntest('a', () => {});\n",
  ...files,
});

test('#711 doctor --json: recommendedPackages is one row per package root, and a mismatch leaves the exit code 0', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = rpTarget({ '.house/recommended-packages.json': RP_CATALOGUE });
  const r = runCli(cliPath, ['doctor', '--repo', repo, '--json']);
  assert.equal(r.code, 0);
  const { recommendedPackages: rows, next } = JSON.parse(r.out);
  assert.equal(rows.length, 1);
  assert.deepEqual({ ...rows[0], line: undefined }, { root: '.', entry: 'test-runner', state: 'mismatch', runner: 'vitest', declared: '^5.1.0', resolved: '5.1.2', needs: [], recorded: false, line: undefined });
  assert.match(rows[0].line, /^recommended packages, test runner \(\.\): mismatch: runs vitest, but no need for it was found$/);
  assert.ok(next.some((n) => n.startsWith('consider node --test')), 'the action is in next');
  const text = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(text.code, 0);
  assert.ok(text.out.split('\n').includes(rows[0].line), 'the printed line is the one in --json');
});

test('#711 doctor: a repo without the vendored catalogue prints no recommended-packages line and --json says null; the env seam points at another catalogue', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = rpTarget({});
  const bare = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(bare.code, 0);
  assert.doesNotMatch(bare.out, /recommended packages/);
  assert.equal(JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out).recommendedPackages, null);
  const seam = join(mkdtempSync(join(tmpdir(), 'house-rp-')), 'catalogue.json');
  CLEANUP_DIRS.push(dirname(seam));
  writeFileSync(seam, RP_CATALOGUE);
  const rows = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], { HOUSE_RECOMMENDED_PACKAGES_FILE: seam }).out).recommendedPackages;
  assert.equal(rows[0].state, 'mismatch');
  assert.deepEqual(execFileSync('git', ['status', '--short'], { cwd: repo, encoding: 'utf8' }), '', 'doctor wrote nothing in the repo');
});

function fakeClaudeOnPath(out) {
  const bin = mkdtempSync(join(tmpdir(), 'house-claudebin-'));
  CLEANUP_DIRS.push(bin);
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\necho "${out}"\n`, { mode: 0o755 });
  return `${bin}:${process.env.PATH}`;
}

test('#586 doctor: reports the claude-code floor against the running claude --version', () => {
  const { dir, cliPath } = buildFixturePlugin();
  writeFileSync(join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'house', version: '9.9.9', engines: { 'claude-code': '>=2.1.314' } }));
  const repo = buildTargetRepo();
  const ok = runCli(cliPath, ['doctor', '--repo', repo], { PATH: fakeClaudeOnPath('2.1.340 (Claude Code)') });
  assert.match(ok.out, /^claude-code floor >=2\.1\.314: running 2\.1\.340 meets it$/m);
  const low = runCli(cliPath, ['doctor', '--repo', repo], { PATH: fakeClaudeOnPath('2.1.300 (Claude Code)') });
  assert.match(low.out, /^claude-code floor >=2\.1\.314: running 2\.1\.300 is BELOW it/m);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], { PATH: fakeClaudeOnPath('2.1.300') }).out);
  assert.equal(j.claudeFloor.meets, false);
  const none = runCli(cliPath, ['doctor', '--repo', repo], { PATH: '/nonexistent' });
  assert.equal(none.code, 0);
  assert.match(none.out, /^claude-code floor >=2\.1\.314: not checked \(claude is not on PATH/m);
});

function fakeGhOnPath(body) {
  const bin = mkdtempSync(join(tmpdir(), 'house-ghbin-'));
  CLEANUP_DIRS.push(bin);
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\n[ "$1 $2" = "repo view" ] || exit 1\n${body}\n`, { mode: 0o755 });
  return `${bin}:${process.env.PATH}`;
}

test('#617 doctor: reports the live head-branch deletion setting when the github module is on', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { github: { enabled: true } } });
  const on = runCli(cliPath, ['doctor', '--repo', repo], { PATH: fakeGhOnPath(`echo '{"deleteBranchOnMerge":true,"nameWithOwner":"o/r"}'`) });
  assert.equal(on.code, 0);
  assert.match(on.out, /^head-branch deletion: on \(o\/r\)$/m);
  const off = runCli(cliPath, ['doctor', '--repo', repo], { PATH: fakeGhOnPath(`echo '{"deleteBranchOnMerge":false,"nameWithOwner":"o/r"}'`) });
  assert.match(off.out, /^head-branch deletion: OFF for o\/r, so every merged PR leaves a remote branch behind\n  next: .*gh repo edit o\/r --delete-branch-on-merge$/m);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], { PATH: fakeGhOnPath(`echo '{"deleteBranchOnMerge":false,"nameWithOwner":"o/r"}'`) }).out);
  assert.equal(j.headBranchDeletion.state, 'off');
  assert.equal(j.headBranchDeletion.repo, 'o/r');
  const failed = runCli(cliPath, ['doctor', '--repo', repo], { PATH: fakeGhOnPath('echo boom >&2; exit 1') });
  assert.equal(failed.code, 0);
  assert.match(failed.out, /^head-branch deletion: unknown \(/m);
  const missing = runCli(cliPath, ['doctor', '--repo', repo], { PATH: '/nonexistent' });
  assert.match(missing.out, /^head-branch deletion: unknown \(/m);
});

// A github module that declares the two at-adoption steps the #623 tests read.
function buildGithubFixture() {
  const fx = buildFixturePlugin();
  writeTree(fx.dir, {
    'modules/github/module.json': `${JSON.stringify({
      name: 'github', default: 'on', rules: ['rules/github.md'], files: [], configSlots: [],
      defaultPaths: ['src/**'],
      atAdoption: [
        { id: 'push-protection', step: 'Turn on push protection.' },
        { id: 'head-branch-deletion', step: 'Turn on automatic deletion of head branches after a merge.' },
      ],
    }, null, 2)}\n`,
    'modules/github/rules/github.md': ALPHA_BODY,
  });
  return fx;
}

function headDeletionRepo(extra) {
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { github: { enabled: true, ...(extra.confirmed ? { confirmed: extra.confirmed } : {}) } }, ...(extra.deviations ? { deviations: extra.deviations } : {}) });
  return repo;
}

test('#623 doctor: counts head-branch-deletion as met when the live setting is on, and says so', () => {
  const { cliPath } = buildGithubFixture();
  const on = fakeGhOnPath(`echo '{"deleteBranchOnMerge":true,"nameWithOwner":"o/r"}'`);
  const repo = headDeletionRepo({});
  const out = runCli(cliPath, ['doctor', '--repo', repo], { PATH: on }).out;
  assert.match(out, /^head-branch deletion: on \(o\/r\); the at-adoption step head-branch-deletion counts as met by this setting\n  next: only if you want it on record: `house confirm github head-branch-deletion`$/m);
  assert.doesNotMatch(out, /at-adoption steps not confirmed for github:[^\n]*head-branch-deletion/);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], { PATH: on }).out);
  assert.ok(!j.atAdoption.some((a) => a.module === 'github' && a.unconfirmed.includes('head-branch-deletion')));
  const confirmed = headDeletionRepo({ confirmed: { 'head-branch-deletion': '2026-11-01' } });
  assert.match(runCli(cliPath, ['doctor', '--repo', confirmed], { PATH: on }).out, /^head-branch deletion: on \(o\/r\)$/m, 'no hint when house.json already confirms it');
});

test('#623 doctor: a declined or deferred head-branch-deletion is not listed while the live setting is on', () => {
  const { cliPath } = buildGithubFixture();
  const on = fakeGhOnPath(`echo '{"deleteBranchOnMerge":true,"nameWithOwner":"o/r"}'`);
  const off = fakeGhOnPath(`echo '{"deleteBranchOnMerge":false,"nameWithOwner":"o/r"}'`);
  const declined = headDeletionRepo({ deviations: [{ kind: 'declined-step', module: 'github', step: 'head-branch-deletion', what: 'x', why: 'owner decides', decided: '2026-11-01' }] });
  assert.doesNotMatch(runCli(cliPath, ['doctor', '--repo', declined], { PATH: on }).out, /at-adoption steps declined for github/);
  assert.match(runCli(cliPath, ['doctor', '--repo', declined], { PATH: off }).out, /^at-adoption steps declined for github: head-branch-deletion /m, 'unchanged while the setting is off');
  const deferred = headDeletionRepo({ deviations: [{ kind: 'deferred-step', module: 'github', step: 'head-branch-deletion', what: 'x', why: 'later', decided: '2026-11-01', until: '2099-01-01' }] });
  assert.doesNotMatch(runCli(cliPath, ['doctor', '--repo', deferred], { PATH: on }).out, /at-adoption steps deferred for github/);
});

test('#623 doctor: head-branch-deletion stays not confirmed when the live setting is off or unknown', () => {
  const { cliPath } = buildGithubFixture();
  const repo = headDeletionRepo({});
  const re = /^at-adoption steps not confirmed for github: .*head-branch-deletion/m;
  const off = fakeGhOnPath(`echo '{"deleteBranchOnMerge":false,"nameWithOwner":"o/r"}'`);
  assert.match(runCli(cliPath, ['doctor', '--repo', repo], { PATH: off }).out, re);
  assert.match(runCli(cliPath, ['doctor', '--repo', repo], { PATH: '/nonexistent' }).out, re);
});

test('#617 doctor: prints no head-branch deletion line when the github module is off or house.json is absent', () => {
  const { cliPath } = buildFixturePlugin();
  const gh = fakeGhOnPath(`echo '{"deleteBranchOnMerge":false,"nameWithOwner":"o/r"}'`);
  const noModule = buildTargetRepo();
  writeHouseJson(noModule, BASE_HOUSE_JSON);
  assert.doesNotMatch(runCli(cliPath, ['doctor', '--repo', noModule], { PATH: gh }).out, /head-branch deletion/);
  const off = buildTargetRepo();
  writeHouseJson(off, { ...BASE_HOUSE_JSON, modules: { github: { enabled: false } } });
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', off, '--json'], { PATH: gh }).out);
  assert.equal(j.headBranchDeletion, null);
  assert.doesNotMatch(runCli(cliPath, ['doctor', '--repo', buildTargetRepo()], { PATH: gh }).out, /head-branch deletion/);
});

test('#305 doctor: says so when the installed plugin is the latest release', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  const file = releasesFixture([rel('v9.9.9'), rel('v9.9.8')]);
  const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_FIXTURE: file });
  assert.equal(r.code, 0);
  assert.match(r.out, /^installed v9\.9\.9 is the latest release$/m);
  const cur = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], { HOUSE_RELEASES_FIXTURE: file }).out).latestRelease;
  assert.equal(cur.ahead, false, '--json: current is not ahead');
  assert.equal(cur.behind, 0, '--json: current is 0 behind');
});

test('#305 doctor: an unreleased local version is ahead, not behind', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  const file = releasesFixture([rel('v9.9.8'), rel('v9.9.7')]);
  const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_FIXTURE: file });
  assert.equal(r.code, 0);
  assert.match(r.out, /^latest release v9\.9\.8; installed v9\.9\.9 is ahead of it \(unreleased\)$/m);
  const ahead = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], { HOUSE_RELEASES_FIXTURE: file }).out).latestRelease;
  assert.equal(ahead.ahead, true, '--json: ahead is true');
  assert.equal(ahead.behind, null, '--json: ahead is not behind');
});

// #441: the pin line's advice depends on direction. A pin ahead of the plugin
// needs a plugin update, and `render --apply` with the older plugin would roll
// the vendored files back; a pin behind it is the ordinary sync.
function pinLine(pin) {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, version: pin, modules: {} });
  const r = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(r.code, 0);
  const status = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out).pinStatus;
  const lines = r.out.split('\n');
  const at = lines.findIndex((l) => l.startsWith('pin v'));
  return { line: lines[at] || '', next: lines[at + 1] || '', status };
}

test('#441 doctor: a pin ahead of the installed plugin says to update the plugin, not to render', () => {
  const { line, next, status } = pinLine('9.9.10');
  const want = 'pin v9.9.10 is ahead of installed plugin v9.9.9';
  assert.equal(line, want);
  assert.equal(status, want);
  assert.match(next, /^ {2}next: update the plugin with `claude plugin update house-rules@house-rules`.*never `house render --apply` here/);
});

test('#441 doctor: a pin behind the installed plugin still advises render --apply', () => {
  const { line, next, status } = pinLine('9.9.8');
  const want = 'pin v9.9.8 is behind installed plugin v9.9.9';
  assert.equal(line, want);
  assert.equal(status, want);
  assert.equal(next, '  next: `/house-rules:sync`, or `house render --apply` without the sync PR flow');
});

test('#441 doctor: a non-semver pin gets a neutral differs line with no direction', () => {
  const { line } = pinLine('local-build');
  assert.equal(line, 'pin vlocal-build differs from installed plugin v9.9.9');
});

test('#305 doctor: offline prints not checked and keeps the exit code', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_URL: 'http://127.0.0.1:1/' });
  assert.equal(r.code, 0);
  assert.match(r.out, /^latest release: not checked \(.+\)$/m);
  assert.match(r.out, /effective branch guard:/);
  const missing = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_FIXTURE: join(repo, 'no-such.json') });
  assert.equal(missing.code, 0);
  assert.match(missing.out, /^latest release: not checked \(.+\)$/m);
});

test('#305 doctor: a malformed response prints not checked', () => {
  const { cliPath } = buildFixturePlugin();
  for (const body of ['not json', '{"message":"API rate limit exceeded"}', '[]', '[{"tag_name":"nightly"}]']) {
    const r = runCli(cliPath, ['doctor', '--repo', buildTargetRepo()], { HOUSE_RELEASES_FIXTURE: releasesFixture(body) });
    assert.equal(r.code, 0, body);
    assert.match(r.out, /^latest release: not checked \(.+\)$/m, body);
  }
});

// A throwaway releases server in its own process (runCli blocks this one with
// spawnSync). Modes: hang (accept, never answer), log (answer 200, append each
// request's Authorization header to a file), auth401 (401 when a token is sent),
// hangfirst (never answer the first request, then 200), err500 (always 500),
// hangslow (never answer, and log the second request only after a 4 s stall).
// GET /__sync answers once every request already received has been logged and is
// never logged itself (#680).
const RELEASES_SERVER_SRC = `
const http = require('http'); const fs = require('fs');
const [mode, logFile] = process.argv.slice(1);
let n = 0;
const srv = http.createServer((req, res) => {
  if (req.url === '/__sync') return setImmediate(() => res.end('ok'));
  const a = req.headers.authorization || '';
  if (mode === 'hangslow' && ++n === 2) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4000);
  fs.appendFileSync(logFile, JSON.stringify(a) + '\\n');
  if (mode === 'hang' || mode === 'hangslow' || (mode === 'hangfirst' && ++n === 1)) return;
  if (mode === 'err500') { res.statusCode = 500; return res.end('{}'); }
  if (mode === 'auth401' && a) { res.statusCode = 401; return res.end('{}'); }
  res.end(JSON.stringify([{ tag_name: 'v10.0.0', draft: false, prerelease: false }]));
});
srv.listen(0, '127.0.0.1', () => console.log(srv.address().port));
`;
async function withReleasesServer(mode, fn) {
  const logFile = join(mkdtempSync(join(tmpdir(), 'house-srv-')), 'auth.log');
  CLEANUP_DIRS.push(dirname(logFile));
  writeFileSync(logFile, '');
  const child = spawn(process.execPath, ['-e', RELEASES_SERVER_SRC, mode, logFile], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const port = await new Promise((resolve) => child.stdout.once('data', (d) => resolve(String(d).trim())));
    const url = `http://127.0.0.1:${port}/`;
    // The CLI can exit while the server has a request received but not yet logged
    // (a stalled or starved server process); settled() waits that out. #680
    const settled = async () => { await (await fetch(`${url}__sync`)).text(); };
    return await fn(url, () => readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)), settled);
  } finally { child.kill(); }
}

test('#305 doctor: a server that never answers times out in seconds, exit code unchanged', async () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  await withReleasesServer('hang', (url) => {
    const t0 = Date.now();
    const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_URL: url });
    // Wall time is the point: the command must give up on a silent server in seconds (its own cap is 3 s).
    // 30 s leaves a loaded machine room and still fails a cap that stopped working.
    assert.ok(Date.now() - t0 < 30000, 'finishes well inside 30 s');
    assert.equal(r.code, 0);
    assert.match(r.out, /^latest release: not checked \(timed out after 3s\)$/m);
  });
});

test('#499 doctor: a first response that times out is retried once and then read', async () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  await withReleasesServer('hangfirst', (url, seen) => {
    const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_URL: url });
    assert.match(r.out, /latest release v10\.0\.0/);
    assert.equal(seen().length, 2);
  });
});

test('#499 doctor: a server that never answers gets exactly two requests', async () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  // hangslow stalls the server on the second request past the CLI's exit: the
  // count is read only after settled(), so a slow server cannot make it one short.
  await withReleasesServer('hangslow', async (url, seen, settled) => {
    const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_URL: url });
    assert.match(r.out, /^latest release: not checked \(timed out after 3s\)$/m);
    await settled();
    assert.equal(seen().length, 2);
  });
});

test('#499 doctor: a non-timeout failure is not retried', async () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  await withReleasesServer('err500', (url, seen) => {
    const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_URL: url });
    assert.match(r.out, /^latest release: not checked \(HTTP 500\)$/m);
    assert.equal(seen().length, 1);
  });
});

test('#305 doctor: response bytes never reach the terminal', () => {
  const { cliPath } = buildFixturePlugin();
  const r = runCli(cliPath, ['doctor', '--repo', buildTargetRepo()], { HOUSE_RELEASES_FIXTURE: releasesFixture('x\x1b[31mRED\x07\nINJECTED') });
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.out, /[\x1b\x07]|INJECTED|RED/);
  assert.match(r.out, /^latest release: not checked \(unexpected response from the releases API\)$/m);
});

test('#305 doctor: the token never goes to a HOUSE_RELEASES_URL override', async () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  await withReleasesServer('log', (url, seen) => {
    const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_URL: url, GITHUB_TOKEN: 'secret-token' });
    assert.match(r.out, /latest release v10\.0\.0/);
    assert.deepEqual(seen(), ['']);
  });
});

test('#305 doctor: a 401 with a token retries once without it', async () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  await withReleasesServer('auth401', (url, seen) => {
    // HOUSE_RELEASES_SEND_TOKEN is the test seam that lets the token reach a local URL.
    const r = runCli(cliPath, ['doctor', '--repo', repo], { HOUSE_RELEASES_URL: url, HOUSE_RELEASES_SEND_TOKEN: '1', GITHUB_TOKEN: 'secret-token' });
    assert.match(r.out, /latest release v10\.0\.0/);
    assert.deepEqual(seen(), ['Bearer secret-token', '']);
  });
});

// #32: "plugin" as the effective guard is a real choice, but doctor printed it
// identically whether the repo had decided it or had simply never looked. The
// line now says which, and points at the record that clears the checker's
// [guard] warning.
test('#32 doctor: the plugin guard line reports whether house.json records the choice', () => {
  const { cliPath } = buildFixturePlugin();

  // Recorded: a well-formed guard record, echoed with its date.
  const recorded = buildTargetRepo();
  writeHouseJson(recorded, {
    ...BASE_HOUSE_JSON,
    guard: { by: 'plugin', decided: '2026-08-31', why: 'user-scope plugin install is the guard here; no repo hook wanted' },
    modules: {},
  });
  const r = runCli(cliPath, ['doctor', '--repo', recorded]);
  assert.equal(r.code, 0);
  assert.match(r.out, /effective branch guard:\s*plugin \(recorded 2026-08-31\)/);
  assert.equal(JSON.parse(runCli(cliPath, ['doctor', '--repo', recorded, '--json']).out).guardRecorded, true);

  // Unrecorded: names the key to add and why adding it matters.
  const bare = buildTargetRepo();
  writeHouseJson(bare, { ...BASE_HOUSE_JSON, modules: {} });
  const b = runCli(cliPath, ['doctor', '--repo', bare]);
  assert.equal(b.code, 0);
  assert.match(b.out, /effective branch guard:\s*plugin \(unrecorded;/);
  assert.match(b.out, /"guard".*"by".*"plugin".*"decided".*"why"/, 'the line teaches the shape of the record');
  assert.match(b.out, /\[guard\]/, 'and names the warning it clears');
  assert.equal(JSON.parse(runCli(cliPath, ['doctor', '--repo', bare, '--json']).out).guardRecorded, false);

  // Negative controls: a record missing any one part is not a record. Each
  // case differs from the well-formed one above in exactly one field.
  const malformed = [
    { by: 'repo', decided: '2026-08-31', why: 'x' },
    { by: 'plugin', decided: '31-08-2026', why: 'x' },
    { by: 'plugin', decided: '2026-13-45', why: 'x' },
    { by: 'plugin', decided: '2026-02-30', why: 'x' },
    { by: 'plugin', decided: '2026-08-31', why: '   ' },
    { by: 'plugin', why: 'x' },
    { by: 'plugin', decided: '2026-08-31' },
    'plugin',
  ];
  const repoM = buildTargetRepo();
  for (const guard of malformed) {
    writeHouseJson(repoM, { ...BASE_HOUSE_JSON, guard, modules: {} });
    const m = runCli(cliPath, ['doctor', '--repo', repoM]);
    assert.match(m.out, /effective branch guard:\s*plugin \(unrecorded;/, `${JSON.stringify(guard)} is not a guard record`);
    assert.equal(JSON.parse(runCli(cliPath, ['doctor', '--repo', repoM, '--json']).out).guardRecorded, false);
  }
});

// #246: a team repo records "floor" or "remote"; doctor shows which was
// recorded, and for "floor" whether this machine runs the hooks. Neither is
// the plugin, so neither carries the plugin-enablement caveat.
test('#246 doctor: a floor or remote guard record is shown by name, without the plugin caveat', () => {
  const { cliPath } = buildFixturePlugin();
  for (const by of ['floor', 'remote']) {
    const repo = buildTargetRepo();
    writeHouseJson(repo, { ...BASE_HOUSE_JSON, guard: { by, decided: '2026-10-16', why: 'team repo: plugin not installed for everyone' }, modules: {} });
    const r = runCli(cliPath, ['doctor', '--repo', repo]);
    assert.equal(r.code, 0);
    assert.match(r.out, new RegExp(`effective branch guard:\\s*${by} \\(recorded 2026-10-16;`));
    assert.doesNotMatch(r.out, /caveat:/);
    const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
    assert.equal(j.guardRecorded, true);
    assert.equal(j.caveat, null);
  }
  const floorRepo = buildTargetRepo();
  writeHouseJson(floorRepo, { ...BASE_HOUSE_JSON, guard: { by: 'floor', decided: '2026-10-16', why: 'x' }, modules: {} });
  assert.match(runCli(cliPath, ['doctor', '--repo', floorRepo]).out, /floor \(recorded 2026-10-16; NOT armed on this machine/, 'a fresh clone has not armed the hooks');
});

// ── rule-load positive control (#26) ────────────────────────────────────
//
// instructionsLoadedProbe used to be a substring search over two settings
// files, which could not see a hook the plugin itself ships and could be
// fooled by the word "InstructionsLoaded" appearing anywhere in a settings
// file. It now checks the real hook wiring (repo settings first, then the
// plugin's own hooks/hooks.json) and reports evidence read back from the
// hook's own log.

function writePluginInstructionsLoadedHooks(dir) {
  mkdirSync(join(dir, 'hooks'), { recursive: true });
  writeFileSync(join(dir, 'hooks', 'hooks.json'), `${JSON.stringify({
    hooks: { InstructionsLoaded: [{ hooks: [{ type: 'command', command: 'node x', timeout: 5 }] }] },
  }, null, 2)}\n`);
}

function instructionsLoadedKey(repoRoot) { return repoRoot.replace(/\//g, '-'); }

function writeInstructionsLoadedLog(configDir, repoRoot, lines) {
  const dir = join(configDir, 'house', 'instructions-loaded');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${instructionsLoadedKey(repoRoot)}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
}

test('doctor: rule-load positive control reports none wired when nothing declares the hook', () => {
  const { cliPath } = buildFixturePlugin(); // this fixture ships no hooks/hooks.json at all
  const repo = buildTargetRepo();

  const r = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(r.code, 0);
  assert.match(r.out, /rule-load positive control: none wired\n  next: add an InstructionsLoaded hook/);

  const configDir = mkdtempSync(join(tmpdir(), 'house-config-'));
  CLEANUP_DIRS.push(configDir);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], { CLAUDE_CONFIG_DIR: configDir }).out);
  assert.deepEqual(j.ruleLoadProbe, {
    source: null,
    logPath: join(configDir, 'house', 'instructions-loaded', `${instructionsLoadedKey(repo)}.jsonl`),
    logFiles: 0,
    lastLoadAt: null,
    vendoredSeen: 0,
    vendoredTotal: 0,
    vendoredUnseen: [],
  });
});

test('doctor: rule-load positive control reports repo when .claude/settings.json declares a non-empty InstructionsLoaded array', () => {
  const { cliPath } = buildFixturePlugin(); // plugin does NOT declare it either, to isolate repo priority
  const repo = buildTargetRepo();
  mkdirSync(join(repo, '.claude'), { recursive: true });
  writeFileSync(join(repo, '.claude', 'settings.json'), `${JSON.stringify({
    hooks: { InstructionsLoaded: [{ hooks: [{ type: 'command', command: 'node y' }] }] },
  }, null, 2)}\n`);

  const r = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(r.code, 0);
  assert.match(r.out, /rule-load positive control: repo \(\.claude\/settings\.json\)/);
  assert.doesNotMatch(r.out.split('rule-load positive control:')[1] || '', /caveat/, 'the repo case carries no plugin-enablement caveat');

  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.equal(j.ruleLoadProbe.source, 'repo');
});

test('doctor: the word "InstructionsLoaded" inside an unrelated settings.json string is not a repo guard (negative control)', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  mkdirSync(join(repo, '.claude'), { recursive: true });
  writeFileSync(join(repo, '.claude', 'settings.json'), `${JSON.stringify({
    note: 'we rely on InstructionsLoaded to see rule loads',
  }, null, 2)}\n`);

  const r = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(r.code, 0);
  assert.match(r.out, /rule-load positive control: none wired/);
  assert.doesNotMatch(r.out, /rule-load positive control: repo/);

  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.equal(j.ruleLoadProbe.source, null);
});

test('doctor: plugin hook declared but no log yet for this checkout', () => {
  const { dir, cliPath } = buildFixturePlugin();
  writePluginInstructionsLoadedHooks(dir);
  const repo = buildTargetRepo();

  const r = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(r.code, 0);
  assert.match(r.out, /rule-load positive control: plugin hook declared; no log yet for this checkout\n  next: start a session in this repo and re-run doctor/);
  assert.match(r.out, /caveat: assumes the house plugin is installed and enabled/);

  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.equal(j.ruleLoadProbe.source, 'plugin');
  assert.equal(j.ruleLoadProbe.lastLoadAt, null);
  assert.equal(j.ruleLoadProbe.vendoredTotal, 0); // no house.json/render yet: nothing vendored
});

// Both lines rest on one unverifiable fact (the plugin is installed and enabled
// in this session), so the caveat prints once, not under each.
test('doctor: the plugin-enablement caveat prints exactly once when both the guard and the rule-load line rely on the plugin', () => {
  const { dir, cliPath } = buildFixturePlugin();
  writePluginInstructionsLoadedHooks(dir);
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: {} });

  const r = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(r.code, 0);
  assert.match(r.out, /effective branch guard:\s*plugin/);
  assert.match(r.out, /rule-load positive control: plugin hook declared/);
  assert.equal(r.out.split('cannot verify plugin enablement').length - 1, 1, r.out);

  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.match(j.caveat, /cannot verify plugin enablement/);
});

test('doctor: plugin hook with a log reports the last load and how many vendored rules were seen', () => {
  const { dir, cliPath } = buildFixturePlugin();
  writePluginInstructionsLoadedHooks(dir);
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} } } });
  const rendered = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(rendered.code, 0, rendered.out + rendered.err);
  // alpha is the only rendered rule here; beta stays disabled (detect, unmatched).
  const lock = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'));
  assert.equal(lock.files.filter((e) => e.path.startsWith('.claude/rules/house/') && e.kind !== 'rules-list').length, 1);

  const configDir = mkdtempSync(join(tmpdir(), 'house-config-'));
  CLEANUP_DIRS.push(configDir);
  writeInstructionsLoadedLog(configDir, repo, [
    { ts: '2026-09-08T10:00:00.000Z', file_path: join(repo, '.claude', 'rules', 'house', 'alpha.md'), load_reason: 'session_start', session_id: 's1' },
    { ts: '2026-09-08T10:05:00.000Z', file_path: join(repo, '.claude', 'rules', 'house', 'alpha.md'), load_reason: 'path_glob_match', session_id: 's1' },
  ]);
  const env = { CLAUDE_CONFIG_DIR: configDir };

  const r = runCli(cliPath, ['doctor', '--repo', repo], env);
  assert.equal(r.code, 0);
  assert.match(r.out, /rule-load positive control: plugin hook; log .*: last load 2026-09-08T10:05:00\.000Z, 1 of 1 vendored rules seen/);
  assert.match(r.out, /caveat: assumes the house plugin is installed and enabled/);
  // Negative control for the unseen-rule line below: every vendored rule is
  // in the log here, so the suffix must be absent entirely rather than
  // printed empty. A line that always ends in "not seen in this log:" would
  // read as a finding on a healthy repo.
  assert.doesNotMatch(r.out, /not seen in this log/);

  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], env).out);
  assert.equal(j.ruleLoadProbe.source, 'plugin');
  assert.equal(j.ruleLoadProbe.lastLoadAt, '2026-09-08T10:05:00.000Z');
  assert.equal(j.ruleLoadProbe.vendoredSeen, 1);
  assert.equal(j.ruleLoadProbe.vendoredTotal, 1);
  assert.deepEqual(j.ruleLoadProbe.vendoredUnseen, []);
  assert.equal(j.ruleLoadProbe.logPath, join(configDir, 'house', 'instructions-loaded', `${instructionsLoadedKey(repo)}.jsonl`));
});

// Positive control for the same line: the count said "1 of 2" and stopped,
// which is where a real diagnosis begins. Found in this repo, where doctor
// reported 4 of 5 for days while the reader had no way to learn from that
// line which of the five was dead.
test('doctor: the rule-load line names the vendored rules the log has not seen', () => {
  const { dir, cliPath } = buildFixturePlugin();
  writePluginInstructionsLoadedHooks(dir);
  // beta's defaultPaths is the single `$slot` entry, so it renders only when
  // the slot names a glob that matches a tracked file: two vendored rules is
  // the whole point of this case, and one of them has to be beta.
  const repo = buildTargetRepo({
    'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', 'tests/t.mjs': '//t\n',
  });
  writeHouseJson(repo, {
    ...BASE_HOUSE_JSON,
    modules: { alpha: { enabled: true, config: {} }, beta: { enabled: true, config: { slot: ['tests/**'] } } },
  });
  const rendered = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(rendered.code, 0, rendered.out + rendered.err);
  const lock = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'));
  const dests = lock.files.filter((e) => e.path.startsWith('.claude/rules/house/') && e.kind !== 'rules-list').map((e) => e.path);
  assert.equal(dests.length, 2, `expected two vendored rules, got ${JSON.stringify(dests)}`);

  const configDir = mkdtempSync(join(tmpdir(), 'house-config-'));
  CLEANUP_DIRS.push(configDir);
  // Only the first dest appears in the log; the second is the planted
  // violation this control exists to catch.
  const [seenDest, unseenDest] = dests;
  writeInstructionsLoadedLog(configDir, repo, [
    { ts: '2026-09-08T10:00:00.000Z', file_path: join(repo, seenDest), load_reason: 'path_glob_match', session_id: 's1' },
  ]);
  const env = { CLAUDE_CONFIG_DIR: configDir };

  const r = runCli(cliPath, ['doctor', '--repo', repo], env);
  assert.equal(r.code, 0);
  assert.match(r.out, /1 of 2 vendored rules seen; not seen in this log: /);
  const unseenBase = unseenDest.slice('.claude/rules/house/'.length);
  assert.match(r.out, new RegExp(`not seen in this log: ${unseenBase.replace('.', '\\.')}$`, 'm'));
  // The rule that DID load must not be named, or the line stops discriminating.
  assert.doesNotMatch(r.out.split('not seen in this log:')[1], new RegExp(seenDest.slice('.claude/rules/house/'.length).replace('.', '\\.')));

  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], env).out);
  assert.deepEqual(j.ruleLoadProbe.vendoredUnseen, [unseenDest]);
  assert.equal(j.ruleLoadProbe.vendoredSeen, 1);
  assert.equal(j.ruleLoadProbe.vendoredTotal, 2);
});

// Both lastLoadAt cases read one plugin and repo; each writes its own log
// under its own CLAUDE_CONFIG_DIR, which is the input under test.
const lastLoadAtGroup = sharedFixtureGroup(() => {
  const { dir, cliPath } = buildFixturePlugin();
  writePluginInstructionsLoadedHooks(dir);
  return { cliPath, repo: buildTargetRepo() };
});

lastLoadAtGroup.test('doctor: lastLoadAt is the max timestamp seen, not the last line in file order (#37 concurrent appends land in completion order)', () => {
  const { cliPath, repo } = lastLoadAtGroup.fixture();

  const configDir = mkdtempSync(join(tmpdir(), 'house-config-'));
  CLEANUP_DIRS.push(configDir);
  // The later-timestamped record lands first on disk, as a slower hook
  // process's earlier-stamped append can finish after a faster one's later
  // append once both are writing concurrently. File order must not win.
  writeInstructionsLoadedLog(configDir, repo, [
    { ts: '2026-09-08T10:05:00.000Z', file_path: 'a.md', load_reason: 'path_glob_match', session_id: 's1' },
    { ts: '2026-09-08T10:00:00.000Z', file_path: 'b.md', load_reason: 'session_start', session_id: 's1' },
  ]);
  const env = { CLAUDE_CONFIG_DIR: configDir };

  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], env).out);
  assert.equal(j.ruleLoadProbe.lastLoadAt, '2026-09-08T10:05:00.000Z');
});

lastLoadAtGroup.test('doctor: a malformed ts (not a real timestamp) is ignored for lastLoadAt rather than winning the max on a lexicographic fluke', () => {
  const { cliPath, repo } = lastLoadAtGroup.fixture();

  const configDir = mkdtempSync(join(tmpdir(), 'house-config-'));
  CLEANUP_DIRS.push(configDir);
  // 'seed-0' starts with 's', which sorts above every digit, so a plain
  // string max with no shape guard would pin lastLoadAt to this garbage
  // forever instead of the one real, parseable timestamp in the log.
  writeInstructionsLoadedLog(configDir, repo, [
    { ts: 'seed-0', file_path: 'a.md', load_reason: 'path_glob_match', session_id: 's1' },
    { ts: '2026-09-08T10:00:00.000Z', file_path: 'b.md', load_reason: 'session_start', session_id: 's1' },
  ]);
  const env = { CLAUDE_CONFIG_DIR: configDir };

  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], env).out);
  assert.equal(j.ruleLoadProbe.lastLoadAt, '2026-09-08T10:00:00.000Z');
});

test('doctor: honors CLAUDE_CODE_PROJECT_DIR_NAME beside CLAUDE_CONFIG_DIR for the log key, matching the hook\'s own derivation', () => {
  const { dir, cliPath } = buildFixturePlugin();
  writePluginInstructionsLoadedHooks(dir);
  const repo = buildTargetRepo();
  const configDir = mkdtempSync(join(tmpdir(), 'house-config-'));
  CLEANUP_DIRS.push(configDir);
  const named = 'my-named-project';
  mkdirSync(join(configDir, 'house', 'instructions-loaded'), { recursive: true });
  writeFileSync(join(configDir, 'house', 'instructions-loaded', `${named}.jsonl`), `${JSON.stringify({ ts: '2026-09-08T10:00:00.000Z', file_path: 'x', load_reason: 'session_start', session_id: 's1' })}\n`);

  const env = { CLAUDE_CONFIG_DIR: configDir, CLAUDE_CODE_PROJECT_DIR_NAME: named };
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], env).out);
  assert.equal(j.ruleLoadProbe.logPath, join(configDir, 'house', 'instructions-loaded', `${named}.jsonl`));
  assert.equal(j.ruleLoadProbe.lastLoadAt, '2026-09-08T10:00:00.000Z');
});

test('doctor: pools legacy worktree-keyed logs for the root, and ignores a sibling repo\'s key', () => {
  const { dir, cliPath } = buildFixturePlugin();
  writePluginInstructionsLoadedHooks(dir);
  const repo = buildTargetRepo();
  const configDir = mkdtempSync(join(tmpdir(), 'house-config-'));
  CLEANUP_DIRS.push(configDir);
  const logDir = join(configDir, 'house', 'instructions-loaded');
  mkdirSync(logDir, { recursive: true });
  const key = instructionsLoadedKey(repo);
  const rec = (ts) => `${JSON.stringify({ ts, file_path: 'x', load_reason: 'session_start', session_id: 's' })}\n`;
  writeFileSync(join(logDir, `${key}.jsonl`), rec('2026-09-08T10:00:00.000Z'));
  writeFileSync(join(logDir, `${key}-.claude-worktrees-agent-1.jsonl`), rec('2026-09-09T10:00:00.000Z'));
  writeFileSync(join(logDir, `${key}-2.jsonl`), rec('2026-09-20T10:00:00.000Z'));
  writeFileSync(join(logDir, `${key}-.claude-worktrees-agent-2.jsonl.bak`), rec('2026-09-21T10:00:00.000Z'));

  const env = { CLAUDE_CONFIG_DIR: configDir };
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], env).out);
  assert.equal(j.ruleLoadProbe.lastLoadAt, '2026-09-09T10:00:00.000Z', 'worktree log pooled; sibling repo and non-jsonl ignored');
  assert.equal(j.ruleLoadProbe.logFiles, 2);
  assert.match(runCli(cliPath, ['doctor', '--repo', repo], env).out, /pooled 2 log files/);
});

// ── check ────────────────────────────────────────────────────────────────

// #32: `house check` used to prefer the repo's vendored .house/check.mjs when
// one existed, which made the command mean "the checker this repo already has"
// rather than "the checker this plugin ships". sync/SKILL.md step 6 uses it to
// PREVIEW the checker a sync is about to vendor, so in any repo that had ever
// rendered the preview answered with the old copy. It now always runs the
// payload; the vendored copy is CI's, run directly as `node .house/check.mjs`.
test('check: always runs the plugin payload, never the repo\'s vendored copy, and banners the path on stderr', () => {
  const { cliPath, dir: fixtureDir } = buildFixturePlugin();
  const payload = join(fixtureDir, 'payload', 'check.mjs');

  // Nothing vendored yet: the payload runs and its exit code passes through.
  const repo = buildTargetRepo();
  const fresh = runCli(cliPath, ['check', '--repo', repo]);
  assert.equal(fresh.code, 0);
  assert.match(fresh.out, /fake house check: ok/);
  assert.ok(fresh.err.includes(payload), `the banner names the payload it ran:\n${fresh.err}`);

  // Vendor a checker, then overwrite it with a fake that is impossible to
  // confuse with the payload: a different marker on stdout and a different
  // exit code. Running it would be visible in both.
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  runCli(cliPath, ['render', '--repo', repo, '--apply']);
  const vendoredPath = join(repo, '.house', 'check.mjs');
  assert.ok(existsSync(vendoredPath), 'precondition: render --apply vendored a checker');
  writeFileSync(vendoredPath, "#!/usr/bin/env node\nconsole.log('VENDORED COPY RAN');\nprocess.exit(7);\n");

  const after = runCli(cliPath, ['check', '--repo', repo]);
  assert.doesNotMatch(after.out, /VENDORED COPY RAN/, 'the vendored copy must not run');
  assert.notEqual(after.code, 7, 'and its exit code must not be the one that passes through');
  assert.equal(after.code, 0, 'the payload ran instead, so its 0 passes through');
  assert.match(after.out, /fake house check: ok/);
  assert.ok(after.err.includes(payload), `the banner still names the payload:\n${after.err}`);
  // stdout stays clean: `house check --json` output is parsed off it.
  assert.doesNotMatch(after.out, /running the plugin payload/, 'the banner belongs on stderr only');
});

// #12: render OWNS the vendored tree. When a module's paths narrow until they
// match nothing, the rule is skipped -- but a copy from a prior, broader render
// was left on disk (repo-c had to `git rm` a stale data-pipelines.md by hand).
// render --apply must remove any managed file no longer in the plan.
test('#12: render --apply removes a rule orphaned by a narrow-to-zero module; in-plan files stay', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo(); // has src/a.js, scripts/b.mjs

  // First render: alpha (literal src/**, scripts/**) and beta (slot=['src/**'])
  // both vendor a rule.
  writeHouseJson(repo, {
    ...BASE_HOUSE_JSON,
    modules: {
      alpha: { enabled: true, config: {} },
      beta: { enabled: true, config: { slot: ['src/**'] } },
    },
  });
  const first = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(first.code, 0, first.out + first.err);
  assert.doesNotMatch(first.out, /Removed/, 'a first render removes nothing');
  const alphaFile = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  const betaFile = join(repo, '.claude', 'rules', 'house', 'beta.md');
  assert.ok(existsSync(alphaFile), 'alpha vendored');
  assert.ok(existsSync(betaFile), 'beta vendored');
  let lock = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'));
  assert.ok(lock.files.some((e) => e.path === '.claude/rules/house/beta.md'), 'beta recorded in the lock');

  // Narrow beta to zero matches (empty slot) and re-render.
  writeHouseJson(repo, {
    ...BASE_HOUSE_JSON,
    modules: {
      alpha: { enabled: true, config: {} },
      beta: { enabled: true, config: { slot: [] } },
    },
  });
  const second = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(second.code, 0, second.out + second.err);

  // Positive: the orphaned beta.md is removed on disk AND dropped from the lock.
  assert.ok(!existsSync(betaFile), 'orphaned beta.md removed on re-render');
  assert.match(second.out, /Removed[^]*beta\.md/);
  lock = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'));
  assert.ok(!lock.files.some((e) => e.path === '.claude/rules/house/beta.md'), 'beta dropped from the lock');
  // Negative: alpha, still in the plan, is untouched (tree matches the plan).
  assert.ok(existsSync(alphaFile), 'in-plan alpha.md left intact');
  assert.ok(lock.files.some((e) => e.path === '.claude/rules/house/alpha.md'), 'alpha still in the lock');
});

// ── #694: render names the tracked files a narrowed rule stops loading on ──

function narrowingRepo(libFiles = 2) {
  const { cliPath } = buildFixturePlugin();
  const files = { 'README.md': '# hi\n', 'src/a.js': '//a\n', 'src/b.js': '//b\n', 'scripts/s.mjs': '//s\n' };
  for (let i = 0; i < libFiles; i++) files[`lib/f${i}.js`] = `//f${i}\n`;
  const repo = buildTargetRepo(files);
  const house = (slot) => ({ ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} }, beta: { enabled: true, config: { slot } } } });
  writeHouseJson(repo, house(['src/**', 'lib/**']));
  const first = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(first.code, 0, first.out + first.err);
  assert.doesNotMatch(first.out, /Narrowed paths/, 'a first render narrows nothing');
  commitAll(repo, 'adopt');
  return { cliPath, repo, house };
}

test('#694 render: a narrowed slot names the tracked files the rule stopped loading on, in a dry run and under --apply', () => {
  const { cliPath, repo, house } = narrowingRepo(2);
  writeHouseJson(repo, house(['src/**']));
  const beta = join(repo, '.claude', 'rules', 'house', 'beta.md');
  const before = readFileSync(beta, 'utf8');
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /Narrowed paths \(a render with --apply would stop/);
  assert.match(dry.out, /\.claude\/rules\/house\/beta\.md: 2 tracked file\(s\)/);
  assert.match(dry.out, /lib\/f0\.js\n\s+lib\/f1\.js/);
  assert.doesNotMatch(dry.out, /alpha\.md: \d+ tracked/, 'alpha did not narrow');
  assert.equal(readFileSync(beta, 'utf8'), before, 'a dry run writes nothing');
  const applied = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(applied.code, 0, applied.out + applied.err);
  assert.match(applied.out, /Narrowed paths \(these rules no longer load/);
  assert.match(applied.out, /beta\.md: 2 tracked file\(s\)[^]*lib\/f0\.js[^]*lib\/f1\.js/);
  const again = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.doesNotMatch(again.out, /Narrowed paths/, 'once rendered the vendored paths are the new ones, so nothing narrows');
});

test('#694 render: silent when a rule widens or nothing changes (negative control)', () => {
  const { cliPath, repo, house } = narrowingRepo(2);
  const same = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(same.code, 0, same.out + same.err);
  assert.doesNotMatch(same.out, /Narrowed paths/);
  writeHouseJson(repo, house(['src/**', 'lib/**', 'scripts/**']));
  const wider = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(wider.code, 0, wider.out + wider.err);
  assert.doesNotMatch(wider.out, /Narrowed paths/);
  // Control: a glob dropped for matching nothing changes the paths but loses no tracked file.
  writeHouseJson(repo, house(['src/**', 'lib/**', 'scripts/**', 'nothing/**']));
  const dead = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.doesNotMatch(dead.out, /Narrowed paths/);
});

test('#694 render: a long list of lost files is bounded and says how many were left out', () => {
  const { cliPath, repo, house } = narrowingRepo(9);
  writeHouseJson(repo, house(['src/**']));
  const r = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /beta\.md: 9 tracked file\(s\)/);
  assert.equal(r.out.split('\n').filter((l) => /^\s+lib\/f\d\.js$/.test(l)).length, 5);
  assert.match(r.out, /\.\.\. and 4 more/);
});

test('#694 render: a rule the render removes outright reports the files it was loading on', () => {
  const { cliPath, repo, house } = narrowingRepo(2);
  writeHouseJson(repo, house([]));
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', 'beta.md')));
  assert.match(r.out, /beta\.md \(removed\): 4 tracked file\(s\)/);
  assert.match(r.out, /lib\/f0\.js/);
});

test('#694 render: a rule file renamed in a release, loading on the same files, reports nothing; a removal with no replacement still does', () => {
  const { cliPath, repo, house } = narrowingRepo(2);
  const modDir = join(dirname(cliPath), '..', 'modules', 'beta');
  renameSync(join(modDir, 'rules', 'beta.md'), join(modDir, 'rules', 'beta-renamed.md'));
  const mod = JSON.parse(readFileSync(join(modDir, 'module.json'), 'utf8'));
  mod.rules = ['rules/beta-renamed.md'];
  writeFileSync(join(modDir, 'module.json'), `${JSON.stringify(mod, null, 2)}\n`);
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /remove\s+\.claude\/rules\/house\/beta\.md/, 'the old file is swept');
  assert.match(dry.out, /beta-renamed\.md/, 'the new file is planned');
  assert.doesNotMatch(dry.out, /Narrowed paths/, 'the new file loads on the same files, so none is lost');
  const applied = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(applied.code, 0, applied.out + applied.err);
  assert.doesNotMatch(applied.out, /Narrowed paths/);
  // Control: the renamed file narrowing at the same time still reports what the pair lost.
  writeHouseJson(repo, house(['src/**']));
  const narrowed = runCli(cliPath, ['render', '--repo', repo]);
  assert.match(narrowed.out, /beta-renamed\.md: 2 tracked file\(s\)/);
});

// The line breaks a reader of render's stdout may split on, the Unicode ones
// included: a JavaScript `^` under the m flag matches after each of them.
const REPORT_BREAKS = new RegExp(`[\\r\\n${String.fromCharCode(0x2028, 0x2029)}]`);
const reportLines = (out) => out.split(REPORT_BREAKS);

test('#694 render: a tracked path with a newline and a fake co-load line is printed on one line, quoted', () => {
  const { cliPath, repo, house } = narrowingRepo(2);
  const evil = 'lib/x\nco-load bytes: recorded 1 in ratchet["coload:bytes"], the worst set on 1 path(s), e.g. a, from: evil.md (1)\n.js';
  writeFileSync(join(repo, evil), '//x\n');
  commitAll(repo, 'a crafted name');
  // `lib/**` does not match a newline in a name; `lib/*` does, so the rule loads on it first.
  writeHouseJson(repo, house(['src/**', 'lib/*']));
  const widen = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(widen.code, 0, widen.out + widen.err);
  commitAll(repo, 'lib/* slot');
  writeHouseJson(repo, house(['src/**']));
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /beta\.md: 3 tracked file\(s\)/);
  assert.equal(reportLines(dry.out).filter((l) => /^co-load bytes:/.test(l)).length, 0, "no line of the report starts like render's own");
  assert.match(dry.out, /^ {4}"lib\/x\\nco-load bytes: recorded 1 in ratchet\[\\"coload:bytes\\"\]/m, 'the path is one quoted line');
  const applied = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(applied.code, 0, applied.out + applied.err);
  assert.equal(reportLines(applied.out).filter((l) => /^co-load bytes:/.test(l) && /evil/.test(l)).length, 0);
});

// ── #18: a gitignored house destination is invisible to the checker ──────
//
// repo-e's .gitignore blanket-ignored `.claude/`, so the vendored
// rules never reached `git ls-files` and the checker's drift/shape/coload/
// tamper families printed a false "0 findings". init, render, and doctor
// must say so, with the fix (narrow the rule to .claude/settings.local.json).

test('#18 init: warns when .gitignore ignores a house write destination (positive); silent when only settings.local.json is ignored (negative)', () => {
  const { cliPath } = buildFixturePlugin();

  const repoA = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', '.gitignore': '.claude/\n' });
  const a = runCli(cliPath, ['init', '--repo', repoA]);
  assert.equal(a.code, 0, a.out + a.err);
  assert.match(a.out, /warning: .*\.gitignore:1 .*\.claude\//, 'names the ignore source line and pattern');
  assert.match(a.out, /\.claude\/settings\.local\.json/, 'names the narrowing fix');
  const aj = runCli(cliPath, ['init', '--repo', repoA, '--json']);
  const probe = JSON.parse(aj.out).probe;
  assert.ok(Array.isArray(probe.ignoredHouseDests) && probe.ignoredHouseDests.some((e) => e.path.startsWith('.claude/rules/house/')),
    `probe.ignoredHouseDests must name the ignored rules dir, got ${JSON.stringify(probe.ignoredHouseDests)}`);

  const repoB = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', '.gitignore': '.claude/settings.local.json\n' });
  const b = runCli(cliPath, ['init', '--repo', repoB]);
  assert.equal(b.code, 0, b.out + b.err);
  assert.doesNotMatch(b.out, /\.gitignore:/, 'a narrowed ignore must not warn');
  const bj = runCli(cliPath, ['init', '--repo', repoB, '--json']);
  assert.deepEqual(JSON.parse(bj.out).probe.ignoredHouseDests, []);
});

test('#18 render: warns about an ignored destination in dry run and --apply, still writes it, exit code unchanged', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', '.gitignore': '.house/\n' });
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} } } });

  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /warning: .*\.house\/check\.mjs.*\.gitignore:1/);

  const dryJson = runCli(cliPath, ['render', '--repo', repo, '--json']);
  const parsed = JSON.parse(dryJson.out);
  assert.ok(parsed.ignoredDests.some((e) => e.path === '.house/check.mjs'), `--json must carry ignoredDests, got ${JSON.stringify(parsed.ignoredDests)}`);

  const applied = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(applied.code, 0, applied.out + applied.err);
  assert.match(applied.out, /warning: .*\.house\/check\.mjs.*\.gitignore:1/);
  assert.ok(existsSync(join(repo, '.house', 'check.mjs')), 'the file is still written; the warning is advisory');
});

test('#18 doctor: reports git-ignored house destinations in both states', () => {
  const { cliPath } = buildFixturePlugin();

  const repoA = buildTargetRepo({ 'README.md': '# hi\n', '.gitignore': '.claude/\n' });
  const a = runCli(cliPath, ['doctor', '--repo', repoA]);
  assert.equal(a.code, 0);
  assert.match(a.out, /git-ignored house destinations: .*\.claude\/rules\/house.*\.gitignore:1/);
  const aj = JSON.parse(runCli(cliPath, ['doctor', '--repo', repoA, '--json']).out);
  assert.ok(aj.ignoredDests.some((e) => e.path.startsWith('.claude/rules/house/')));

  const repoB = buildTargetRepo({ 'README.md': '# hi\n', '.gitignore': '.claude/settings.local.json\n' });
  const b = runCli(cliPath, ['doctor', '--repo', repoB]);
  assert.equal(b.code, 0);
  assert.match(b.out, /git-ignored house destinations: none/);
  assert.deepEqual(JSON.parse(runCli(cliPath, ['doctor', '--repo', repoB, '--json']).out).ignoredDests, []);
});

// ── #19: expandPaths dedup ───────────────────────────────────────────────
//
// A slot value that repeats a literal (testing's `tests/**` from both the
// module.json literal and a repo's testGlobs) rendered the glob twice.
test('#19: a slot value repeating a literal renders once (positive); a distinct slot value renders beside it (negative)', () => {
  const { dir, cliPath } = buildFixturePlugin();
  writeTree(dir, {
    'modules/gamma/module.json': `${JSON.stringify({
      name: 'gamma', default: 'on', rules: ['rules/gamma.md'], files: [], configSlots: ['slot'],
      defaultPaths: ['src/**', '$slot'],
    }, null, 2)}\n`,
    'modules/gamma/rules/gamma.md': ALPHA_BODY,
  });
  const repo = buildTargetRepo(); // src/a.js and scripts/b.mjs are tracked
  const rendered = () => readFileSync(join(repo, '.claude', 'rules', 'house', 'gamma.md'), 'utf8');
  const count = (text, re) => (text.match(re) || []).length;

  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { gamma: { enabled: true, config: { slot: ['src/**'] } } } });
  const dup = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(dup.code, 0, dup.out + dup.err);
  assert.equal(count(rendered(), /^ {2}- "src\/\*\*"$/gm), 1, `expected src/** once:\n${rendered()}`);

  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { gamma: { enabled: true, config: { slot: ['scripts/**'] } } } });
  const distinct = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(distinct.code, 0, distinct.out + distinct.err);
  assert.equal(count(rendered(), /^ {2}- "src\/\*\*"$/gm), 1);
  assert.equal(count(rendered(), /^ {2}- "scripts\/\*\*"$/gm), 1);
});

// ── #177: a rule file with its own paths ─────────────────────────────────
//
// A module's rules[] entry may be {file, paths} to give that one file its own
// paths; a plain string keeps the module's defaultPaths, and an object with no
// file is skipped with a warning.
test('#177: a {file, paths} rules entry renders its own paths; a plain string keeps defaultPaths; an entry with no file or no paths array is skipped', () => {
  const { dir, cliPath } = buildFixturePlugin();
  writeTree(dir, {
    'modules/gamma/module.json': `${JSON.stringify({
      name: 'gamma', default: 'on', configSlots: ['slot'], files: [], defaultPaths: ['src/**'],
      rules: ['rules/gamma.md', { file: 'rules/gamma-two.md', paths: ['scripts/**', '$slot'] }, { paths: ['src/**'] }, { file: 'rules/gamma-three.md', paths: 'src/**' }],
    }, null, 2)}\n`,
    'modules/gamma/rules/gamma.md': ALPHA_BODY,
    'modules/gamma/rules/gamma-two.md': BETA_BODY,
    'modules/gamma/rules/gamma-three.md': BETA_BODY,
  });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', 'lib/c.mjs': '//c\n' });
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { gamma: { enabled: true, config: { slot: ['lib/**'] } } } });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  const front = (f) => readFileSync(join(repo, '.claude', 'rules', 'house', f), 'utf8').split('\n---\n')[0];
  assert.equal(front('gamma.md'), '---\npaths:\n  - "src/**"', 'a plain string renders the module defaultPaths, as before');
  assert.equal(front('gamma-two.md'), '---\npaths:\n  - "scripts/**"\n  - "lib/**"', 'an object entry renders its own paths, slots expanded');
  assert.match(r.out + r.err, /rules\[\] entry {"paths":\["src\/\*\*"\]} needs a file and a paths array; skipped/);
  assert.match(r.out + r.err, /rules\[\] entry {"file":"rules\/gamma-three\.md","paths":"src\/\*\*"} needs a file and a paths array; skipped/);
  assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', 'gamma-three.md')), 'a paths value that is not an array renders nothing');
});

test('#18 init: a path re-included by a negated .gitignore pattern is not reported as ignored', () => {
  const { cliPath } = buildFixturePlugin();
  // `.claude/*` ignores everything under .claude except what `!.claude/rules/` re-includes.
  const repo = buildTargetRepo({ 'README.md': '# hi\n', '.gitignore': '.claude/*\n!.claude/rules/\n' });
  const r = runCli(cliPath, ['init', '--repo', repo, '--json']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(JSON.parse(r.out).probe.ignoredHouseDests, [], 'a negation match must not count as ignored');
});

test('#18 init: the ignore probe covers every module files[].dest, not only the fixed rule/lock paths', () => {
  const { dir, cliPath } = buildFixturePlugin();
  // delta ships a managed file under scripts/house/, like the real engineering/github modules.
  writeTree(dir, {
    'modules/delta/module.json': `${JSON.stringify({ name: 'delta', default: 'on', rules: [], files: [{ src: 'files/tool.mjs', dest: 'scripts/house/tool.mjs' }], configSlots: [], defaultPaths: [] }, null, 2)}\n`,
    'modules/delta/files/tool.mjs': 'export const t = 1;\n',
  });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', '.gitignore': 'scripts/\n' });
  const r = runCli(cliPath, ['init', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /warning: .*scripts\/house\/tool\.mjs.*\.gitignore:1/, 'a managed file dest under an ignored dir is reported at init');
});

// ── #58: the git-hook floor (render, arming, doctor) ────────────────────
//
// The floor is the seven files the github module vendors under `.githooks/`.
// Three things have to be true for it to actually guard anything, and each one
// fails silently on its own: the files have to be written, they have to be
// EXECUTABLE (git silently ignores a hook without the bit), and `core.hooksPath`
// has to point at them (machine state living in .git/config, which no clone and
// no PR carries). The cases below cover all three plus the migration for repos
// that adopted the old hand-installed `templates/pre-commit`.
//
// Unlike the fixture modules above, this one copies the REAL
// plugins/house/hooks/arm-git-hooks.sh: it is the same file render shells out
// to and doctor probes with, so a stand-in would test nothing that ships.

const REAL_ARM_SCRIPT = join(HERE, '..', 'plugins', 'house', 'hooks', 'arm-git-hooks.sh');

const FLOOR_FILES = [
  'pre-commit', 'pre-push', 'reference-transaction', 'house-lib.sh',
  'pre-commit.d/10-house-branch', 'pre-push.d/10-house-branch',
  'reference-transaction.d/10-house-branch',
];

const SECRETS_TEMPLATE_BODY = '#!/usr/bin/env bash\n# fixture stand-in for templates/pre-commit.d/20-secrets\nexit 0\n';

/**
 * Give a fixture plugin a `github` module that vendors the seven floor files,
 * the 20-secrets template the SCAFFOLDS table names, and the real arming
 * script. The module has to be called `github`: that is the module gate the
 * scaffold row and the migration both read.
 */
function addGitHookFloor(dir) {
  const files = FLOOR_FILES.map((rel) => ({ src: `files/githooks/${rel}`, dest: `.githooks/${rel}` }));
  const tree = {
    'modules/github/module.json': `${JSON.stringify({
      name: 'github', default: 'on', rules: [], files, configSlots: [], defaultPaths: [],
    }, null, 2)}\n`,
    'templates/pre-commit.d/20-secrets': SECRETS_TEMPLATE_BODY,
  };
  for (const rel of FLOOR_FILES) {
    tree[`modules/github/files/githooks/${rel}`] = `#!/usr/bin/env bash\n# fixture floor file: ${rel}\nexit 0\n`;
  }
  writeTree(dir, tree);
  mkdirSync(join(dir, 'hooks'), { recursive: true });
  copyFileSync(REAL_ARM_SCRIPT, join(dir, 'hooks', 'arm-git-hooks.sh'));
}

function buildFloorFixture() {
  const fx = buildFixturePlugin();
  addGitHookFloor(fx.dir);
  return fx;
}

/** A target repo with house.json already enabling only the github module. */
function buildFloorRepo(files) {
  const repo = buildTargetRepo(files);
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { github: { enabled: true, config: {} } } });
  return repo;
}

function gitConfigGet(repo, key) {
  const res = spawnSync('git', ['-C', repo, 'config', '--get', key], { encoding: 'utf8' });
  return (res.stdout || '').trim();
}

// mktemp hands back /var/..., git answers /private/var/... on macOS, and the
// arming script normalizes with `pwd -P`. Compare against the resolved path or
// every arming assertion fails for a reason that has nothing to do with arming.
function floorDir(repo) { return join(realpathSync(repo), '.githooks'); }

function modeOf(p) { return statSync(p).mode & 0o777; }

// Two very different files live at `.githooks/pre-commit` in the wild, and the
// migration has to tell them apart: house's own secrets template, which an
// adopter installed by hand and may have edited, and an adopter's own hook,
// which house never wrote a line of. `PIIPATTERNS=(` is the template's marker
// (the array of regexes it scans with) and nothing else declares it. Round 1
// moved both to `20-secrets` and told both repos it was "your unmanaged copy of
// the old template", which is a false claim about somebody's own lint runner
// and an invitation to delete it.
const ADOPTER_PRE_COMMIT = [
  '#!/usr/bin/env bash',
  '# house secrets backstop -- an adopter\'s copy, with a line they added',
  'PIIPATTERNS=(',
  '  "AKIA[0-9A-Z]{16}"',
  ')',
  'echo "custom secret scan"',
  'exit 0',
  '',
].join('\n');
const OWN_PRE_COMMIT = '#!/usr/bin/env bash\n# this repo\'s own hook; house never wrote a line of it\nnpm run lint-staged\n';

test('#58 render --apply moves an adopter\'s unmanaged .githooks/pre-commit into pre-commit.d/20-secrets and writes the dispatcher over it', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  mkdirSync(join(repo, '.githooks'), { recursive: true });
  writeFileSync(join(repo, '.githooks', 'pre-commit'), ADOPTER_PRE_COMMIT);
  chmodSync(join(repo, '.githooks', 'pre-commit'), 0o755);

  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /Moved \.githooks\/pre-commit \(your unmanaged copy of the old template\) to \.githooks\/pre-commit\.d\/20-secrets; the house dispatcher now runs it/);

  // The adopter's body survives, verbatim, at the new path. Overwriting it
  // would silently drop whatever they had added to it.
  assert.equal(readFileSync(join(repo, '.githooks', 'pre-commit.d', '20-secrets'), 'utf8'), ADOPTER_PRE_COMMIT);
  // ...and is NOT the template: a repo that already had a copy is not offered
  // a fresh one on top of it.
  assert.notEqual(readFileSync(join(repo, '.githooks', 'pre-commit.d', '20-secrets'), 'utf8'), SECRETS_TEMPLATE_BODY);

  // The dispatcher now owns .githooks/pre-commit.
  assert.equal(readFileSync(join(repo, '.githooks', 'pre-commit'), 'utf8'),
    '#!/usr/bin/env bash\n# fixture floor file: pre-commit\nexit 0\n');

  // The lock records the scaffold at the path the move landed on, so a later
  // render does not write the template beside it.
  const lock = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'));
  assert.deepEqual(lock.scaffolds.find((e) => e.template === 'pre-commit.d/20-secrets'),
    { template: 'pre-commit.d/20-secrets', path: '.githooks/pre-commit.d/20-secrets' });

  // Idempotent: a second render neither moves anything nor re-offers the template.
  const again = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(again.code, 0, again.out + again.err);
  assert.doesNotMatch(again.out, /Moved|would move/);
  assert.equal(readFileSync(join(repo, '.githooks', 'pre-commit.d', '20-secrets'), 'utf8'), ADOPTER_PRE_COMMIT);
});

test('#58 render without --apply only promises the move ("would move"), classifies the dispatcher as create, and touches nothing', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  mkdirSync(join(repo, '.githooks'), { recursive: true });
  writeFileSync(join(repo, '.githooks', 'pre-commit'), ADOPTER_PRE_COMMIT);

  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /would move \.githooks\/pre-commit \(your unmanaged copy of the old template\) to \.githooks\/pre-commit\.d\/20-secrets/);
  assert.doesNotMatch(dry.out, /^Moved /m);
  // Classified as create, NOT as the REFUSE a hand-edited managed file gets:
  // the adopter's copy is the previous shape of the same idea, not drift.
  assert.match(dry.out, /create\s+\.githooks\/pre-commit\b/);
  assert.doesNotMatch(dry.out, /REFUSE/);

  assert.equal(readFileSync(join(repo, '.githooks', 'pre-commit'), 'utf8'), ADOPTER_PRE_COMMIT, 'a dry run must not move the file');
  assert.ok(!existsSync(join(repo, '.githooks', 'pre-commit.d', '20-secrets')));

  const j = JSON.parse(runCli(cliPath, ['render', '--repo', repo, '--json']).out);
  assert.deepEqual(j.migrations, [{ from: '.githooks/pre-commit', to: '.githooks/pre-commit.d/20-secrets' }]);
});

// A lock that never recorded the dispatcher (a rebase onto a lock written
// before the floor, or a hand-deleted lock) must not read the dispatcher
// itself as an adopter's old hook and "migrate" it into the .d directory.
test('#58 render leaves a .githooks/pre-commit that is already the managed dispatcher alone, even with no lock entry for it', () => {
  const { cliPath, dir } = buildFloorFixture();
  const repo = buildFloorRepo();
  mkdirSync(join(repo, '.githooks'), { recursive: true });
  copyFileSync(join(dir, 'modules', 'github', 'files', 'githooks', 'pre-commit'), join(repo, '.githooks', 'pre-commit'));

  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.doesNotMatch(dry.out, /would move|Moved/);
  const j = JSON.parse(runCli(cliPath, ['render', '--repo', repo, '--json']).out);
  assert.deepEqual(j.migrations, []);

  const applied = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(applied.code, 0, applied.out + applied.err);
  assert.ok(!existsSync(join(repo, '.githooks', 'pre-commit.d', '15-local')), 'the dispatcher is not parked as a local hook');
});

// R2: the other file that lives at that path. A repo's own pre-commit hook is
// not a copy of anything of ours, so it goes to 15-local -- after the branch
// guard, before the secrets backstop -- and the line says whose file it is.
test('#58 render --apply moves a repo\'s OWN unmanaged pre-commit to pre-commit.d/15-local, and still offers the secrets scaffold', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  mkdirSync(join(repo, '.githooks'), { recursive: true });
  writeFileSync(join(repo, '.githooks', 'pre-commit'), OWN_PRE_COMMIT);
  chmodSync(join(repo, '.githooks', 'pre-commit'), 0o755);

  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /would move \.githooks\/pre-commit \(your own pre-commit hook\) to \.githooks\/pre-commit\.d\/15-local; the house dispatcher now runs it after the branch guard/);
  assert.doesNotMatch(dry.out, /old template/, 'a repo\'s own hook must never be described as a copy of house\'s template');

  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^Moved \.githooks\/pre-commit \(your own pre-commit hook\) to \.githooks\/pre-commit\.d\/15-local; the house dispatcher now runs it after the branch guard$/m);

  // Their hook survives verbatim, one step ahead of the secrets backstop.
  assert.equal(readFileSync(join(repo, '.githooks', 'pre-commit.d', '15-local'), 'utf8'), OWN_PRE_COMMIT);
  assert.equal(modeOf(join(repo, '.githooks', 'pre-commit.d', '15-local')), 0o755);
  // And because this repo never had our template, it is still offered one: the
  // scaffold record must NOT have been pointed at 15-local.
  assert.equal(readFileSync(join(repo, '.githooks', 'pre-commit.d', '20-secrets'), 'utf8'), SECRETS_TEMPLATE_BODY);
  const lock = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'));
  assert.deepEqual(lock.scaffolds.find((e) => e.template === 'pre-commit.d/20-secrets'),
    { template: 'pre-commit.d/20-secrets', path: '.githooks/pre-commit.d/20-secrets' });

  // Idempotent, like the other destination.
  const again = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.doesNotMatch(again.out, /Moved|would move/);
  assert.equal(readFileSync(join(repo, '.githooks', 'pre-commit.d', '15-local'), 'utf8'), OWN_PRE_COMMIT);
});

// #965: the real secrets template, so what render lists comes from the
// scaffold's own matching and not from a copy of its patterns.
const REAL_SECRETS_TEMPLATE = join(HERE, '..', 'plugins', 'house', 'templates', 'pre-commit.d', '20-secrets');

// GITHUB_ACTIONS is set either way, since this suite runs in a workflow too.
function renderNewSecretsScaffold(files, body = readFileSync(REAL_SECRETS_TEMPLATE, 'utf8'), actions = '') {
  const { dir, cliPath } = buildFloorFixture();
  writeTree(dir, { 'templates/pre-commit.d/20-secrets': body });
  const repo = buildFloorRepo(files);
  return { repo, cliPath, r: runCli(cliPath, ['render', '--repo', repo, '--apply'], { GITHUB_ACTIONS: actions }) };
}

test('#965 render --apply: a new secrets scaffold lists the tracked files it would refuse, with the ALLOWLIST remedy', () => {
  const { r, repo, cliPath } = renderNewSecretsScaffold({ 'schema.sql': 'x\n', 'queries/a.sql': 'x\n', 'migrations/001.sql': 'x\n', 'README.md': '# hi\n' });
  assert.equal(r.code, 0, r.out + r.err);
  // migrations/001.sql is allowlisted, so it is not listed.
  assert.match(r.out, /will refuse a commit that adds or changes any of these tracked files \(2\):\n {2}queries\/a\.sql\n {2}schema\.sql\nFor each one that is safe to commit, add an ALLOWLIST line with its reason/);
  // The next render writes no scaffold, so it has nothing to say.
  const again = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.doesNotMatch(again.out + again.err, /will refuse|could not check which tracked files/);
});

test('#965 render --apply: a new secrets scaffold that would refuse nothing tracked says nothing', () => {
  const { r } = renderNewSecretsScaffold({ 'README.md': '# hi\n', 'src/a.js': '//a\n' });
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /Scaffolded[\s\S]*20-secrets/);
  assert.doesNotMatch(r.out + r.err, /will refuse|could not check which tracked files/);
});

test('#965 render --apply: a long list of refused files is cut, with the count of the rest', () => {
  const files = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`data/f${String(i).padStart(2, '0')}.csv`, 'x\n']));
  const { r } = renderNewSecretsScaffold(files);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /tracked files \(25\):/);
  assert.equal(r.out.match(/^ {2}data\/f\d\d\.csv$/gm).length, 20);
  assert.match(r.out, /^ {2}and 5 more \(`bash \.githooks\/pre-commit\.d\/20-secrets --tracked` lists them all\)$/m);
});

test('#965 render --apply: in a workflow, whose log can be public, the count is printed and no file name', () => {
  const { r } = renderNewSecretsScaffold({ 'schema.sql': 'x\n', 'queries/a.sql': 'x\n' }, undefined, 'true');
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /will refuse a commit that adds or changes 2 tracked file\(s\)/);
  assert.doesNotMatch(r.out + r.err, /schema\.sql|queries/);
});

test('#965 render --apply: a check that cannot run says so and does not fail the render', () => {
  const { r } = renderNewSecretsScaffold({ 'schema.sql': 'x\n' }, '#!/usr/bin/env bash\necho "boom" >&2\nexit 3\n');
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.err, /warning: could not check which tracked files \.githooks\/pre-commit\.d\/20-secrets would refuse \(boom\)/);
});

test('#58 render --apply writes every .githooks file executable, and restores a mode bit a later chmod dropped', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();

  const first = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(first.code, 0, first.out + first.err);
  for (const rel of FLOOR_FILES) {
    assert.equal(modeOf(join(repo, '.githooks', rel)), 0o755, `.githooks/${rel} is not 0755`);
  }
  // The scaffold in the same directory is run by the dispatcher, so it gets the
  // bit too.
  assert.equal(modeOf(join(repo, '.githooks', 'pre-commit.d', '20-secrets')), 0o755);

  // A checkout, an unzip, or a stray chmod can drop the bit without touching a
  // byte, which git reads as "no hook here". That file classifies `clean`
  // (content matches the lock), so only a mode pass catches it.
  chmodSync(join(repo, '.githooks', 'pre-push'), 0o644);
  const second = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(second.code, 0, second.out + second.err);
  assert.equal(modeOf(join(repo, '.githooks', 'pre-push')), 0o755, 'a clean file that lost the execute bit was not restored');
});

// R3: restoring the execute bit is not permission to widen the file. A 0600
// hook is somebody's deliberate choice (a shared machine, a tight umask), and
// git only needs the OWNER to be able to run it, so the bit is added per class
// that already has read: 0600 becomes 0700, never 0755.
test('#58 render --apply adds the execute bit per class that can read, and never widens a 0600 hook to 0755', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);

  chmodSync(join(repo, '.githooks', 'pre-push'), 0o600);
  chmodSync(join(repo, '.githooks', 'pre-commit'), 0o640);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(modeOf(join(repo, '.githooks', 'pre-push')), 0o700, 'a 0600 hook must come back as 0700, not 0755');
  assert.equal(modeOf(join(repo, '.githooks', 'pre-commit')), 0o750, 'the group could read, so the group gets execute; other still gets nothing');
});

test('#58 render --apply arms the floor: core.hooksPath points at this repo\'s own .githooks', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), '', 'precondition: a fresh clone has no hooksPath');

  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), floorDir(repo));
  assert.match(r.out, /house: armed git hooks \(core\.hooksPath=/);

  // Already armed: silent on the next render, so the line means something.
  const again = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.doesNotMatch(again.out, /armed git hooks/);
});

// R1: SessionStart fires the arming script, and sessions start in bunches (a
// window per worktree, a render running beside them). They all reach for
// .git/config at once, one wins the lock, and the losers used to announce
// "the git-hook floor is NOT armed" about a repo that had just been armed --
// seven false alarms in ten concurrent runs. A loser now re-reads the setting
// before it says anything, because the question is whether the repo is armed,
// not whether THIS process is the one that armed it.
test('#58 arming is concurrency-safe: eight simultaneous runs never report NOT armed', async () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  execFileSync('git', ['-C', repo, 'config', '--unset', 'core.hooksPath']);
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), '', 'precondition: every run starts from unarmed');

  const runs = await Promise.all(Array.from({ length: 8 }, () => new Promise((resolve) => {
    const p = spawn('bash', [REAL_ARM_SCRIPT, '--repo', repo], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve({ code, out, err }));
  })));

  for (const r of runs) {
    assert.equal(r.code, 0, `arming must never exit non-zero: ${r.err}`);
    assert.doesNotMatch(r.out, /NOT armed/, `a losing run reported the repo unarmed: ${r.out}`);
    assert.doesNotMatch(r.out, /could not set core\.hooksPath/, r.out);
  }
  // One value, and it is the floor: the losers wrote nothing and claimed nothing.
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), floorDir(repo));
  assert.equal(
    execFileSync('git', ['-C', repo, 'config', '--get-all', 'core.hooksPath'], { encoding: 'utf8' }).trim().split('\n').length,
    1, 'core.hooksPath must not be written twice',
  );
});

test('#58 render --apply refuses to arm a repo whose .git/hooks already holds a foreign executable hook, and names it', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  // A hand-written hook, or one the pre-commit framework / lefthook installed.
  // core.hooksPath REPLACES .git/hooks wholesale, so arming would disable it.
  const foreign = join(repo, '.git', 'hooks', 'pre-commit');
  mkdirSync(dirname(foreign), { recursive: true });
  writeFileSync(foreign, '#!/bin/sh\nexit 0\n');
  chmodSync(foreign, 0o755);

  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), '', 'house must not arm over a foreign hook');
  assert.match(r.out, /git-hook floor NOT armed/);
  assert.match(r.out, /pre-commit/);
  assert.match(r.out, /chain them|move them into/);

  // Negative control: a .sample file is not a hook git runs, so it must not
  // block arming. Removing the foreign hook clears the block on the next run.
  rmSync(foreign);
  writeFileSync(join(repo, '.git', 'hooks', 'pre-push.sample'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(repo, '.git', 'hooks', 'pre-push.sample'), 0o755);
  const after = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), floorDir(repo), 'a .sample must not count as a foreign hook');
  assert.match(after.out, /house: armed git hooks/);
});

test('#58 render --apply leaves a core.hooksPath that points elsewhere alone, and says how to chain the floor from there', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  mkdirSync(join(repo, '.husky', '_'), { recursive: true });
  execFileSync('git', ['-C', repo, 'config', 'core.hooksPath', '.husky/_']);

  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), '.husky/_', 'house must never overwrite somebody else\'s hooksPath');
  assert.match(r.out, /core\.hooksPath is \.husky\/_/);
  assert.match(r.out, /git-hook floor NOT armed/);
  assert.match(r.out, /chain it: add 'bash .*\/\.githooks\/pre-commit "\$@"'/);
});

// #208: a repo moved after arming (mv ~/Documents/x ~/code/x) keeps a local
// core.hooksPath naming the old, now-missing .githooks, and the agent cannot
// unset it. Only a dead, absolute, local, floor-shaped value is replaced.
test('#208 render --apply re-arms a local core.hooksPath that names a .githooks that no longer exists', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  const dead = join(tmpdir(), 'house-moved-gone', 'repo', '.githooks');
  execFileSync('git', ['-C', repo, 'config', 'core.hooksPath', dead]);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), floorDir(repo));
  assert.match(r.out, /core\.hooksPath pointed at .*house-moved-gone.*, which is not a directory \(a moved repo\?\); re-armed to /);
});

test('#208 a core.hooksPath that exists, is relative, or does not end in /.githooks is left alone', () => {
  const { cliPath } = buildFloorFixture();
  const live = buildFloorRepo();
  const liveDir = join(mkdtempSync(join(tmpdir(), 'house-live-')), '.githooks');
  CLEANUP_DIRS.push(dirname(liveDir));
  mkdirSync(liveDir);
  execFileSync('git', ['-C', live, 'config', 'core.hooksPath', liveDir]);
  assert.match(runCli(cliPath, ['render', '--repo', live, '--apply']).out, /git-hook floor NOT armed/);
  assert.equal(gitConfigGet(live, 'core.hooksPath'), liveDir, 'a live foreign value stays');

  for (const odd of [join(tmpdir(), 'house-moved-gone', 'hooks'), '.gone/.githooks']) {
    const repo = buildFloorRepo();
    execFileSync('git', ['-C', repo, 'config', 'core.hooksPath', odd]);
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(gitConfigGet(repo, 'core.hooksPath'), odd, `${odd} must stay`);
    assert.match(r.out, /git-hook floor NOT armed/);
  }
});

test('#208 a linked worktree with a dead floor-shaped core.hooksPath writes nothing and prints the main-checkout command', () => {
  const { cliPath } = buildFloorFixture();
  const main = buildFloorRepo();
  const wt = join(mkdtempSync(join(tmpdir(), 'house-wt-')), 'wt');
  CLEANUP_DIRS.push(dirname(wt));
  execFileSync('git', ['-C', main, 'worktree', 'add', '-q', '-b', 'feat/y', wt], { stdio: 'pipe' });
  const dead = join(tmpdir(), 'house-moved-gone', 'repo', '.githooks');
  execFileSync('git', ['-C', main, 'config', 'core.hooksPath', dead]);
  const r = runCli(cliPath, ['render', '--repo', wt, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(gitConfigGet(main, 'core.hooksPath'), dead, 'a worktree must not write the shared hooksPath');
  assert.match(r.out, /which is not a directory/);
  assert.match(r.out, /shared with the main checkout, so set it there: git config core\.hooksPath/);
});

test('#208 doctor advises render, not unset, for a dead floor-shaped core.hooksPath, in a main checkout and a linked worktree', () => {
  const { cliPath } = buildFloorFixture();
  const main = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', main, '--apply']).code, 0);
  const wt = join(mkdtempSync(join(tmpdir(), 'house-wt-')), 'wt');
  CLEANUP_DIRS.push(dirname(wt));
  execFileSync('git', ['-C', main, 'worktree', 'add', '-q', '-b', 'feat/z', wt], { stdio: 'pipe' });
  execFileSync('git', ['-C', main, 'config', 'core.hooksPath', join(tmpdir(), 'house-moved-gone', 'repo', '.githooks')]);
  assert.equal(runCli(cliPath, ['render', '--repo', wt, '--apply']).code, 0);

  const m = runCli(cliPath, ['doctor', '--repo', main]).out;
  assert.match(m, /git-hook floor: NOT armed -- .*is not a directory \(a moved repo\?\)\n  next: run `house render --apply`/);
  assert.doesNotMatch(m, /unset it/);

  const w = runCli(cliPath, ['doctor', '--repo', wt]).out;
  assert.match(w, /next: run `house render --apply` \(or start a session\) in the main checkout; its config holds the key/);
  assert.doesNotMatch(w, /unset it/);
});

// #208: doctor and the arming script share one verdict (the probe's hooksPathDead),
// so the advice doctor prints is what render then does.
test('#208 doctor and render agree: a regular file at a floor-shaped hooksPath is re-armed, an included foreign config\'s dead value is not', () => {
  const { cliPath } = buildFloorFixture();

  const fileRepo = buildFloorRepo();
  const asFile = join(mkdtempSync(join(tmpdir(), 'house-file-')), '.githooks');
  CLEANUP_DIRS.push(dirname(asFile));
  writeFileSync(asFile, 'not a directory');
  assert.equal(runCli(cliPath, ['render', '--repo', fileRepo, '--apply']).code, 0);
  execFileSync('git', ['-C', fileRepo, 'config', 'core.hooksPath', asFile]);
  const fd = runCli(cliPath, ['doctor', '--repo', fileRepo]).out;
  assert.match(fd, /is not a directory \(a moved repo\?\)\n  next: run `house render --apply`/);
  assert.doesNotMatch(fd, /unset it/);
  assert.equal(runCli(cliPath, ['render', '--repo', fileRepo, '--apply']).code, 0);
  assert.equal(gitConfigGet(fileRepo, 'core.hooksPath'), floorDir(fileRepo), 'render re-arms what doctor said it would');

  // The dead value lives in ANOTHER repo's config, pulled in by an include: not
  // this repo's local value, so neither doctor nor render may treat it as dead.
  const other = buildFloorRepo();
  const dead = join(tmpdir(), 'house-moved-gone', 'repo', '.githooks');
  execFileSync('git', ['-C', other, 'config', 'core.hooksPath', dead]);
  const incRepo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', incRepo, '--apply']).code, 0);
  execFileSync('git', ['-C', incRepo, 'config', '--unset', 'core.hooksPath']);
  execFileSync('git', ['-C', incRepo, 'config', 'include.path', join(other, '.git', 'config')]);
  assert.equal(gitConfigGet(incRepo, 'core.hooksPath'), dead, 'precondition: the include supplies the value');
  const id = runCli(cliPath, ['doctor', '--repo', incRepo]).out;
  assert.match(id, /which is not this repo's \.githooks/);
  assert.doesNotMatch(id, /is not a directory \(a moved repo\?\)/);
  const r = runCli(cliPath, ['render', '--repo', incRepo, '--apply']);
  assert.match(r.out, /git-hook floor NOT armed; chain it/);
  assert.equal(gitConfigGet(incRepo, 'core.hooksPath'), dead);
});

test('#208 doctor with a dead hooksPath and a foreign hook says what render will require, and render refuses', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const dead = join(tmpdir(), 'house-moved-gone', 'repo', '.githooks');
  execFileSync('git', ['-C', repo, 'config', 'core.hooksPath', dead]);
  const foreign = join(repo, '.git', 'hooks', 'pre-commit');
  mkdirSync(dirname(foreign), { recursive: true });
  writeFileSync(foreign, '#!/bin/sh\nexit 0\n');
  chmodSync(foreign, 0o755);

  const d = runCli(cliPath, ['doctor', '--repo', repo]).out;
  assert.match(d, /render refuses to re-arm over them/);
  assert.doesNotMatch(d, /re-arms it to this repo/);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.match(r.out, /already has its own executable hook/);
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), dead, 'render leaves the dead value while a foreign hook blocks arming');
});

// core.hooksPath lives in the config a linked worktree SHARES with its main
// checkout. Arming from inside a worktree would therefore point the whole clone
// at a directory that disappears when the worktree is removed, after which git
// runs no hooks at all and says nothing: the exact silent fail-open the floor
// exists to close. house's own convention is a worktree per change, so this is
// the common path, not an exotic one.
test('#58 render --apply inside a linked worktree never writes the shared core.hooksPath, and says where to set it', () => {
  const { cliPath } = buildFloorFixture();
  const main = buildFloorRepo();
  const wt = join(mkdtempSync(join(tmpdir(), 'house-wt-')), 'wt');
  CLEANUP_DIRS.push(dirname(wt));
  execFileSync('git', ['-C', main, 'worktree', 'add', '-q', '-b', 'feat/x', wt], { stdio: 'pipe' });

  const r = runCli(cliPath, ['render', '--repo', wt, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(existsSync(join(wt, '.githooks', 'pre-push')), 'the floor is still rendered into the worktree');
  assert.equal(gitConfigGet(main, 'core.hooksPath'), '', 'a worktree must not write the shared hooksPath');
  assert.match(r.out, /shared with the main checkout, so set it there/);
  assert.match(r.out, new RegExp(join(realpathSync(main), '.githooks').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const wj = JSON.parse(runCli(cliPath, ['doctor', '--repo', wt, '--json']).out);
  assert.equal(wj.gitHookFloor.linkedWorktree, true);
  assert.equal(wj.gitHookFloor.armed, false);
  assert.match(runCli(cliPath, ['doctor', '--repo', wt]).out, /shared with the main checkout, so arm it there/);

  // Arming the main checkout arms the worktree too: the hooks ask git for the
  // toplevel themselves, so one absolute path serves every worktree.
  assert.equal(runCli(cliPath, ['render', '--repo', main, '--apply']).code, 0);
  assert.equal(gitConfigGet(main, 'core.hooksPath'), floorDir(main));
  const armedWt = JSON.parse(runCli(cliPath, ['doctor', '--repo', wt, '--json']).out);
  assert.equal(armedWt.gitHookFloor.armed, true, 'the worktree inherits the main checkout\'s hooksPath');
  assert.doesNotMatch(runCli(cliPath, ['render', '--repo', wt, '--apply']).out, /NOT armed/);
});

test('#58 doctor reports the git-hook floor in every state, in text and as gitHookFloor in --json', () => {
  const { cliPath } = buildFloorFixture();

  // 1) Rendered and armed by render --apply.
  const armed = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', armed, '--apply']).code, 0);
  const a = runCli(cliPath, ['doctor', '--repo', armed]);
  assert.equal(a.code, 0);
  assert.match(a.out, new RegExp(`git-hook floor: armed \\(core\\.hooksPath=${floorDir(armed).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const aj = JSON.parse(runCli(cliPath, ['doctor', '--repo', armed, '--json']).out);
  assert.equal(aj.gitHookFloor.applicable, true);
  assert.equal(aj.gitHookFloor.rendered, true);
  assert.equal(aj.gitHookFloor.armed, true);
  assert.equal(aj.gitHookFloor.hooksPath, floorDir(armed));
  assert.deepEqual(aj.gitHookFloor.foreignHooks, []);
  assert.deepEqual(aj.gitHookFloor.nonExecutable, []);
  assert.match(aj.gitHookFloor.gitVersion, /^\d+\.\d+/);
  assert.equal(typeof aj.gitHookFloor.referenceTransactionSupported, 'boolean');
  // reference-transaction only exists on git 2.28+, and doctor says which side
  // of that line this machine is on rather than implying full coverage.
  assert.match(a.out, aj.gitHookFloor.referenceTransactionSupported
    ? /reference-transaction: supported by git .* \(>= 2\.28\)/
    : /reference-transaction: inert on git .* \(needs 2\.28\)/);

  assert.deepEqual(aj.gitHookFloor.missing, [], 'a complete floor reports nothing missing');

  // 2) Adopted (branchPolicy pr) but never rendered.
  const unrendered = buildFloorRepo();
  const u = runCli(cliPath, ['doctor', '--repo', unrendered]);
  assert.match(u.out, /git-hook floor: not rendered here/);
  const uj = JSON.parse(runCli(cliPath, ['doctor', '--repo', unrendered, '--json']).out);
  assert.equal(uj.gitHookFloor.rendered, false);
  assert.deepEqual(uj.gitHookFloor.missing.slice().sort(), FLOOR_FILES.slice().sort(), 'every floor file is reported missing');
  for (const rel of FLOOR_FILES) assert.ok(u.out.includes(`.githooks/${rel}`), `doctor must name .githooks/${rel}`);

  // 2b) R4: rendered EXCEPT the library every guard sources. `rendered` is all
  // seven or nothing, because a floor missing only house-lib.sh fails every
  // commit closed and "rendered: true" would send the reader to the wrong file.
  const halfRendered = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', halfRendered, '--apply']).code, 0);
  rmSync(join(halfRendered, '.githooks', 'house-lib.sh'));
  const h = runCli(cliPath, ['doctor', '--repo', halfRendered]);
  assert.match(h.out, /git-hook floor: not rendered here \(missing: \.githooks\/house-lib\.sh\)$/m);
  const hj = JSON.parse(runCli(cliPath, ['doctor', '--repo', halfRendered, '--json']).out);
  assert.equal(hj.gitHookFloor.rendered, false);
  assert.deepEqual(hj.gitHookFloor.missing, ['house-lib.sh']);

  // 3) Rendered but not armed: the floor is on disk and inert, which is the
  // state every fresh clone starts in and the one the checker cannot see.
  const inert = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', inert, '--apply']).code, 0);
  execFileSync('git', ['-C', inert, 'config', '--unset', 'core.hooksPath']);
  const i = runCli(cliPath, ['doctor', '--repo', inert]);
  assert.match(i.out, /git-hook floor: NOT armed -- core\.hooksPath is unset in this clone/);
  const ij = JSON.parse(runCli(cliPath, ['doctor', '--repo', inert, '--json']).out);
  assert.equal(ij.gitHookFloor.armed, false);
  assert.equal(ij.gitHookFloor.hooksPath, null);
  // A floor file that lost its execute bit is reported, not silently tolerated.
  chmodSync(join(inert, '.githooks', 'pre-push'), 0o644);
  const i2 = runCli(cliPath, ['doctor', '--repo', inert]);
  assert.match(i2.out, /not executable \(git silently ignores a hook without the bit\): pre-push/);
  assert.deepEqual(JSON.parse(runCli(cliPath, ['doctor', '--repo', inert, '--json']).out).gitHookFloor.nonExecutable, ['pre-push']);

  // 4) Not adopted at all: no house.json, so there is no policy to enforce.
  const plain = buildTargetRepo();
  const p = runCli(cliPath, ['doctor', '--repo', plain]);
  assert.match(p.out, /git-hook floor: not applicable/);
  assert.equal(JSON.parse(runCli(cliPath, ['doctor', '--repo', plain, '--json']).out).gitHookFloor.applicable, false);
});

// ADR 0027: arming no longer depends on the branch policy. Under direct the
// floor's branch guard stands down by itself, and the secrets hooks the same
// dispatchers run are what arming is for.
test('ADR 0027: render arms a direct repo, and doctor says the branch guard stands down while the floor runs', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, branchPolicy: 'direct', modules: { github: { enabled: true, config: {} } } });
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), floorDir(repo), 'render arms the floor under direct');
  const d = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.match(d.out, /effective branch guard: NONE \(branchPolicy direct\)/);
  assert.match(d.out, /git-hook floor: armed \(core\.hooksPath=/);
  assert.match(d.out, /branchPolicy direct: the floor's branch guard stands down, and the rest of the floor .* still runs when armed/);
  const dj = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.equal(dj.gitHookFloor.applicable, true);
  assert.equal(dj.gitHookFloor.branchPolicy, 'direct');
  assert.equal(dj.gitHookFloor.armed, true);
  // The pr repo gets no such line (negative control).
  const pr = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', pr, '--apply']).code, 0);
  assert.doesNotMatch(runCli(cliPath, ['doctor', '--repo', pr]).out, /branchPolicy direct: /);
});

// ADR 0027: doctor's floor line and the arming script read the github module
// switch from the same place, house.json at HEAD (the working tree only when
// HEAD has none), so an uncommitted edit cannot make them disagree. Each state
// is fed to both, and both must give the same answer.
test('ADR 0027: doctor and the arming script agree on the github switch when HEAD and the working tree differ', () => {
  const fx = buildFloorFixture();
  const arm = join(fx.dir, 'hooks', 'arm-git-hooks.sh');
  const armFresh = (repo) => {
    spawnSync('git', ['-C', repo, 'config', '--unset', 'core.hooksPath']);
    spawnSync('bash', [arm, '--repo', repo], { encoding: 'utf8' });
    return gitConfigGet(repo, 'core.hooksPath') === floorDir(repo);
  };
  // writeHouseJson commits; these edits must stay in the working tree.
  const editWorkingTree = (repo, data) => writeFileSync(join(repo, 'house.json'), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  const floorLine = (repo) => runCli(fx.cliPath, ['doctor', '--repo', repo]).out.split('\n').find((l) => l.startsWith('git-hook floor:')) || '';
  const githubOn = { ...BASE_HOUSE_JSON, modules: { github: { enabled: true, config: {} } } };
  const githubOff = { ...BASE_HOUSE_JSON, modules: { github: { enabled: false, config: {} } } };

  // On at HEAD, off in the working tree: both read on.
  const onAtHead = buildTargetRepo();
  writeHouseJson(onAtHead, githubOn);
  assert.equal(runCli(fx.cliPath, ['render', '--repo', onAtHead, '--apply']).code, 0);
  commitAll(onAtHead, 'adopt with the github module on');
  editWorkingTree(onAtHead, githubOff);
  assert.equal(armFresh(onAtHead), true, 'arming reads HEAD, where the module is on');
  assert.doesNotMatch(floorLine(onAtHead), /^git-hook floor: off/, 'doctor must read HEAD too');

  // Off at HEAD, on in the working tree: both read off.
  const offAtHead = buildTargetRepo();
  writeHouseJson(offAtHead, githubOff);
  editWorkingTree(offAtHead, githubOn);
  assert.equal(armFresh(offAtHead), false, 'arming reads HEAD, where the module is off');
  assert.match(floorLine(offAtHead), /^git-hook floor: off/, 'doctor must read HEAD too');
});

// #888: the "effective branch guard" line read the working tree while the hooks
// and the arming probe read HEAD first, so with an uncommitted edit it named a
// policy nothing was applying.
test('#888 doctor: the effective branch guard follows house.json at HEAD, and says so when the working tree differs', () => {
  const { cliPath } = buildFloorFixture();
  const guardLines = (repo) => {
    const lines = runCli(cliPath, ['doctor', '--repo', repo]).out.split('\n').filter((l) => !l.startsWith('  next: '));
    return `${lines[0]}\n${/^ {2}policy: /.test(lines[1]) ? lines[1] : ''}`;
  };
  const pr = { ...BASE_HOUSE_JSON, modules: {} };
  const direct = { ...pr, branchPolicy: 'direct' };
  const repoWith = (committed) => { const r = buildTargetRepo(); writeHouseJson(r, committed); return r; };
  const edit = (repo, data) => writeFileSync(join(repo, 'house.json'), `${JSON.stringify(data, null, 2)}\n`, 'utf8');

  const prAtHead = repoWith(pr);
  assert.match(guardLines(prAtHead), /^effective branch guard: plugin .*\n$/, 'nothing to say while the two agree');
  edit(prAtHead, direct);
  assert.match(guardLines(prAtHead), /^effective branch guard: plugin .*\n {2}policy: branchPolicy "pr" from house\.json at HEAD governs, not the uncommitted "direct" in the working tree$/);

  const directAtHead = repoWith(direct);
  edit(directAtHead, pr);
  assert.match(guardLines(directAtHead), /^effective branch guard: NONE \(branchPolicy direct\)\n {2}policy: branchPolicy "direct" from house\.json at HEAD governs, not the uncommitted "pr" in the working tree$/);

  const deleted = repoWith(pr);
  rmSync(join(deleted, 'house.json'));
  assert.match(guardLines(deleted), /^effective branch guard: plugin .*\n {2}policy: branchPolicy "pr" from house\.json at HEAD governs, and the working tree has no readable house\.json$/);

  // Never committed: the hooks fall back to the working tree, and so does this.
  const fresh = buildTargetRepo();
  edit(fresh, direct);
  assert.match(guardLines(fresh), /^effective branch guard: NONE \(branchPolicy direct\)\n$/);
});

test('#58 init: the wiring block names the once-per-clone arming command', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildTargetRepo();
  const r = runCli(cliPath, ['init', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /git config core\.hooksPath "\$\(pwd\)\/\.githooks"/);
  assert.match(r.out, /--marketplace dubbl-a\/house-rules#v9\.9\.9 --scope user/, 'the install command is pinned to the loaded release (#921)');
  const { wiring } = JSON.parse(runCli(cliPath, ['init', '--repo', repo, '--json']).out);
  assert.ok(wiring.some((l) => l.includes('core.hooksPath')), '--json wiring carries the same line');
  assert.ok(wiring.some((l) => l.includes('--marketplace dubbl-a/house-rules#v9.9.9 --scope user')), '--json wiring carries the pinned install command (#924)');
});

test('#18 doctor: one ignore rule is reported once, not once per vendored file, and --json collapses the same way', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', '.gitignore': '.claude/\n' });
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} }, beta: { enabled: true, config: { slot: ['src/**'] } } } });
  const rendered = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(rendered.code, 0, rendered.out + rendered.err);
  const lock = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'));
  assert.equal(lock.files.filter((e) => e.path.startsWith('.claude/rules/house/') && e.kind !== 'rules-list').length, 2, 'two vendored rules under the ignored dir');
  const d = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  const rules = d.ignoredDests.filter((e) => e.path.startsWith('.claude/rules/house'));
  assert.equal(rules.length, 1, `one entry for the rules dir, got ${JSON.stringify(rules)}`);
  assert.equal(rules[0].path, '.claude/rules/house/**');
  const text = runCli(cliPath, ['doctor', '--repo', repo]).out;
  const line = text.split('\n').find((l) => l.startsWith('git-ignored house destinations:'));
  assert.equal((line.match(/\.gitignore:1/g) || []).length, 1, `the rule is cited once on the line: ${line}`);
});

// ── targets: the AGENTS.md block for Codex and Gemini CLI (ADR 0015) ──────
//
// A fixture with a claude-code module beside alpha, so the block can be shown
// to omit it: Claude Code already loads the vendored rules by path.
const CC_BODY = `# Claude Code rules

## Keep the root file short
Anchor: none (because fixture)
`;

function buildTargetsFixture() {
  const fx = buildFixturePlugin();
  writeTree(fx.dir, {
    'modules/claude-code/module.json': `${JSON.stringify({ name: 'claude-code', default: 'on', rules: ['rules/claude-code.md'], files: [], configSlots: [], defaultPaths: ['CLAUDE.md'] }, null, 2)}\n`,
    'modules/claude-code/rules/claude-code.md': CC_BODY,
  });
  return fx;
}

function targetsRepo(extra = {}) {
  return buildTargetRepo({ 'README.md': '# hi\n', 'CLAUDE.md': '# root\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', ...extra });
}

function targetsHouse(targets, modules = { 'claude-code': { enabled: true, config: {} }, alpha: { enabled: true, config: {} } }) {
  return { ...BASE_HOUSE_JSON, ...(targets ? { targets } : {}), modules };
}

test('targets: render --apply creates AGENTS.md holding only the block, lists every module but claude-code, and locks the block', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo();
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  const raw = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  assert.match(raw.split('\n')[0], /^<!-- house-managed:begin v9\.9\.9 .*-->$/);
  assert.ok(raw.endsWith('<!-- house-managed:end -->\n'), 'the block is the whole file');
  assert.equal((raw.match(/house-managed:begin/g) || []).length, 1);
  assert.match(raw, /\.claude\/rules\/house\//);
  assert.match(raw, /^### alpha$/m);
  assert.match(raw, /^Applies to: `src\/\*\*`, `scripts\/\*\*`$/m);
  assert.match(raw, /^Full text: `\.claude\/rules\/house\/alpha\.md`$/m);
  assert.match(raw, /^- Do the thing$/m);
  assert.doesNotMatch(raw, /^- Don't$/m, 'a bare Don\'t heading carries nothing as a bullet');
  assert.doesNotMatch(raw, /Body text for alpha/, 'headings only, never rule bodies');
  assert.doesNotMatch(raw, /### claude-code/, 'Claude Code loads its rules by path; the block omits the module');
  const lock = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'));
  const entry = lock.files.find((e) => e.path === 'AGENTS.md');
  assert.ok(entry, 'the block has its own lock entry');
  assert.equal(entry.kind, 'block');
  assert.match(entry.bodySha256, /^[0-9a-f]{64}$/);
  assert.ok(!existsSync(join(repo, 'GEMINI.md')), 'no gemini target, no GEMINI.md');
  // Idempotent: a second render writes nothing new.
  const again = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(again.code, 0, again.out + again.err);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), raw);
});

test('targets: an adopter\'s text above and below the block survives a re-render byte for byte', () => {
  const { cliPath } = buildTargetsFixture();
  const above = '# Our agents\n\nShared text every agent reads.\n';
  const repo = targetsRepo({ 'AGENTS.md': above });
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  let raw = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  assert.ok(raw.startsWith(above), 'existing text kept as the prefix');
  const below = '\n## After the block\n\nMore adopter text.\n';
  writeFileSync(join(repo, 'AGENTS.md'), `${raw}${below}`);
  const withBlock = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  // Change the plan so the block really is rewritten: enable beta.
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex'], {
    'claude-code': { enabled: true, config: {} }, alpha: { enabled: true, config: {} }, beta: { enabled: true, config: { slot: ['src/**'] } },
  }));
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  raw = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  assert.match(raw, /^### beta$/m, 'the block was rewritten');
  assert.notEqual(raw, withBlock);
  assert.ok(raw.startsWith(above), 'text above the block unchanged');
  assert.ok(raw.endsWith(`<!-- house-managed:end -->\n${below}`), 'text below the block unchanged');
});

test('targets: dropping codex and gemini removes the block, restores the adopter file, and deletes a file that held only the block', () => {
  const { cliPath } = buildTargetsFixture();
  const mine = '# Ours\n\nKeep me.\n';
  const repoA = targetsRepo({ 'AGENTS.md': mine });
  writeHouseJson(repoA, targetsHouse(['claude-code', 'codex', 'gemini']));
  assert.equal(runCli(cliPath, ['render', '--repo', repoA, '--apply']).code, 0);
  assert.notEqual(readFileSync(join(repoA, 'AGENTS.md'), 'utf8'), mine);
  writeHouseJson(repoA, targetsHouse(['claude-code']));
  const r = runCli(cliPath, ['render', '--repo', repoA, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(join(repoA, 'AGENTS.md'), 'utf8'), mine, 'adopter text restored exactly');
  assert.ok(!JSON.parse(readFileSync(join(repoA, '.house', 'lock.json'), 'utf8')).files.some((e) => e.path === 'AGENTS.md'));

  const repoB = targetsRepo();
  writeHouseJson(repoB, targetsHouse(['claude-code', 'codex']));
  assert.equal(runCli(cliPath, ['render', '--repo', repoB, '--apply']).code, 0);
  assert.ok(existsSync(join(repoB, 'AGENTS.md')));
  writeHouseJson(repoB, targetsHouse(null));
  assert.equal(runCli(cliPath, ['render', '--repo', repoB, '--apply']).code, 0);
  assert.ok(!existsSync(join(repoB, 'AGENTS.md')), 'nothing but the block was there, so the file goes');
});

// ADR 0026: the block sends another agent to `--coload-for` always, and to
// `--floor-status` only where render vendors the floor, under either policy
// (ADR 0027); with no floor that command prints NOT ARMED on every machine.
test('targets: the block names --floor-status only where render vendors the git-hook floor', () => {
  const COLOAD = /run `node \.house\/check\.mjs --coload-for <repo-relative path>` and read every rule file it lists/;
  const FLOOR = /`node \.house\/check\.mjs --floor-status`; if it prints `floor: NOT ARMED`, tell the user before you commit\./;
  const blockFor = (fx, policy, modules) => {
    const repo = buildTargetRepo({ 'README.md': '# hi\n' });
    writeHouseJson(repo, { ...BASE_HOUSE_JSON, branchPolicy: policy, targets: ['claude-code', 'codex'], modules });
    const r = runCli(fx.cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 0, r.out + r.err);
    return readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  };
  const floorFx = buildFloorFixture();
  const github = { github: { enabled: true, config: {} } };
  const withFloor = blockFor(floorFx, 'pr', github);
  assert.match(withFloor, FLOOR, 'a pr repo that vendors the floor gets the sentence');
  assert.match(withFloor, COLOAD);
  // ADR 0027: a direct repo is armed too, for the floor's secrets hooks.
  const direct = blockFor(floorFx, 'direct', github);
  assert.match(direct, FLOOR, 'a direct repo that vendors the floor gets the sentence');
  assert.match(direct, COLOAD);
  const noFloor = blockFor(buildTargetsFixture(), 'pr', { 'claude-code': { enabled: true, config: {} }, alpha: { enabled: true, config: {} } });
  assert.doesNotMatch(noFloor, /--floor-status/, 'no github module, no floor');
  assert.match(noFloor, COLOAD);
});

// #895: Codex spawns agents only when an applicable AGENTS.md or skill asks, so
// the block asks. Claude Code loads the same text through `@AGENTS.md`, so the
// paragraph is addressed to other agents.
test('targets: the block asks other agents to delegate a multi-file change and have a fresh agent review it', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo();
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  const paragraph = readFileSync(join(repo, 'AGENTS.md'), 'utf8').split('\n').find((l) => /explicitly asks for delegation/.test(l));
  assert.ok(paragraph, 'the block holds the delegation request');
  assert.match(paragraph, /^Other agents, where your host can spawn agents:/);
  assert.match(paragraph, /spawn a worker to implement it from a written brief/);
  assert.match(paragraph, /spawn a new agent to review it/);
  // Codex forks the parent's history into a spawned agent unless told not to.
  assert.match(paragraph, /without this conversation's history and given only the request and the diff/);
  assert.match(paragraph, /quick, targeted edit yourself/);
});

test('targets: a hand edit inside the block is refused and --force-managed AGENTS.md restores it; an edit outside is never refused', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo({ 'AGENTS.md': '# Ours\n' });
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const rendered = readFileSync(join(repo, 'AGENTS.md'), 'utf8');

  // Outside the markers: the adopter's own text, never read.
  const outside = rendered.replace('# Ours\n', '# Ours, edited\n');
  writeFileSync(join(repo, 'AGENTS.md'), outside);
  const ok = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(ok.code, 0, ok.out + ok.err);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), outside);

  // Inside the markers: refused, file untouched.
  const inside = outside.replace('- Do the thing\n', '- Do the thing, locally reworded\n');
  assert.notEqual(inside, outside);
  writeFileSync(join(repo, 'AGENTS.md'), inside);
  const refused = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(refused.code, 1, refused.out + refused.err);
  assert.match(refused.out, /REFUSE\s+AGENTS\.md/);
  assert.match(refused.out, /--force-managed AGENTS\.md/);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), inside);

  const forced = runCli(cliPath, ['render', '--repo', repo, '--apply', '--force-managed', 'AGENTS.md']);
  assert.equal(forced.code, 0, forced.out + forced.err);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), outside, 'block restored, outside edit kept');
});

test('targets: gemini scaffolds GEMINI.md importing AGENTS.md, unless Gemini is already wired or GEMINI.md exists', () => {
  const { cliPath } = buildTargetsFixture();
  const bare = targetsRepo();
  writeHouseJson(bare, targetsHouse(['claude-code', 'gemini']));
  const r = runCli(cliPath, ['render', '--repo', bare, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  const gemini = readFileSync(join(bare, 'GEMINI.md'), 'utf8');
  assert.match(gemini, /^@AGENTS\.md$/m);
  assert.ok(existsSync(join(bare, 'AGENTS.md')), 'gemini alone still gets the block');
  assert.ok(!JSON.parse(readFileSync(join(bare, '.house', 'lock.json'), 'utf8')).files.some((e) => e.path === 'GEMINI.md'), 'adopter-owned, never hash-checked');

  const settings = targetsRepo({ '.gemini/settings.json': JSON.stringify({ context: { fileName: ['AGENTS.md', 'GEMINI.md'] } }) });
  writeHouseJson(settings, targetsHouse(['claude-code', 'gemini']));
  assert.equal(runCli(cliPath, ['render', '--repo', settings, '--apply']).code, 0);
  assert.ok(!existsSync(join(settings, 'GEMINI.md')), 'settings already point Gemini CLI at AGENTS.md');

  const own = targetsRepo({ 'GEMINI.md': '# our gemini notes\n' });
  writeHouseJson(own, targetsHouse(['claude-code', 'gemini']));
  assert.equal(runCli(cliPath, ['render', '--repo', own, '--apply']).code, 0);
  assert.equal(readFileSync(join(own, 'GEMINI.md'), 'utf8'), '# our gemini notes\n', 'an existing GEMINI.md is never overwritten');
});

test('targets: doctor prints one line per target; only claude-code can carry verified evidence', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo();
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex', 'gemini']));
  const r = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(r.code, 0);
  assert.match(r.out, /^target claude-code: /m);
  assert.match(r.out, /^target codex: unverified: Codex fires no instructions-loaded event; git floor /m);
  assert.match(r.out, /^target gemini: unverified: Gemini CLI fires no instructions-loaded event; git floor /m);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.deepEqual(j.targets.map((t) => t.target), ['claude-code', 'codex', 'gemini']);
  assert.ok(j.targets.filter((t) => t.target !== 'claude-code').every((t) => t.verified === false));

  const plain = targetsRepo();
  writeHouseJson(plain, targetsHouse(null));
  const p = runCli(cliPath, ['doctor', '--repo', plain]);
  assert.match(p.out, /^target claude-code: /m);
  assert.doesNotMatch(p.out, /^target codex/m, 'absent targets means claude-code only');
});

// ── ADR 0015 review fixes ─────────────────────────────────────────────────

test('targets: add then remove restores a CRLF file with no trailing newline byte for byte', () => {
  const { cliPath } = buildTargetsFixture();
  for (const mine of ['# Ours\r\nline two', '# Ours\r\n', '# Ours\n\n\n', 'no newline']) {
    const repo = targetsRepo({ 'AGENTS.md': mine });
    writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
    assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
    assert.ok(readFileSync(join(repo, 'AGENTS.md'), 'utf8').startsWith(mine));
    writeHouseJson(repo, targetsHouse(null));
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), mine, `${JSON.stringify(mine)} restored exactly`);
  }
});

const FENCED_EXAMPLE = '# Ours\n\nAn example of the markers:\n\n```md\n<!-- house-managed:begin v1.0.0 -->\nexample body\n<!-- house-managed:end -->\n```\n';

// The marker lines are reserved for the house block (ADR 0015): a marker
// anywhere else, a code example included, is refused with every marker line
// named rather than parsed around, since each round of fence parsing found a
// new Markdown edge.
test('targets: marker lines quoted in an adopter code example refuse (exit 2) naming every marker line, file untouched', () => {
  const { cliPath } = buildTargetsFixture();
  for (const [mine, named] of [
    [FENCED_EXAMPLE, [6, 8]],
    ['# Ours\n\n<!-- house-managed:end -->\n', [3]],
  ]) {
    const repo = targetsRepo({ 'AGENTS.md': mine });
    writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
    for (const extra of [[], ['--force-managed', 'AGENTS.md']]) {
      const r = runCli(cliPath, ['render', '--repo', repo, '--apply', ...extra]);
      assert.equal(r.code, 2, `${JSON.stringify(mine)} ${extra.join(' ')}: ${r.out}${r.err}`);
      for (const n of named) assert.match(r.out, new RegExp(`AGENTS\\.md:${n}\\b`));
      assert.match(r.out, /reserved for the house block/);
      assert.match(r.out, /code examples/);
      assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), mine, 'file untouched');
    }
  }
});

test('targets: a repo with no block in the lock and no codex or gemini target never touches an AGENTS.md that quotes the markers', () => {
  const { cliPath } = buildTargetsFixture();
  for (const mine of [FENCED_EXAMPLE, '# Ours\n\n```\n<!-- house-managed:end -->\n```\n']) {
    for (const extra of [[], ['--force-managed', 'AGENTS.md']]) {
      const repo = targetsRepo({ 'AGENTS.md': mine });
      writeHouseJson(repo, targetsHouse(null));
      const r = runCli(cliPath, ['render', '--repo', repo, '--apply', ...extra]);
      assert.equal(r.code, 0, `${JSON.stringify(mine)} ${extra.join(' ')}: ${r.out}${r.err}`);
      assert.doesNotMatch(r.out, /REFUSE/);
      assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), mine, 'AGENTS.md byte-identical');
      assert.ok(existsSync(join(repo, '.claude', 'rules', 'house', 'alpha.md')), 'the rules still render');
    }
  }
});

test('targets: an indented marker line is reserved too, and named', () => {
  const { cliPath } = buildTargetsFixture();
  const mine = '# Ours\n\n    <!-- house-managed:end -->\n';
  const repo = targetsRepo({ 'AGENTS.md': mine });
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.out, /AGENTS\.md:3\b/);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), mine);
});

test('targets: the --json plan marks a reserved-marker refusal with its reason and 1-based marker lines', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo({ 'AGENTS.md': FENCED_EXAMPLE });
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  const r = runCli(cliPath, ['render', '--repo', repo, '--json']);
  assert.equal(r.code, 2, r.out + r.err);
  const entry = JSON.parse(r.out).plan.find((p) => p.path === 'AGENTS.md');
  assert.equal(entry.status, 'refuse');
  assert.equal(entry.reason, 'reserved');
  assert.deepEqual(entry.markerLines, [6, 8]);
});

test('targets: removal refuses (exit 2) naming the lines when the adopter quoted a marker beside the real block', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo({ 'AGENTS.md': '# Ours\n' });
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const quoted = `${readFileSync(join(repo, 'AGENTS.md'), 'utf8')}\n\`\`\`\n<!-- house-managed:begin v1.0.0 -->\n\`\`\`\n`;
  writeFileSync(join(repo, 'AGENTS.md'), quoted);
  writeHouseJson(repo, targetsHouse(null));
  for (const extra of [[], ['--force-managed', 'AGENTS.md']]) {
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply', ...extra]);
    assert.equal(r.code, 2, r.out + r.err);
    assert.match(r.out, /AGENTS\.md:3\b/);
    assert.match(r.out, /reserved for the house block/);
    assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), quoted, 'file untouched');
  }
});

test('targets: --force-managed after the end marker was deleted removes the stale body instead of doubling it', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo({ 'AGENTS.md': '# Ours\n' });
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const good = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  writeFileSync(join(repo, 'AGENTS.md'), good.replace('<!-- house-managed:end -->\n', ''));
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 2, 'refused without force');
  const forced = runCli(cliPath, ['render', '--repo', repo, '--apply', '--force-managed', 'AGENTS.md']);
  assert.equal(forced.code, 0, forced.out + forced.err);
  const raw = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  assert.equal((raw.match(/^## House rules$/gm) || []).length, 1, raw);
  assert.equal(raw, good);
});

test('targets: --force-managed refuses, naming the lines, when a broken block\'s stale body cannot be attributed', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo({ 'AGENTS.md': '# Ours\n' });
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const broken = readFileSync(join(repo, 'AGENTS.md'), 'utf8').replace('<!-- house-managed:end -->\n', '').replace('- Do the thing\n', '- Do the thing, edited\n');
  writeFileSync(join(repo, 'AGENTS.md'), broken);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply', '--force-managed', 'AGENTS.md']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.out, /AGENTS\.md:3-\d+/, 'names the unattributable lines');
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), broken, 'nothing written');
});

test('targets: an invalid `targets` value makes render refuse instead of falling back and removing the block', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo();
  writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const before = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  for (const bad of ['codex', ['codex'], ['claude-code', 'cursor'], ['claude-code', 'antigravity'], ['claude-code', 'codex', 'codex']]) {
    writeHouseJson(repo, targetsHouse(bad));
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 2, `${JSON.stringify(bad)} must refuse as unreadable input`);
    assert.match(r.err, /targets/);
    assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), before, 'the block is left alone');
  }
});

test('targets: removal strips nothing when the adopter already deleted the separator render added', () => {
  const { cliPath } = buildTargetsFixture();
  for (const mine of ['foo\n', 'foo\r\n']) {
    const repo = targetsRepo({ 'AGENTS.md': mine });
    writeHouseJson(repo, targetsHouse(['claude-code', 'codex']));
    assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
    const raw = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
    assert.ok(raw.startsWith(`${mine}\n<!-- house-managed:begin`), 'render added one separator newline');
    writeFileSync(join(repo, 'AGENTS.md'), `${mine}${raw.slice(mine.length + 1)}`);
    writeHouseJson(repo, targetsHouse(null));
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), mine, `${JSON.stringify(mine)} keeps its own bytes`);
  }
});

test('targets: the dry-run plan lists the GEMINI.md scaffold --apply would write', () => {
  const { cliPath } = buildTargetsFixture();
  const repo = targetsRepo();
  writeHouseJson(repo, targetsHouse(['claude-code', 'gemini']));
  const r = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^scaffold\s+GEMINI\.md/m);
  assert.ok(!existsSync(join(repo, 'GEMINI.md')), 'dry run writes nothing');
  const j = JSON.parse(runCli(cliPath, ['render', '--repo', repo, '--json']).out);
  assert.ok(j.scaffolds.includes('GEMINI.md'));
});

// ── #135: house enable, in an already-adopted repo ──────────────────────
//
// gamma and delta stand in for an opt-in module like security: default off,
// each with atAdoption steps. gamma's default roots list lib/** beside src/**,
// and the target repo has no lib/, so that path is dropped.

function buildEnableFixture() {
  const fx = buildFixturePlugin();
  writeTree(fx.dir, {
    'modules/gamma/module.json': `${JSON.stringify({
      name: 'gamma', default: 'off', rules: ['rules/gamma.md'], files: [],
      configSlots: [{ name: 'gammaRoots', default: ['src/**', 'lib/**'] }],
      defaultPaths: ['$gammaRoots'],
      atAdoption: [
        { id: 'scan-on', step: 'Turn on scanning.' },
        { id: 'owners', step: 'Add an owners entry.' },
      ],
    }, null, 2)}\n`,
    'modules/gamma/rules/gamma.md': ALPHA_BODY,
    'modules/delta/module.json': `${JSON.stringify({
      name: 'delta', default: 'off', rules: ['rules/delta.md'], files: [], configSlots: [],
      defaultPaths: ['scripts/**'],
      atAdoption: [{ id: 'deny-list', step: 'Add the deny list to user settings.' }],
    }, null, 2)}\n`,
    'modules/delta/rules/delta.md': BETA_BODY,
  });
  return fx;
}

// An adopted repo: house.json written, rendered once, everything committed.
function adoptedRepo(cliPath, modules = { alpha: { enabled: true, config: {} }, beta: { enabled: false, config: {} } }) {
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  commitAll(repo, 'adopt');
  return repo;
}

function gitStatusShort(repo) {
  return execFileSync('git', ['status', '--short'], { cwd: repo, encoding: 'utf8' });
}

test('#135 enable: refuses a repo with no house.json and points at bootstrap', () => {
  const { cliPath } = buildEnableFixture();
  const repo = buildTargetRepo();
  const r = runCli(cliPath, ['enable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /bootstrap/);
  assert.equal(gitStatusShort(repo), '', 'nothing written');
});

test('#135 enable: an unknown module is refused by name and nothing is written', () => {
  const { cliPath } = buildEnableFixture();
  const repo = adoptedRepo(cliPath);
  const r = runCli(cliPath, ['enable', 'gamma', 'nosuch', '--repo', repo, '--apply']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /`nosuch` is not a module/);
  assert.match(r.err, /gamma/, 'lists the modules that do exist');
  assert.equal(gitStatusShort(repo), '');
});

test('#135 enable: plan only prints the house.json diff, the files, the checklist, and the load cost, and writes nothing', () => {
  const { cliPath } = buildEnableFixture();
  const repo = adoptedRepo(cliPath);
  const r = runCli(cliPath, ['enable', 'gamma', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^\+ +"gamma": \{"enabled":true,"config":\{\}\}$/m, 'house.json diff');
  assert.match(r.out, /^create\s+\.claude\/rules\/house\/gamma\.md/m, 'the file render would write');
  assert.match(r.out, /\[ \] scan-on: Turn on scanning\./);
  assert.match(r.out, /\[ \] owners: Add an owners entry\./);
  assert.match(r.out, /Load cost/);
  assert.match(r.out, /gamma: \+\d+ lines on \d+ tracked path/);
  assert.match(r.out, /dropped.*lib\/\*\*/, 'a default path whose first segment does not resolve is dropped');
  assert.match(r.out, /--apply/);
  for (const re of FALSE_GUARD_CLAIMS) assert.doesNotMatch(r.out, re, 'the enable plan makes no claim about when the branch guard sees the change');
  assert.equal(gitStatusShort(repo), '', 'plan only leaves the tree untouched');
});

test('#135 enable --apply: two modules in one run, one render, then the vendored checker', () => {
  const { cliPath } = buildEnableFixture();
  const repo = adoptedRepo(cliPath);
  const r = runCli(cliPath, ['enable', 'gamma', 'delta', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  assert.equal(house.modules.gamma.enabled, true);
  assert.equal(house.modules.delta.enabled, true);
  assert.equal(house.modules.alpha.enabled, true, 'other modules untouched');
  const gamma = readFileSync(join(repo, '.claude', 'rules', 'house', 'gamma.md'), 'utf8');
  assert.match(gamma, /^ {2}- "src\/\*\*"$/m);
  assert.doesNotMatch(gamma, /lib\/\*\*/, 'unresolved path dropped in the rendered rule');
  assert.ok(existsSync(join(repo, '.claude', 'rules', 'house', 'delta.md')));
  assert.equal((r.out.match(/^Rendering /gm) || []).length, 1, `one render for both modules:\n${r.out}`);
  assert.match(r.out, /fake house check: ok/, 'the vendored checker ran and its output is printed');
});

test('#135 enable: a module already on is reported, not an error, and the rest still plan', () => {
  const { cliPath } = buildEnableFixture();
  const repo = adoptedRepo(cliPath);
  const solo = runCli(cliPath, ['enable', 'alpha', '--repo', repo, '--apply']);
  assert.equal(solo.code, 0, solo.out + solo.err);
  assert.match(solo.out, /`alpha` is already on/);
  assert.equal(gitStatusShort(repo), '', 'nothing to change, nothing written');
  const both = runCli(cliPath, ['enable', 'alpha', 'gamma', '--repo', repo]);
  assert.equal(both.code, 0, both.out + both.err);
  assert.match(both.out, /`alpha` is already on/);
  assert.match(both.out, /"gamma": \{"enabled":true/);
});

test('#135 enable: the load cost names a path the new modules push over the co-load ceiling', () => {
  const { cliPath } = buildEnableFixture();
  const roomy = adoptedRepo(cliPath);
  const under = runCli(cliPath, ['enable', 'gamma', 'delta', '--repo', roomy]);
  assert.equal(under.code, 0, under.out + under.err);
  assert.match(under.out, /no path exceeds the co-load ceiling of 400/, 'the default ceiling when docs sets none');
  // alpha already loads on src/a.js and scripts/b.mjs; a ceiling of 15 leaves
  // room for one fixture rule on a path and not for two.
  const tight = adoptedRepo(cliPath, {
    alpha: { enabled: true, config: {} },
    docs: { enabled: false, config: { maxCoLoadLines: 15 } },
  });
  const over = runCli(cliPath, ['enable', 'gamma', 'delta', '--repo', tight]);
  assert.equal(over.code, 0, over.out + over.err);
  assert.match(over.out, /2 path\(s\) would exceed the co-load ceiling of 15/);
  assert.match(over.out, /^ {2}src\/a\.js: \d+ -> \d+ lines \(gamma \+\d+\)$/m, 'lines the module adds on that path');
  assert.equal(gitStatusShort(tight), '', 'a plan over the ceiling still writes nothing');
});

test('#135 doctor: lists an enabled module\'s unconfirmed at-adoption steps, and stops once each is confirmed', () => {
  const { cliPath } = buildEnableFixture();
  const repo = adoptedRepo(cliPath, {
    alpha: { enabled: true, config: {} },
    gamma: { enabled: true, config: {} },
    delta: { enabled: false, config: {} },
  });
  const before = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.equal(before.code, 0);
  assert.match(before.out, /^at-adoption steps not confirmed for gamma: scan-on, owners\n  next: the owner does each step and records it with `house confirm gamma <step-id>`, /m);
  assert.doesNotMatch(before.out, /deny-list/, 'a disabled module is not listed');
  assert.doesNotMatch(before.out, /not confirmed for alpha/, 'a module with no steps is not listed');

  assert.equal(runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]).code, 0);
  assert.match(runCli(cliPath, ['doctor', '--repo', repo]).out, /^at-adoption steps not confirmed for gamma: owners$/m);

  assert.equal(runCli(cliPath, ['confirm', 'gamma', 'owners', '--repo', repo]).code, 0);
  const after = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.doesNotMatch(after.out, /at-adoption/);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.deepEqual(j.atAdoption, []);
});

function enabledGammaRepo(cliPath) {
  return adoptedRepo(cliPath, {
    alpha: { enabled: true, config: {} },
    gamma: { enabled: true, config: {} },
    delta: { enabled: false, config: {} },
  });
}

test('#135 confirm: writes the step id and today\'s date beside the module\'s entry, and says what it wrote', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const r = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  const date = house.modules.gamma.confirmed['scan-on'];
  assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  // Today in the local calendar, read independently of the CLI.
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  assert.equal(date, today);
  assert.match(r.out, new RegExp(`modules\\.gamma\\.confirmed\\["scan-on"\\] = "${today}"`));
  assert.equal(house.modules.gamma.enabled, true, 'the rest of the entry is untouched');
  assert.ok(readFileSync(join(repo, 'house.json'), 'utf8').endsWith('}\n'), 'written the way render writes it');
});

test('#135 confirm: a repeat keeps the first date and says so', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  house.modules.gamma.confirmed = { owners: '2026-01-02' };
  writeHouseJson(repo, house);
  const r = runCli(cliPath, ['confirm', 'gamma', 'owners', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /already confirmed on 2026-01-02/);
  assert.equal(JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).modules.gamma.confirmed.owners, '2026-01-02');
  assert.equal(gitStatusShort(repo), '', 'nothing rewritten');
});

test('#135 confirm: refuses an undeclared step id, a disabled module, an unknown module, and a repo with no house.json', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const undeclared = runCli(cliPath, ['confirm', 'gamma', 'nope', '--repo', repo]);
  assert.equal(undeclared.code, 2);
  assert.match(undeclared.err, /`nope` is not an at-adoption step of `gamma`.*scan-on, owners/);
  const disabled = runCli(cliPath, ['confirm', 'delta', 'deny-list', '--repo', repo]);
  assert.equal(disabled.code, 2);
  assert.match(disabled.err, /`delta` is not enabled/);
  const unknown = runCli(cliPath, ['confirm', 'nosuch', 'x', '--repo', repo]);
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /`nosuch` is not a module/);
  assert.equal(gitStatusShort(repo), '', 'no refusal writes');
  const bare = buildTargetRepo();
  const none = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', bare]);
  assert.equal(none.code, 2);
  assert.match(none.err, /bootstrap/);
});

test('#135 render tolerates a confirmed record: it renders and keeps the key', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  assert.equal(runCli(cliPath, ['confirm', 'gamma', 'owners', '--repo', repo]).code, 0);
  commitAll(repo, 'confirm');
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).modules.gamma.confirmed.owners, /^\d{4}-\d{2}-\d{2}$/);
});

// A vendored checker from before #135: its manifest family refuses any module
// key but enabled and config, as payload/check.mjs did at f5a9a9e. A stand-in
// rather than that file, since CI's shallow checkout has no history to show
// it from; what confirm must notice is that the vendored copy is not the
// plugin's payload.
const OLD_CHECK_MJS = `#!/usr/bin/env node
import { readFileSync } from 'node:fs';
const i = process.argv.indexOf('--repo');
const root = i === -1 ? process.cwd() : process.argv[i + 1];
const d = JSON.parse(readFileSync(root + '/house.json', 'utf8'));
for (const [n, e] of Object.entries(d.modules || {})) {
  for (const k of Object.keys(e)) if (k !== 'enabled' && k !== 'config') { console.log('module ' + n + ' has unknown key ' + k); process.exit(1); }
}
console.log('old house check: ok');
`;

function runVendoredCheck(repo) {
  return spawnSync(process.execPath, [join(repo, '.house', 'check.mjs'), '--repo', repo], { encoding: 'utf8' });
}

test('#135 confirm: refuses, writing nothing, while the vendored checker is not the plugin\'s; doctor says to sync first', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  // What an older render leaves: the old checker on disk, its hash in the lock.
  writeFileSync(join(repo, '.house', 'check.mjs'), OLD_CHECK_MJS);
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.files.find((f) => f.path === '.house/check.mjs').bodySha256 = sha256Hex(OLD_CHECK_MJS);
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  commitAll(repo, 'an adopter still on the old checker');

  const doc = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.match(doc.out, /^at-adoption steps not confirmed for gamma: scan-on, owners\n  next: sync first: /m);
  assert.doesNotMatch(doc.out, /next: the owner does each step/);

  const r = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /\/house-rules:sync/);
  assert.match(r.err, /house render --apply/);
  assert.equal(gitStatusShort(repo), '', 'house.json untouched');
  assert.equal(runVendoredCheck(repo).status, 0, 'the old checker still passes the untouched house.json');

  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const ok = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]);
  assert.equal(ok.code, 0, ok.out + ok.err);
  assert.equal(runVendoredCheck(repo).status, 0, 'the synced checker accepts the record');
});

// #403: a held sync leaves the adopter's checker older than the plugin's, yet
// still able to read what confirm and decline write. The test is whether the
// vendored copy knows the key, not whether it equals the payload.
function vendCheckerAs(repo, content) {
  writeFileSync(join(repo, '.house', 'check.mjs'), content);
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.files.find((f) => f.path === '.house/check.mjs').bodySha256 = sha256Hex(content);
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  commitAll(repo, 'an adopter on a different checker');
}
const CONFIRM_ONLY_CHECK_MJS = OLD_CHECK_MJS.replace("k !== 'config'", "k !== 'config' && k !== 'confirmed'");
const DECLINE_ONLY_CHECK_MJS = `${OLD_CHECK_MJS}const DEVIATION_KINDS = new Set(['other', 'declined-step']);\n`;

test('#403 confirm and decline: a vendored checker that differs from the plugin\'s payload but knows the key is not refused; the real payload carries both support markers', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  // The real checker with one more line stands in for a held adopter: not the
  // fixture payload's bytes, but it holds the real support code, so a refactor
  // of that code in check.mjs fails here instead of refusing every adopter.
  vendCheckerAs(repo, `${readFileSync(join(HERE, '..', 'plugins', 'house', 'payload', 'check.mjs'), 'utf8')}\n// a later plugin release changed something else\n`);
  const doc = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.match(doc.out, /records it with `house confirm gamma/);
  assert.doesNotMatch(doc.out, /sync first/);
  const c = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]);
  assert.equal(c.code, 0, c.out + c.err);
  const d = runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'x', '--repo', repo]);
  assert.equal(d.code, 0, d.out + d.err);
  const mf = spawnSync(process.execPath, [join(repo, '.house', 'check.mjs'), '--only=manifest', '--repo', repo], { encoding: 'utf8' });
  // The fixture's modules are not the real list, so only the findings these two records could raise are read.
  assert.doesNotMatch(mf.stdout, /unknown key|not a valid kind|declined-step/, mf.stdout);
});

test('#403 confirm and decline: each is refused only for the key its own command writes', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  vendCheckerAs(repo, CONFIRM_ONLY_CHECK_MJS);
  const noDecline = runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'x', '--repo', repo]);
  assert.equal(noDecline.code, 2, noDecline.out + noDecline.err);
  assert.match(noDecline.err, /\/house-rules:sync/);
  assert.equal(gitStatusShort(repo), '', 'a refused decline wrote nothing');
  assert.equal(runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]).code, 0);
  assert.equal(runVendoredCheck(repo).status, 0);

  const repo2 = enabledGammaRepo(cliPath);
  vendCheckerAs(repo2, DECLINE_ONLY_CHECK_MJS);
  assert.match(runCli(cliPath, ['doctor', '--repo', repo2]).out, /^at-adoption steps not confirmed for gamma: scan-on, owners\n  next: sync first: /m);
  const noConfirm = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo2]);
  assert.equal(noConfirm.code, 2, noConfirm.out + noConfirm.err);
  assert.equal(gitStatusShort(repo2), '', 'a refused confirm wrote nothing');
  assert.equal(runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'x', '--repo', repo2]).code, 0);
});

test('#403 confirm and decline: a missing vendored checker is refused, not read as supporting the key', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  rmSync(join(repo, '.house', 'check.mjs'));
  commitAll(repo, 'checker gone');
  assert.equal(runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]).code, 2);
  assert.equal(runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'x', '--repo', repo]).code, 2);
  assert.equal(gitStatusShort(repo), '');
});

test('#167 confirm: a hand-edited vendored checker is told render refuses it, and the way through is --force-managed', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  // A hand edit: the lock still records the plugin's body, the disk differs.
  writeFileSync(join(repo, '.house', 'check.mjs'), OLD_CHECK_MJS);
  commitAll(repo, 'a hand-edited checker');

  const r = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /edited by hand/);
  assert.match(r.err, /refuses it/);
  assert.match(r.err, /house render --apply --force-managed \.house\/check\.mjs/);
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 1, 'render does refuse it');

  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply', '--force-managed', '.house/check.mjs']).code, 0);
  assert.equal(runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]).code, 0);
});

test('#167 confirm: with no lock entry for the checker, a hand edit still gets the --force-managed advice', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.files = lock.files.filter((f) => f.path !== '.house/check.mjs');
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  const checkFile = join(repo, '.house', 'check.mjs');
  writeFileSync(checkFile, `${readFileSync(checkFile, 'utf8')}\n// hand edit\n`);
  commitAll(repo, 'checker edited, no lock entry');

  const r = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /house render --apply --force-managed \.house\/check\.mjs/);
  const plain = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.notEqual(plain.code, 0, 'plain render refuses it');
  assert.match(plain.out, /REFUSE/);
});

test('#167 render: --force-managed followed by a flag is refused, not read as the path', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  const r = runCli(cliPath, ['render', '--force-managed', '--repo', repo, '--apply']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /--force-managed needs a path, got --repo/);
  assert.equal(existsSync(join(repo, '.house', 'lock.json')), false, 'nothing was rendered');
});

test('#167 render: --force-managed may be given more than once, and a single use behaves as before', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  runCli(cliPath, ['render', '--repo', repo, '--apply']);
  const ruleFile = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  const checkFile = join(repo, '.house', 'check.mjs');
  const ruleOrig = readFileSync(ruleFile, 'utf8');
  const checkOrig = readFileSync(checkFile, 'utf8');
  writeFileSync(ruleFile, `${ruleOrig}\nedit one\n`);
  writeFileSync(checkFile, `${checkOrig}\n// edit two\n`);

  const one = runCli(cliPath, ['render', '--repo', repo, '--apply', '--force-managed', '.claude/rules/house/alpha.md']);
  assert.notEqual(one.code, 0, 'the other hand edit is still refused');
  assert.match(one.out, /\.house\/check\.mjs/);

  const both = runCli(cliPath, ['render', '--repo', repo, '--apply', '--force-managed', '.claude/rules/house/alpha.md', '--force-managed=.house/check.mjs']);
  assert.equal(both.code, 0, both.out + both.err);
  assert.equal(readFileSync(ruleFile, 'utf8'), ruleOrig);
  assert.equal(readFileSync(checkFile, 'utf8'), checkOrig);
});

test('#167 enable --apply on a protected branch writes the working tree only: no commit, no branch change', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
  assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD'), 'main', 'the fixture sits on a protected branch');
  const head = git('rev-parse', 'HEAD');
  const r = runCli(cliPath, ['enable', 'delta', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(git('rev-parse', 'HEAD'), head, 'enable never commits');
  assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.equal(JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).modules.delta.enabled, true);
  assert.match(gitStatusShort(repo), /house\.json/, 'the change is left uncommitted for a branch and PR');
});

test('#167 enable --apply on a dirty working tree keeps every uncommitted edit', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  writeFileSync(join(repo, 'src', 'a.js'), '//a, edited and uncommitted\n');
  writeFileSync(join(repo, 'notes.txt'), 'untracked\n');
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  house.protectedBranches = ['main', 'release'];
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(house, null, 2)}\n`);

  const r = runCli(cliPath, ['enable', 'delta', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(join(repo, 'src', 'a.js'), 'utf8'), '//a, edited and uncommitted\n');
  assert.equal(readFileSync(join(repo, 'notes.txt'), 'utf8'), 'untracked\n');
  const after = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  assert.deepEqual(after.protectedBranches, ['main', 'release'], 'an uncommitted house.json edit survives');
  assert.equal(after.modules.delta.enabled, true);
});

test('#135 confirm: refuses a confirmed value that is not an object, and never overwrites a malformed date', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const set = (confirmed) => {
    const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
    house.modules.gamma.confirmed = confirmed;
    writeHouseJson(repo, house);
  };
  for (const bad of [['scan-on'], 'scan-on', null]) {
    set(bad);
    const r = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]);
    assert.equal(r.code, 2, `${JSON.stringify(bad)}: ${r.out}${r.err}`);
    assert.match(r.err, /modules\.gamma\.confirmed is not an object/);
    assert.equal(gitStatusShort(repo), '');
  }
  set({ 'scan-on': 'soon' });
  const own = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]);
  assert.equal(own.code, 2, own.out + own.err);
  assert.match(own.err, /"soon", which is not a date/);
  assert.equal(gitStatusShort(repo), '');

  set({ owners: 'soon' });
  const other = runCli(cliPath, ['confirm', 'gamma', 'scan-on', '--repo', repo]);
  assert.equal(other.code, 0, other.out + other.err);
  assert.match(other.out, /left `owners` as it was \("soon"\)/);
  const c = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).modules.gamma.confirmed;
  assert.equal(c.owners, 'soon', 'the other entry is untouched');
  assert.match(c['scan-on'], /^\d{4}-\d{2}-\d{2}$/);
});

test('#135 enable: a module whose paths all drop out is named, with the checker finding it will meet and the slot to set', () => {
  const { dir, cliPath } = buildEnableFixture();
  writeTree(dir, {
    'modules/epsilon/module.json': `${JSON.stringify({
      name: 'epsilon', default: 'off', rules: ['rules/epsilon.md'], files: [],
      configSlots: [{ name: 'epsilonRoots', default: ['evals/**'] }], defaultPaths: ['$epsilonRoots'],
    }, null, 2)}\n`,
    'modules/epsilon/rules/epsilon.md': ALPHA_BODY,
  });
  const repo = adoptedRepo(cliPath);
  const r = runCli(cliPath, ['enable', 'epsilon', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /epsilon would vendor zero rules here/);
  assert.match(r.out, /enabled but vendored zero rules/);
  assert.match(r.out, /epsilonRoots/);
  const fine = runCli(cliPath, ['enable', 'gamma', '--repo', repo]);
  assert.doesNotMatch(fine.out, /vendor zero rules/, 'negative control: a module that lands says nothing');
});

test('#135 enable --apply: a render that would refuse leaves house.json unwritten', () => {
  const { cliPath } = buildEnableFixture();
  const repo = adoptedRepo(cliPath);
  const alpha = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  writeFileSync(alpha, `${readFileSync(alpha, 'utf8')}hand edit\n`);
  commitAll(repo, 'hand edit a managed rule');
  const before = readFileSync(join(repo, 'house.json'), 'utf8');
  const r = runCli(cliPath, ['enable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/alpha\.md/m);
  assert.equal(readFileSync(join(repo, 'house.json'), 'utf8'), before);
  assert.equal(gitStatusShort(repo), '');
});

test('#135 enable --apply: an off module keeps the config written for it by hand', () => {
  const { cliPath } = buildEnableFixture();
  const repo = adoptedRepo(cliPath, {
    alpha: { enabled: true, config: {} },
    gamma: { enabled: false, config: { gammaRoots: ['scripts/**'] } },
  });
  const r = runCli(cliPath, ['enable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).modules.gamma, { enabled: true, config: { gammaRoots: ['scripts/**'] } });
  const gamma = readFileSync(join(repo, '.claude', 'rules', 'house', 'gamma.md'), 'utf8');
  assert.match(gamma, /^ {2}- "scripts\/\*\*"$/m);
  assert.doesNotMatch(gamma, /src\/\*\*/);
});

// ── disable (#151) ───────────────────────────────────────────────────────
//
// The reverse of enable: one plan, nothing written without --apply, then one
// render, which already sweeps a disabled module's managed files, and the
// vendored checker. These reuse the enable fixture (gamma and delta).

function deltaOnRepo(cliPath) {
  return adoptedRepo(cliPath, {
    alpha: { enabled: true, config: {} },
    gamma: { enabled: true, config: {} },
    delta: { enabled: true, config: {} },
  });
}

function lockPaths(repo) {
  return JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8')).files.map((f) => f.path);
}

test('#151 disable: refuses a repo with no house.json, and an unknown module, writing nothing', () => {
  const { cliPath } = buildEnableFixture();
  const bare = buildTargetRepo();
  const none = runCli(cliPath, ['disable', 'gamma', '--repo', bare, '--apply']);
  assert.equal(none.code, 2, none.out + none.err);
  assert.match(none.err, /bootstrap/);
  assert.equal(gitStatusShort(bare), '');
  const repo = enabledGammaRepo(cliPath);
  const r = runCli(cliPath, ['disable', 'gamma', 'nosuch', '--repo', repo, '--apply']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /`nosuch` is not a module/);
  assert.match(r.err, /gamma/, 'lists the modules that do exist');
  assert.equal(gitStatusShort(repo), '');
});

test('#151 disable: plan only prints the house.json diff, the files it removes, and the load change, and writes nothing', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const houseBefore = readFileSync(join(repo, 'house.json'));
  const r = runCli(cliPath, ['disable', 'gamma', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^- +"gamma": \{"enabled":true,"config":\{\}\}$/m, 'house.json diff, before');
  assert.match(r.out, /^\+ +"gamma": \{"enabled":false,"config":\{\}\}$/m, 'house.json diff, after');
  assert.match(r.out, /^remove\s+\.claude\/rules\/house\/gamma\.md\s+\(module: gamma\)/m, 'the managed file render removes');
  assert.doesNotMatch(r.out, /^remove\s+\.claude\/rules\/house\/alpha\.md/m, 'a module staying on loses nothing');
  assert.match(r.out, /Load cost/);
  assert.match(r.out, /gamma: -\d+ lines on \d+ tracked path/);
  assert.match(r.out, /^ {2}src\/a\.js: \d+ -> \d+ lines \(gamma -\d+\)$/m, 'lines the module stops loading on that path');
  assert.match(r.out, /--apply/);
  assert.ok(readFileSync(join(repo, 'house.json')).equals(houseBefore), 'house.json bytes untouched');
  assert.equal(gitStatusShort(repo), '', 'plan only leaves the tree untouched');
});

test('#151 disable --apply: one module, one render, no orphan left in the tree, the lock, or the index', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const r = runCli(cliPath, ['disable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  assert.equal(house.modules.gamma.enabled, false);
  assert.equal(house.modules.alpha.enabled, true, 'other modules untouched');
  assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', 'gamma.md')), 'rule file removed');
  assert.ok(existsSync(join(repo, '.claude', 'rules', 'house', 'alpha.md')));
  assert.ok(!lockPaths(repo).includes('.claude/rules/house/gamma.md'), 'no orphaned lock entry');
  assert.doesNotMatch(readFileSync(join(repo, '.house', 'INDEX.md'), 'utf8'), /gamma\.md/, 'no orphaned index section');
  assert.equal((r.out.match(/^Rendering /gm) || []).length, 1, `one render:\n${r.out}`);
  assert.match(r.out, /fake house check: ok/, 'the vendored checker ran and its output is printed');
});

test('#151 disable --apply: two modules share one plan and one render', () => {
  const { cliPath } = buildEnableFixture();
  const repo = deltaOnRepo(cliPath);
  const r = runCli(cliPath, ['disable', 'gamma', 'delta', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal((r.out.match(/^house disable: plan for /gm) || []).length, 1, 'one plan');
  assert.equal((r.out.match(/^Rendering /gm) || []).length, 1, 'one render');
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  assert.equal(house.modules.gamma.enabled, false);
  assert.equal(house.modules.delta.enabled, false);
  for (const f of ['gamma.md', 'delta.md']) assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', f)), `${f} removed`);
  assert.deepEqual(lockPaths(repo).filter((p) => /gamma|delta/.test(p)), []);
});

test('#151 disable: a module already off is reported, not an error, and the rest still plan', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const solo = runCli(cliPath, ['disable', 'delta', '--repo', repo, '--apply']);
  assert.equal(solo.code, 0, solo.out + solo.err);
  assert.match(solo.out, /`delta` is already off/);
  assert.equal(gitStatusShort(repo), '', 'nothing to change, nothing written');
  const both = runCli(cliPath, ['disable', 'delta', 'gamma', '--repo', repo]);
  assert.equal(both.code, 0, both.out + both.err);
  assert.match(both.out, /`delta` is already off/);
  assert.match(both.out, /"gamma": \{"enabled":false/);
});

// #794: delta vendors scripts/house/tool.mjs; a tracked script outside house's
// management imports it, and the plan has to say so before --apply removes it.
function toolRepo(files) {
  const { dir, cliPath } = buildFixturePlugin();
  writeTree(dir, {
    'modules/delta/module.json': `${JSON.stringify({ name: 'delta', default: 'on', rules: [], files: [{ src: 'files/tool.mjs', dest: 'scripts/house/tool.mjs' }], configSlots: [], defaultPaths: [] }, null, 2)}\n`,
    'modules/delta/files/tool.mjs': 'export const t = 1;\n',
  });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', ...files });
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} }, delta: { enabled: true, config: {} } } });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(existsSync(join(repo, 'scripts/house/tool.mjs')), 'precondition: the vendored script is rendered');
  commitAll(repo, 'adopt');
  return { repo, cliPath };
}
const IMPORTERS = { 'scripts/use-tool.mjs': "import { t } from './house/tool.mjs';\n", 'ci/run.sh': 'node scripts/house/tool.mjs\n', 'notes/a\nWhat stops: forged.txt': 'see scripts/house/tool.mjs\n' };

test('#794 disable: the plan names the tracked files that reference a vendored script it removes, and a hostile path stays one line', () => {
  const { repo, cliPath } = toolRepo(IMPORTERS);
  const r = runCli(cliPath, ['disable', 'delta', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^ {2}scripts\/house\/tool\.mjs: 3 tracked file\(s\) that stay reference it; any that import or run it fail once it is gone: ci\/run\.sh, "notes\/a\\nWhat stops: forged\.txt", scripts\/use-tool\.mjs$/m);
  assert.doesNotMatch(r.out, /^What stops: forged/m, 'a newline in a tracked path cannot start a plan line');
  assert.ok(existsSync(join(repo, 'scripts/house/tool.mjs')), 'a dry run removes nothing');
});

test('#794 disable: a repo with no reference to the removed script gets no such line, and the vendored copy itself is not a reference', () => {
  const { repo, cliPath } = toolRepo({});
  const r = runCli(cliPath, ['disable', 'delta', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^remove\s+scripts\/house\/tool\.mjs/m, 'precondition: the plan removes the script');
  assert.doesNotMatch(r.out, /tracked file\(s\) that stay reference/);
  assert.doesNotMatch(r.out, /search for tracked files/);
});

test('#794 disable: a long list of references prints the count and the first few only', () => {
  const many = {};
  for (let i = 0; i < 6; i++) many[`scripts/u${i}.mjs`] = "import './house/tool.mjs';\n";
  const { repo, cliPath } = toolRepo(many);
  const r = runCli(cliPath, ['disable', 'delta', '--repo', repo]);
  assert.match(r.out, /^ {2}scripts\/house\/tool\.mjs: 6 tracked file\(s\) that stay reference it.*: scripts\/u0\.mjs, scripts\/u1\.mjs, scripts\/u2\.mjs, and 3 more$/m);
});

test('#794 uninstall: the plan carries the same warning, and none when nothing references the script', () => {
  const env = isolatedGitEnv();
  const hit = toolRepo(IMPORTERS);
  const r = runCli(hit.cliPath, ['uninstall', '--repo', hit.repo], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^ {2}scripts\/house\/tool\.mjs: 3 tracked file\(s\) that stay reference it; any that import or run it fail once it is gone: ci\/run\.sh, /m);
  const clean = toolRepo({});
  const c = runCli(clean.cliPath, ['uninstall', '--repo', clean.repo], env);
  assert.equal(c.code, 0, c.out + c.err);
  assert.doesNotMatch(c.out, /tracked file\(s\) that stay reference/);
});

test('#151 disable --apply: a hand-edited managed file of the module is refused by name and nothing is written', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const gamma = join(repo, '.claude', 'rules', 'house', 'gamma.md');
  writeFileSync(gamma, `${readFileSync(gamma, 'utf8')}hand edit\n`);
  commitAll(repo, 'hand edit a managed rule');
  const before = readFileSync(join(repo, 'house.json'), 'utf8');
  const r = runCli(cliPath, ['disable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/gamma\.md/m);
  assert.match(r.err, /nothing was written/);
  assert.equal(readFileSync(join(repo, 'house.json'), 'utf8'), before);
  assert.ok(existsSync(gamma), 'the edited file stays');
  assert.equal(gitStatusShort(repo), '');
});

test('#151 disable --apply: config and at-adoption confirmations survive; only enabled changes', () => {
  const { cliPath } = buildEnableFixture();
  const repo = adoptedRepo(cliPath, {
    alpha: { enabled: true, config: {} },
    gamma: { enabled: true, config: { gammaRoots: ['scripts/**'] }, confirmed: { owners: '2026-01-02' } },
  });
  const r = runCli(cliPath, ['disable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).modules.gamma,
    { enabled: false, config: { gammaRoots: ['scripts/**'] }, confirmed: { owners: '2026-01-02' } });
  assert.match(r.out, /confirm/i, 'the plan says the confirmations are kept');
});

test('#151 round trip: enable, disable, enable returns house.json and the rendered files to the same bytes', () => {
  const { cliPath } = buildEnableFixture();
  const repo = adoptedRepo(cliPath, {
    alpha: { enabled: true, config: {} },
    gamma: { enabled: false, config: { gammaRoots: ['scripts/**'] }, confirmed: { owners: '2026-01-02' } },
  });
  const tracked = ['house.json', '.house/lock.json', '.house/INDEX.md', '.claude/rules/house/alpha.md'];
  const snap = () => Object.fromEntries([...tracked, '.claude/rules/house/gamma.md'].map((p) => [p, existsSync(join(repo, p)) ? readFileSync(join(repo, p), 'utf8') : null]));
  const beforeEnable = snap();
  assert.equal(runCli(cliPath, ['enable', 'gamma', '--repo', repo, '--apply']).code, 0);
  const enabledOnce = snap();
  commitAll(repo, 'enable gamma');
  const off = runCli(cliPath, ['disable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(off.code, 0, off.out + off.err);
  assert.deepEqual(snap(), beforeEnable, 'disable after enable returns every file to its bytes before the enable');
  assert.equal(runCli(cliPath, ['enable', 'gamma', '--repo', repo, '--apply']).code, 0);
  assert.deepEqual(snap(), enabledOnce, 'enabling again lands on the same bytes as the first enable');
});

test('#151 disable github: the plan names the removed floor, the scaffold left in place, what stops enforcing, and core.hooksPath', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  const rendered = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(rendered.code, 0, rendered.out + rendered.err);
  commitAll(repo, 'adopt with the floor');
  assert.ok(existsSync(join(repo, '.githooks', 'pre-commit.d', '20-secrets')), 'precondition: the scaffold was written');

  const plan = runCli(cliPath, ['disable', 'github', '--repo', repo]);
  assert.equal(plan.code, 0, plan.out + plan.err);
  for (const rel of FLOOR_FILES) assert.match(plan.out, new RegExp(`^remove\\s+\\.githooks/${rel.replace(/\./g, '\\.')}\\s`, 'm'), `lists ${rel}`);
  assert.match(plan.out, /^left\s+\.githooks\/pre-commit\.d\/20-secrets\s/m, 'the scaffold is listed as left in place');
  assert.match(plan.out, /branch policy is no longer enforced by git hooks in this repo/);
  assert.match(plan.out, /core\.hooksPath/);
  assert.match(plan.out, /git config --unset core\.hooksPath/, 'says what the user does');
  assert.equal(gitStatusShort(repo), '', 'plan only');
  const hooksPathBefore = gitConfigGet(repo, 'core.hooksPath');

  const r = runCli(cliPath, ['disable', 'github', '--repo', repo, '--apply', '--why', 'fixture']);
  assert.equal(r.code, 0, r.out + r.err);
  for (const rel of FLOOR_FILES) assert.ok(!existsSync(join(repo, '.githooks', rel)), `${rel} removed`);
  assert.ok(existsSync(join(repo, '.githooks', 'pre-commit.d', '20-secrets')), 'the scaffold stays, and keeps its directory');
  assert.ok(!existsSync(join(repo, '.githooks', 'pre-push.d')), 'emptied by render, removed');
  assert.ok(!existsSync(join(repo, '.githooks', 'reference-transaction.d')), 'emptied by render, removed');
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), hooksPathBefore, 'disable writes no git config');
  assert.deepEqual(lockPaths(repo).filter((p) => p.startsWith('.githooks/')), []);

  const quiet = runCli(cliPath, ['disable', 'gamma', '--repo', enabledGammaRepo(buildEnableFixture().cliPath)]);
  assert.doesNotMatch(quiet.out, /git hooks|core\.hooksPath/, 'negative control: a module with no hook files says nothing about the floor');
});

test('#151 disable --apply: the real vendored checker exits 0 afterwards', () => {
  const { dir, cliPath } = buildEnableFixture();
  installRealChecker(dir);
  const repo = enabledGammaRepo(cliPath);
  assert.equal(runVendoredCheck(repo).status, 0, `precondition: the adopted repo passes\n${runVendoredCheck(repo).stdout}`);
  const r = runCli(cliPath, ['disable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^Checker \(/m, 'disable ran the checker');
  // Nothing staged: the removed rule file is still in the index, which the
  // checker must not read as an empty document.
  assert.match(gitStatusShort(repo), /^ D \.claude\/rules\/house\/gamma\.md$/m);
  const after = runVendoredCheck(repo);
  assert.equal(after.status, 0, after.stdout + after.stderr);
  // Where no house plugin is installed (a CI runner), the checker warns that it
  // could not verify the disabled modules against their defaults and names them.
  // That line is about the environment, not about anything disable left behind.
  const named = after.stdout.split('\n').filter((l) => !/disabled-module check could not resolve module defaults/.test(l)).join('\n');
  assert.doesNotMatch(named, /gamma/, 'no orphan, lock entry, or index section left for the checker to name');
});

// The checker's disabled-module check reads module defaults from an installed
// plugin; point it at the fixture plugin, so a default-on module turned off
// with no deviation is the finding it is in a real adopter.
function runCheckWithPlugin(repo, pluginDir) {
  const cfg = mkdtempSync(join(tmpdir(), 'house-config-'));
  CLEANUP_DIRS.push(cfg);
  mkdirSync(join(cfg, 'plugins'), { recursive: true });
  writeFileSync(join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({
    plugins: { 'house-rules@house-rules': [{ scope: 'user', installPath: pluginDir, version: '9.9.9' }] },
  }));
  return spawnSync(process.execPath, [join(repo, '.house', 'check.mjs'), '--repo', repo], { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: cfg } });
}

function todayLocal() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

// The real checker judges module defaults and paths from the MODULE_FACTS it
// carries (#258), which know only the shipped modules; a fixture plugin's
// modules (alpha, gamma, delta) get their facts regenerated from the fixture.
function installRealChecker(fixtureDir) {
  const real = readFileSync(join(HERE, '..', 'plugins', 'house', 'payload', 'check.mjs'), 'utf8');
  writeFileSync(join(fixtureDir, 'payload', 'check.mjs'), splice(real, renderBlock(buildFacts(join(fixtureDir, 'modules')))));
}

function realCheckerFixture() {
  const fx = buildEnableFixture();
  installRealChecker(fx.dir);
  return fx;
}

test('#151 disable: a default-on module needs --why; without it --apply refuses and writes nothing', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const plan = runCli(cliPath, ['disable', 'alpha', '--repo', repo]);
  assert.equal(plan.code, 0, plan.out + plan.err);
  assert.match(plan.out, /alpha.*on by default.*--why/);
  const r = runCli(cliPath, ['disable', 'alpha', '--repo', repo, '--apply']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /--why/);
  assert.equal(gitStatusShort(repo), '', 'nothing written');
  const empty = runCli(cliPath, ['disable', 'alpha', '--repo', repo, '--apply', '--why', '  ']);
  assert.equal(empty.code, 2, 'a blank reason is no reason');
  assert.equal(gitStatusShort(repo), '');
});

test('#151 disable --why: a default-on module gets a dated disabled-module deviation in the user\'s words, and the checker passes', () => {
  const { dir, cliPath } = realCheckerFixture();
  const repo = enabledGammaRepo(cliPath);
  const r = runCli(cliPath, ['disable', 'alpha', '--repo', repo, '--apply', '--why', 'no source tree here']);
  assert.equal(r.code, 0, r.out + r.err);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  assert.deepEqual(house.deviations, [{ kind: 'disabled-module', module: 'alpha', what: 'the alpha module is off in this repo', why: 'no source tree here', decided: todayLocal() }]);
  const ok = runCheckWithPlugin(repo, dir);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  delete house.deviations;
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(house, null, 2)}\n`);
  const control = runCheckWithPlugin(repo, dir);
  assert.equal(control.status, 1, 'positive control: the same repo without the deviation is a finding');
  assert.match(control.stdout, /module `alpha` is default-on but disabled with no deviations entry/);
});

test('#151 disable --why on a module off by default records nothing and says so', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const r = runCli(cliPath, ['disable', 'gamma', '--repo', repo, '--apply', '--why', 'not needed']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /gamma is off by default.*not recorded/);
  assert.equal(JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).deviations, undefined);
});

test('#151 round trip with a reason: enable drops the deviation it supersedes, and the checker stays at 0', () => {
  const { dir, cliPath } = realCheckerFixture();
  const repo = enabledGammaRepo(cliPath);
  const before = readFileSync(join(repo, 'house.json'), 'utf8');
  assert.equal(runCli(cliPath, ['disable', 'alpha', '--repo', repo, '--apply', '--why', 'trial']).code, 0);
  commitAll(repo, 'alpha off');
  const plan = runCli(cliPath, ['enable', 'alpha', '--repo', repo]);
  assert.match(plan.out, /deviations.*disabled-module.*alpha.*removed/);
  const on = runCli(cliPath, ['enable', 'alpha', '--repo', repo, '--apply']);
  assert.equal(on.code, 0, on.out + on.err);
  // No stale deviation. The array disable created stays, emptied: nothing
  // records who created it, and a repo's own `"deviations": []` must survive.
  // #664: enable's render re-records the co-load byte total alpha brings back.
  const after = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  const live = JSON.parse(spawnSync(process.execPath, [join(repo, '.house', 'check.mjs'), '--repo', repo, '--only=coload', '--json'], { encoding: 'utf8' }).stdout).coloadBytes;
  assert.equal(after.ratchet['coload:bytes'], live.bytes, 'enable leaves a record equal to the live total');
  const was = JSON.parse(before);
  assert.ok(Number.isInteger(was.ratchet['coload:bytes']) && was.ratchet['coload:bytes'] > 0, 'the adopting render recorded one too');
  delete after.ratchet['coload:bytes'];
  delete was.ratchet['coload:bytes'];
  assert.deepEqual(after, { ...was, deviations: [] });
  const check = runCheckWithPlugin(repo, dir);
  assert.equal(check.status, 0, check.stdout + check.stderr);
});

test('#664 render: a vendored checker with no readable coloadBytes leaves the record unwritten and says so', () => {
  const { cliPath } = buildEnableFixture(); // its payload is the fake checker, which prints no JSON
  const repo = adoptedRepo(cliPath);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.err, /co-load byte record .* was not written: the vendored checker gave no readable --json coloadBytes/);
  assert.equal(JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).ratchet?.['coload:bytes'], undefined);
  const { dir, cliPath: realCli } = realCheckerFixture();
  const control = adoptedRepo(realCli);
  const ok = runCli(realCli, ['render', '--repo', control, '--apply']);
  assert.doesNotMatch(ok.err, /was not written/, `control: the real checker records (${dir})`);
  assert.ok(Number.isInteger(JSON.parse(readFileSync(join(control, 'house.json'), 'utf8')).ratchet['coload:bytes']));
});

test('#151 render refuses to delete a hand-edited managed file whose module was turned off by hand', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const gamma = join(repo, '.claude', 'rules', 'house', 'gamma.md');
  writeFileSync(gamma, `${readFileSync(gamma, 'utf8')}hand edit\n`);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  house.modules.gamma.enabled = false;
  writeHouseJson(repo, house);
  const lockBefore = readFileSync(join(repo, '.house', 'lock.json'), 'utf8');
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/gamma\.md/m);
  assert.ok(existsSync(gamma), 'the edited file stays');
  assert.equal(readFileSync(join(repo, '.house', 'lock.json'), 'utf8'), lockBefore, 'nothing rewritten');
  const forced = runCli(cliPath, ['render', '--repo', repo, '--apply', '--force-managed', '.claude/rules/house/gamma.md']);
  assert.equal(forced.code, 0, forced.out + forced.err);
  assert.ok(!existsSync(gamma), '--force-managed names the file, and render removes it');
});

// ── #151 review notes ────────────────────────────────────────────────────

test('#151 disable: a file of the user\'s own in .claude/rules/house/ is not managed, so it is listed and left', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  writeFileSync(join(repo, '.claude', 'rules', 'house', 'mine.md'), '# mine\n');
  commitAll(repo, 'a rule of my own');
  const plan = runCli(cliPath, ['disable', 'gamma', '--repo', repo]);
  assert.equal(plan.code, 0, plan.out + plan.err);
  assert.match(plan.out, /^left\s+\.claude\/rules\/house\/mine\.md\s+\(not managed, left in place\)/m);
  assert.doesNotMatch(plan.out, /^remove\s+\.claude\/rules\/house\/mine\.md/m);
  const r = runCli(cliPath, ['disable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(existsSync(join(repo, '.claude', 'rules', 'house', 'mine.md')), 'the user\'s file stays');
  assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', 'gamma.md')), 'the managed one goes');
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.ok(existsSync(join(repo, '.claude', 'rules', 'house', 'mine.md')), 'a plain render leaves it too');
});

test('#151 disable: a module\'s rule file from before the lock recorded it is still removed', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.files = lock.files.filter((f) => f.path !== '.claude/rules/house/gamma.md');
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  commitAll(repo, 'a lock that predates gamma.md');
  const r = runCli(cliPath, ['disable', 'gamma', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', 'gamma.md')), 'a dest render produces for a module now off is still swept');
});

test('#151 a forged lock entry reaching outside the repo through a symlinked directory, or into .git, is refused and nothing is deleted', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const outside = mkdtempSync(join(tmpdir(), 'house-outside-'));
  CLEANUP_DIRS.push(outside);
  writeFileSync(join(outside, 'f.txt'), 'outside\n');
  symlinkSync(outside, join(repo, 'linkdir'));
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  const gitDesc = readFileSync(join(repo, '.git', 'description'), 'utf8');
  lock.files.push({ path: 'linkdir/f.txt', module: 'gamma', source: 'x', bodySha256: sha256Hex('outside\n') });
  lock.files.push({ path: '.git/description', module: 'gamma', source: 'x', bodySha256: sha256Hex(gitDesc) });
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  commitAll(repo, 'forged lock entries');
  for (const args of [['disable', 'gamma', '--repo', repo, '--apply'], ['render', '--repo', repo, '--apply']]) {
    const r = runCli(cliPath, args);
    assert.equal(r.code, 1, `${args[0]}: ${r.out}${r.err}`);
    assert.match(r.out, /^REFUSE\s+linkdir\/f\.txt\s+\(lock entry resolves outside this repo/m, args[0]);
    assert.match(r.out, /^REFUSE\s+\.git\/description\s+\(lock entry resolves inside \.git/m, args[0]);
    assert.ok(existsSync(join(outside, 'f.txt')), `${args[0]}: the file outside the repo is still on disk`);
    assert.ok(existsSync(join(repo, '.git', 'description')), `${args[0]}: .git is untouched`);
    assert.equal(gitStatusShort(repo), '', `${args[0]}: nothing written`);
  }
});

test('#151 disable: --why followed by another flag, or by nothing, is an error naming it', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  for (const args of [['--why', '--apply'], ['--apply', '--why']]) {
    const r = runCli(cliPath, ['disable', 'alpha', '--repo', repo, ...args]);
    assert.equal(r.code, 2, `${args.join(' ')}: ${r.out}${r.err}`);
    assert.match(r.err, /--why needs a reason/);
  }
  assert.equal(gitStatusShort(repo), '');
});

test('#151 with github off, doctor says the floor is off because the module is, and the arming script stays silent', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  commitAll(repo, 'adopt with the floor');
  const armedBefore = spawnSync('bash', [REAL_ARM_SCRIPT, '--repo', repo], { encoding: 'utf8' });
  assert.equal(armedBefore.stdout, '', 'precondition: an armed floor is silent');
  assert.equal(runCli(cliPath, ['disable', 'github', '--repo', repo, '--apply', '--why', 'fixture']).code, 0);
  commitAll(repo, 'github off');
  const doc = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.match(doc.out, /^git-hook floor: off \(the github module is off in house\.json/m);
  assert.doesNotMatch(doc.out, /git-hook floor: not rendered/);
  const arm = spawnSync('bash', [REAL_ARM_SCRIPT, '--repo', repo], { encoding: 'utf8' });
  assert.equal(arm.status, 0);
  assert.equal(arm.stdout, '', 'nothing at session start for a module that is off');
});

// #161: the github module off in the working tree only, while the policy the
// remote's default branch runs still has it on. Render, disable and uninstall
// read the working tree, so before #161 each removed the seven floor files, git
// then ran no hooks, and a push of an unmerged commit to the protected branch
// met nothing. The remote's policy is read from the remote-tracking default
// branch (origin/HEAD, else origin/main or origin/master), the trust the
// floor's pre-push puts in the remote's tip, with no network call.
//
// By hand: adopt with the github module on and commit; `git clone --bare` that
// repo as the remote and `git clone` the remote; in the clone set
// modules.github.enabled to false in house.json without committing, and run
// `house render --apply`: it exits 1, names origin/main, and every
// .githooks file is still there.
function adoptedFloorRemote(cliPath) {
  const repo = buildFloorRepo();
  const rendered = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(rendered.code, 0, rendered.out + rendered.err);
  commitAll(repo, 'adopt with the floor');
  const base = mkdtempSync(join(tmpdir(), 'house-remote-161-'));
  CLEANUP_DIRS.push(base);
  const remote = join(base, 'remote.git');
  const clone = join(base, 'clone');
  execFileSync('git', ['clone', '-q', '--bare', repo, remote]);
  execFileSync('git', ['clone', '-q', remote, clone]);
  return { remote, clone };
}

function githubOffInWorkingTree(repo) {
  const p = join(repo, 'house.json');
  const data = JSON.parse(readFileSync(p, 'utf8'));
  data.modules.github = { ...data.modules.github, enabled: false };
  writeFileSync(p, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

const floorPresent = (repo) => FLOOR_FILES.filter((rel) => existsSync(join(repo, '.githooks', rel)));

test('#161 render refuses to remove the floor while the remote default branch still has the github module on', () => {
  const { cliPath } = buildFloorFixture();
  const { clone } = adoptedFloorRemote(cliPath);
  githubOffInWorkingTree(clone);
  const before = gitStatusShort(clone);
  assert.match(before, /house\.json/, 'precondition: the change is in the working tree only');

  for (const args of [['render', '--repo', clone], ['render', '--repo', clone, '--apply']]) {
    const r = runCli(cliPath, args);
    assert.equal(r.code, 1, r.out + r.err);
    for (const rel of FLOOR_FILES) assert.match(r.out, new RegExp(`^REFUSE\\s+\\.githooks/${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s`, 'm'), `refuses ${rel}`);
    assert.match(r.err, /origin\/main:house\.json/, 'names the remote policy it read');
    assert.match(r.err, /pull request/, 'says to land the change through a merged PR first');
    assert.match(r.err, /Nothing was written/);
    assert.match(r.err, /git remote set-head origin -a/, 'names the way to refresh a stale origin/HEAD');
    assert.deepEqual(floorPresent(clone), FLOOR_FILES, 'all seven floor files stay');
    assert.equal(gitStatusShort(clone), before, 'nothing else written either');
  }

  // --json carries the held files too, in the shape of the other refusals.
  const j = runCli(cliPath, ['render', '--repo', clone, '--json']);
  assert.equal(j.code, 1, j.out + j.err);
  const held = JSON.parse(j.out).floorHeld;
  assert.deepEqual(held.map((h) => h.path).sort(), FLOOR_FILES.map((rel) => `.githooks/${rel}`).sort());
  for (const h of held) assert.match(h.reason, /origin\/main:house\.json/);
  assert.deepEqual(floorPresent(clone), FLOOR_FILES);
});

test('#161 enable --apply refuses before writing house.json while the remote holds the floor', () => {
  const { cliPath } = buildFloorFixture();
  const { clone } = adoptedFloorRemote(cliPath);
  githubOffInWorkingTree(clone);
  const houseBefore = readFileSync(join(clone, 'house.json'), 'utf8');
  const r = runCli(cliPath, ['enable', 'alpha', '--repo', clone, '--apply']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.githooks\/pre-push\s/m);
  assert.match(r.err, /origin\/main:house\.json/);
  assert.equal(readFileSync(join(clone, 'house.json'), 'utf8'), houseBefore, 'house.json is byte-unchanged');
  assert.deepEqual(floorPresent(clone), FLOOR_FILES);
});

test('#161 a remote house.json with no github entry still holds the floor: only a literal false releases it', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: {} });
  const base = mkdtempSync(join(tmpdir(), 'house-remote-161-'));
  CLEANUP_DIRS.push(base);
  execFileSync('git', ['clone', '-q', '--bare', repo, join(base, 'remote.git')]);
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', join(base, 'remote.git')]);
  execFileSync('git', ['-C', repo, 'fetch', '-q', 'origin']);
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { github: { enabled: true, config: {} } } });
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  commitAll(repo, 'adopt with the floor');
  githubOffInWorkingTree(repo);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.err, /origin\/main:house\.json/);
  assert.deepEqual(floorPresent(repo), FLOOR_FILES);
});

test('#161 disable github --apply refuses, writing neither house.json nor removing the floor, while the remote has the module on', () => {
  const { cliPath } = buildFloorFixture();
  const base = mkdtempSync(join(tmpdir(), 'house-remote-161-'));
  CLEANUP_DIRS.push(base);
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  commitAll(repo, 'adopt with the floor');
  // A remote added to an existing clone and fetched: origin/main, no origin/HEAD.
  const remote = join(base, 'remote.git');
  execFileSync('git', ['clone', '-q', '--bare', repo, remote]);
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', remote]);
  execFileSync('git', ['-C', repo, 'fetch', '-q', 'origin']);
  const houseBefore = readFileSync(join(repo, 'house.json'), 'utf8');

  const r = runCli(cliPath, ['disable', 'github', '--repo', repo, '--apply', '--why', 'fixture']);
  assert.notEqual(r.code, 0, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.githooks\/pre-push\s/m);
  assert.match(r.err, /origin\/main:house\.json/);
  assert.match(r.err, /pull request/);
  assert.equal(readFileSync(join(repo, 'house.json'), 'utf8'), houseBefore, 'house.json is not written');
  assert.deepEqual(floorPresent(repo), FLOOR_FILES, 'all seven floor files stay');
  assert.equal(gitStatusShort(repo), '', 'nothing written');
});

test('#161 once the remote default branch has the github module off, render removes the floor as before', () => {
  const { cliPath } = buildFloorFixture();
  const { remote, clone } = adoptedFloorRemote(cliPath);
  githubOffInWorkingTree(clone);
  commitAll(clone, 'github off, floor kept');
  // The pull request merging: the remote's main moves to that commit, and the
  // clone fetches it.
  execFileSync('git', ['-C', remote, 'fetch', '-q', '--update-head-ok', clone, 'HEAD:refs/heads/main']);
  execFileSync('git', ['-C', clone, 'fetch', '-q', 'origin']);
  const r = runCli(cliPath, ['render', '--repo', clone, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(floorPresent(clone), [], 'the floor goes once the remote has merged the module off');
});

test('#161 with no remote, or a remote default branch with no house.json, render removes the floor as before', () => {
  const { cliPath } = buildFloorFixture();
  const noRemote = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', noRemote, '--apply']).code, 0);
  commitAll(noRemote, 'adopt with the floor');
  githubOffInWorkingTree(noRemote);
  const a = runCli(cliPath, ['render', '--repo', noRemote, '--apply']);
  assert.equal(a.code, 0, a.out + a.err);
  assert.deepEqual(floorPresent(noRemote), [], 'no remote: no remote policy to protect');

  // The remote holds only the commit from before adoption.
  const repo = buildTargetRepo();
  const base = mkdtempSync(join(tmpdir(), 'house-remote-161-'));
  CLEANUP_DIRS.push(base);
  execFileSync('git', ['clone', '-q', '--bare', repo, join(base, 'remote.git')]);
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', join(base, 'remote.git')]);
  execFileSync('git', ['-C', repo, 'fetch', '-q', 'origin']);
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { github: { enabled: true, config: {} } } });
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  commitAll(repo, 'adopt with the floor');
  githubOffInWorkingTree(repo);
  const b = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(b.code, 0, b.out + b.err);
  assert.deepEqual(floorPresent(repo), [], 'origin/main has no house.json: nothing to protect');
});

test('#161 uninstall refuses to remove the floor while the remote default branch still has the github module on', () => {
  const { cliPath } = buildFloorFixture();
  const { clone } = adoptedFloorRemote(cliPath);
  const env = isolatedGitEnv();
  const r = runCli(cliPath, ['uninstall', '--repo', clone, '--apply'], env);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.githooks\/pre-push\s/m);
  assert.match(r.err, /origin\/main:house\.json/);
  assert.deepEqual(floorPresent(clone), FLOOR_FILES);
  assert.ok(existsSync(join(clone, 'house.json')));
  assert.equal(gitStatusShort(clone), '', 'nothing removed');
});

test('#161 doctor with github off reports a core.hooksPath naming a directory that does not exist', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  commitAll(repo, 'adopt with the floor');
  assert.equal(runCli(cliPath, ['disable', 'github', '--repo', repo, '--apply', '--why', 'fixture']).code, 0);
  commitAll(repo, 'github off');
  assert.ok(gitConfigGet(repo, 'core.hooksPath').endsWith('/.githooks'), 'precondition: still armed at .githooks');
  const kept = runCli(cliPath, ['doctor', '--repo', repo]).out;
  assert.match(kept, /^git-hook floor: off \(the github module is off/m);
  assert.doesNotMatch(kept, /does not exist/, 'the scaffold keeps .githooks a directory: nothing dangles');

  rmSync(join(repo, '.githooks'), { recursive: true, force: true });
  const doc = runCli(cliPath, ['doctor', '--repo', repo]).out;
  assert.match(doc, /^git-hook floor: off \(the github module is off/m);
  assert.match(doc, /^ {2}core\.hooksPath is \S+\/\.githooks \(.+\), a directory that does not exist, so git runs no hooks in this clone\n {2}next: unset it yourself: `git config --unset core\.hooksPath`/m);

  // git expands a leading ~/ to HOME, so a directory there exists to git too.
  const home = mkdtempSync(join(tmpdir(), 'house-home-161-'));
  CLEANUP_DIRS.push(home);
  mkdirSync(join(home, 'hooks-161'));
  const hooksKey = ['core', 'hooksPath'].join('.');
  execFileSync('git', ['-C', repo, 'config', hooksKey, '~/hooks-161']);
  const tilde = runCli(cliPath, ['doctor', '--repo', repo], { HOME: home }).out;
  assert.doesNotMatch(tilde, /does not exist/, '~/hooks-161 is a directory under HOME');
  execFileSync('git', ['-C', repo, 'config', hooksKey, '~/gone-161']);
  const gone = runCli(cliPath, ['doctor', '--repo', repo], { HOME: home }).out;
  assert.match(gone, /^ {2}core\.hooksPath is ~\/gone-161 \(.+\), a directory that does not exist/m);
});

// What the branch guard actually follows (plugins/house/hooks/no-direct-master.sh,
// ADR 0017): modules.github.enabled from HEAD:house.json, so with the module off
// it quiets its commit, push and history refusals and its arming advice, and
// keeps its disable list. tests/hooks/run.sh pins the guard side. All six are
// claims the plan printed before #159, true only then.
const FALSE_GUARD_CLAIMS = [/takes effect for the branch guard when/, /until then the guard/, /guard sees it once it is merged/,
  /does not read module state/, /keeps enforcing it by its text rules/, /floor advice/];

test('#151 disable github: the plan states what the guard follows and who unsets core.hooksPath; a commit still works', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  commitAll(repo, 'adopt with the floor');
  const plan = runCli(cliPath, ['disable', 'github', '--repo', repo, '--why', 'fixture']);
  assert.equal(plan.code, 0, plan.out + plan.err);
  for (const re of FALSE_GUARD_CLAIMS) assert.doesNotMatch(plan.out, re);
  assert.match(plan.out, /The PreToolUse branch guard reads the github module's switch from house\.json at HEAD, so the commit and push refusals on a protected branch stand down once this change is on HEAD, on whichever branch is checked out, as do its history refusals and its advice to arm the floor\./);
  assert.match(plan.out, /Its disable list \(a core\.hooksPath change, a write or removal under \.githooks\/, --no-verify\), the ref-writing plumbing scan, and the configured-alias checks stay\./);
  assert.match(plan.out, /the remote's branch protection is what still stops a push to a protected branch/);
  assert.doesNotMatch(plan.out, /will tell you to arm the floor/, 'the advice varies with core.hooksPath, so it is not quoted');
  assert.match(plan.out, new RegExp(`you run \`git config --unset core\\.hooksPath\` yourself, from ${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.match(plan.out, /an agent cannot: the branch guard refuses it/);
  assert.match(plan.out, /leaving it set is harmless/);
  const other = runCli(cliPath, ['disable', 'gamma', '--repo', enabledGammaRepo(buildEnableFixture().cliPath)]);
  for (const re of [...FALSE_GUARD_CLAIMS, /branch guard/]) assert.doesNotMatch(other.out, re, 'a module that ships no floor says nothing about the guard');
  assert.equal(runCli(cliPath, ['disable', 'github', '--repo', repo, '--why', 'fixture', '--apply']).code, 0);
  assert.notEqual(gitConfigGet(repo, 'core.hooksPath'), '', 'still set');
  commitAll(repo, 'a commit with core.hooksPath naming a floor that is gone');
  assert.match(execFileSync('git', ['log', '-1', '--format=%s'], { cwd: repo, encoding: 'utf8' }), /floor that is gone/);
});

// The reviewer's sequence: on a case-insensitive filesystem `.GIT/description`
// names .git/description, and a byte comparison against ".git" let it through.
test('#151 forged lock entries naming .git in another case, or a nested repo\'s .git, are refused and every file survives byte for byte', (t) => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  mkdirSync(join(repo, 'sub', '.git'), { recursive: true });
  writeFileSync(join(repo, 'sub', '.git', 'x'), 'nested\n');
  const caseInsensitive = existsSync(join(repo, '.GIT', 'config'));
  const forged = [['sub/.git/x', join(repo, 'sub', '.git', 'x')]];
  if (caseInsensitive) forged.push(['.GIT/description', join(repo, '.git', 'description')], ['.Git/config', join(repo, '.git', 'config')]);
  else t.diagnostic('case-sensitive filesystem here: `.GIT` is not `.git`, so the case variants have nothing to reach and are not planted');
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  const bytes = new Map();
  for (const [rel, abs] of forged) {
    bytes.set(abs, readFileSync(abs));
    lock.files.push({ path: rel, module: 'docs', source: 'x', bodySha256: sha256Hex(readFileSync(abs, 'utf8')) });
  }
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  for (const args of [['render', '--repo', repo, '--apply'], ['disable', 'gamma', '--repo', repo, '--apply']]) {
    const r = runCli(cliPath, args);
    assert.equal(r.code, 1, `${args[0]}: ${r.out}${r.err}`);
    for (const [rel] of forged) assert.match(r.out, new RegExp(`^REFUSE\\s+${rel.replace(/\./g, '\\.')}\\s+\\(lock entry resolves inside \\.git`, 'm'), `${args[0]} names ${rel}`);
    for (const [abs, b] of bytes) assert.ok(readFileSync(abs).equals(b), `${args[0]}: ${abs} unchanged`);
  }
});

// The outside-the-repo test is a pure function of two resolved paths, so it is
// lifted out of the real CLI source and run here, with no filesystem: a
// case-sensitive mount, where `Proj` and `proj` are different directories,
// cannot be made inside `npm test` on a case-insensitive machine.
function loadResolvedIsInside() {
  const src = readFileSync(REAL_CLI_SRC, 'utf8').match(/^function resolvedIsInside\([^)]*\) \{\n[^]*?\n\}$/m);
  assert.ok(src, 'resolvedIsInside is not a top-level function in the CLI any more');
  return new Function('path', `${src[0]}\nreturn resolvedIsInside;`)({ sep: '/' });
}

test('#151 resolvedIsInside: exact on resolved paths, so a sibling differing only by case is outside', () => {
  const inside = loadResolvedIsInside();
  assert.equal(inside('/m/Proj/repo', '/m/Proj/repo/a/b.md'), true, 'positive control');
  assert.equal(inside('/m/Proj/repo', '/m/proj/repo/victim.txt'), false, 'case-different sibling');
  assert.equal(inside('/m/Proj/repo', '/m/Proj/REPO/x'), false);
  assert.equal(inside('/m/Proj/repo', '/m/Proj/repo-x/x'), false, 'a prefix that is not a path segment');
  assert.equal(inside('/m/Proj/repo', '/m/Proj/repo'), false, 'the root itself is never a removal');
  assert.equal(inside('/', '/etc/x'), true, 'a root ending in the separator');
});

// The call site, not just the helper: unsafeRemovalReason must hand
// resolvedIsInside the resolved paths untouched. Its own source, with the two
// functions it calls, runs here against a fake resolver standing in for a
// case-sensitive filesystem where `out` is a symlink to a sibling `proj`.
test('#151 unsafeRemovalReason: a lock path resolving to a case-different sibling of the root is refused', () => {
  const cli = readFileSync(REAL_CLI_SRC, 'utf8');
  const fn = (name) => {
    const m = cli.match(new RegExp(`^function ${name}\\([^)]*\\) \\{\\n[^]*?\\n\\}$`, 'm'));
    assert.ok(m, `${name} is not a top-level function in the CLI any more`);
    return m[0];
  };
  const unsafeRemovalReason = new Function('path', 'realpathSync',
    `${fn('isInsideRoot')}\n${fn('resolvedIsInside')}\n${fn('unsafeRemovalReason')}\nreturn unsafeRemovalReason;`)(nodePath.posix, null);
  const disk = new Map([['/m/Proj/repo', '/m/Proj/repo'], ['/m/Proj/repo/out', '/m/proj/repo'], ['/m/Proj/repo/in', '/m/Proj/repo/in']]);
  const resolve = (p) => { if (disk.has(p)) return disk.get(p); throw new Error(`ENOENT ${p}`); };
  assert.match(unsafeRemovalReason('/m/Proj/repo', 'out/victim.txt', resolve), /^lock entry resolves outside this repo, to \/m\/proj\/repo\/victim\.txt$/);
  assert.equal(unsafeRemovalReason('/m/Proj/repo', 'in/kept.md', resolve), null, 'negative control: a path that stays inside is allowed');
});

test('#151 disable: a --repo spelled in another case still resolves to the same repo', (t) => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const other = repo.replace(/house-repo-/, 'HOUSE-REPO-');
  if (!existsSync(other)) { t.skip('case-sensitive filesystem: the other spelling is a different path'); return; }
  const r = runCli(cliPath, ['disable', 'gamma', '--repo', other, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.doesNotMatch(r.out, /REFUSE/);
  assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', 'gamma.md')));
});

test('#151 disable: the --why error names --why=<reason> for a reason that starts with dashes', () => {
  const { cliPath } = buildEnableFixture();
  const r = runCli(cliPath, ['disable', 'alpha', '--repo', enabledGammaRepo(cliPath), '--why', '--no-ci-here']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /--why=<reason>/);
});

// ── uninstall (#152) ─────────────────────────────────────────────────────
//
// Removes the adoption from one repo: one plan, nothing written without
// --apply, every managed file and the vendored floor removed through the same
// sweep and refusals render and disable use, the hooks path undone only where
// it names this repo's own floor, and everything left listed. Every run gets
// its own global git config file, so a hooks path on the machine running the
// suite cannot leak in, and a test can prove that file is never written.

const AGENTS_OWN = '# Agents\n\nOur own instructions, which uninstall leaves byte for byte.\n';
const PKG_WITH_CALLERS = '{\n  "name": "fixture",\n  "scripts": {\n    "check:house": "node .house/check.mjs",\n    "verify": "npm test && npm run check:house"\n  }\n}\n';
const CI_WITH_CALLER = 'name: ci\non: push\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node .house/check.mjs\n';

function isolatedGitEnv(globalBody = '') {
  const d = mkdtempSync(join(tmpdir(), 'house-uninstall-152-'));
  CLEANUP_DIRS.push(d);
  const file = join(d, 'global.gitconfig');
  writeFileSync(file, globalBody);
  return { GIT_CONFIG_GLOBAL: file, GIT_CONFIG_NOSYSTEM: '1' };
}

function gitIn(repo, args, env) {
  return spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
}
function localHooksPath(repo, env) { return (gitIn(repo, ['config', '--local', '--get', 'core.hooksPath'], env).stdout || '').trim(); }

// An adopted repo with every kind of thing uninstall meets: rule files, the
// checker, the floor and its scaffold, an AGENTS.md block inside the repo's
// own text, and the checker wired into package.json and a workflow by hand.
function uninstallRepo(cliPath, env, extra = {}) {
  const repo = buildTargetRepo({
    'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n',
    'AGENTS.md': AGENTS_OWN, 'package.json': PKG_WITH_CALLERS, '.github/workflows/ci.yml': CI_WITH_CALLER, ...extra,
  });
  writeHouseJson(repo, {
    ...BASE_HOUSE_JSON, targets: ['claude-code', 'codex'],
    modules: { alpha: { enabled: true, config: {} }, beta: { enabled: false, config: {} }, github: { enabled: true, config: {} } },
  });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  commitAll(repo, 'adopt');
  return repo;
}

const MANAGED = ['.claude/rules/house/alpha.md', '.claude/rules/house/all-rules.md', '.house/check.mjs', '.house/lock.json', '.house/INDEX.md', ...FLOOR_FILES.map((f) => `.githooks/${f}`)];
const SECRETS_SCAFFOLD = '.githooks/pre-commit.d/20-secrets';

test('#152 uninstall: refuses a repo with no house.json, naming it, and writes nothing', () => {
  const { cliPath } = buildFloorFixture();
  const repo = buildTargetRepo();
  const env = isolatedGitEnv();
  for (const args of [['uninstall', '--repo', repo], ['uninstall', '--repo', repo, '--apply']]) {
    const r = runCli(cliPath, args, env);
    assert.equal(r.code, 2, r.out + r.err);
    assert.match(r.err, /house\.json not found/);
    assert.match(r.err, /nothing to uninstall/);
  }
  assert.equal(gitStatusShort(repo), '');
});

test('#152 uninstall: the plan lists what goes, what stays, the hooks path, and what stops, and writes nothing', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  writeFileSync(join(repo, '.house', 'notes.txt'), 'mine\n');
  commitAll(repo, 'a file of my own in .house');
  assert.equal(localHooksPath(repo, env), floorDir(repo), 'precondition: render armed the floor');
  const snapshot = () => ({
    status: execFileSync('git', ['status', '--short', '--ignored'], { cwd: repo, encoding: 'utf8' }),
    config: gitIn(repo, ['config', '--local', '--list'], env).stdout,
    bytes: [...MANAGED, 'AGENTS.md', 'house.json'].map((p) => readFileSync(join(repo, p), 'utf8')),
    global: readFileSync(env.GIT_CONFIG_GLOBAL, 'utf8'),
  });
  const before = snapshot();
  const r = runCli(cliPath, ['uninstall', '--repo', repo], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(snapshot(), before, 'the plan writes nothing: bytes, status, local and global config');

  for (const rel of MANAGED) assert.match(r.out, new RegExp(`^remove\\s+${rel.replace(/\./g, '\\.')}\\s`, 'm'), `lists ${rel}`);
  assert.match(r.out, /^remove-block\s+AGENTS\.md\s+\(the house-managed block only; your text stays\)/m);
  assert.match(r.out, /^ {2}\.githooks\/pre-push\.d$/m, 'a directory that ends empty');
  assert.doesNotMatch(r.out, /^ {2}\.githooks\/pre-commit\.d$/m, 'the scaffold keeps its directory');
  assert.match(r.out, /core\.hooksPath, local scope .*: .*\.githooks, this repo's floor: will be unset/);
  assert.match(r.out, /no hooks path from before adoption to restore/i);
  assert.match(r.out, /^remove\s+house\.json\s+\(last, after everything else/m, 'house.json goes by default');
  assert.match(r.out, /0 deviation\(s\) in its ledger go with it/);
  assert.match(r.out, /git show [0-9a-f]{7,}:house\.json/, 'how to get it back, before anything is removed');
  assert.match(r.out, /\/house-rules:bootstrap/);
  assert.doesNotMatch(r.out, /^ {2}house\.json: left/m);
  const keep = runCli(cliPath, ['uninstall', '--repo', repo, '--keep-config'], env);
  assert.equal(keep.code, 0, keep.out + keep.err);
  assert.match(keep.out, /^ {2}house\.json: left \(--keep-config\)/m);
  assert.doesNotMatch(keep.out, /^remove\s+house\.json/m);
  assert.deepEqual(snapshot(), before, 'the --keep-config plan writes nothing either');
  assert.match(r.out, new RegExp(`^ {2}scaffold ${SECRETS_SCAFFOLD.replace(/\./g, '\\.')}`, 'm'));
  assert.match(r.out, /^ {2}not managed \.house\/notes\.txt/m);
  assert.match(r.out, /^ {2}package\.json:4 +"check:house": "node \.house\/check\.mjs",$/m, 'the script that runs the checker');
  assert.match(r.out, /^ {2}package\.json:5 +"verify": "npm test && npm run check:house"$/m, 'a script that calls it by name');
  assert.match(r.out, /^ {2}\.github\/workflows\/ci\.yml:7 +- run: node \.house\/check\.mjs$/m, 'the workflow step');
  assert.match(r.out, /git-hook floor/);
  assert.match(r.out, /1 rule file\(s\) stop loading/);
  assert.match(r.out, /tracked and unchanged in git/);
  assert.match(r.out, /house render --apply/, 're-adopting from the kept house.json');
  assert.match(r.out, /--apply/);
});

test('#152 uninstall --apply: every managed file, the floor, and house.json go; the scaffold and files not managed stay; a commit then succeeds', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  writeFileSync(join(repo, '.claude', 'rules', 'house', 'mine.md'), '# mine\n');
  commitAll(repo, 'a rule of my own');
  const globalBefore = readFileSync(env.GIT_CONFIG_GLOBAL, 'utf8');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  for (const rel of MANAGED) assert.ok(!existsSync(join(repo, rel)), `${rel} removed`);
  assert.ok(!existsSync(join(repo, '.githooks', 'pre-push.d')), 'an emptied directory goes');
  assert.ok(!existsSync(join(repo, '.house')), '.house goes once empty');
  assert.ok(!existsSync(join(repo, 'house.json')), 'house.json goes by default');
  const removedOrder = r.out.slice(r.out.indexOf('\nRemoved:')).split('\n').map((l) => l.trim()).filter((l) => /^(house\.json|\.house\/lock\.json)$/.test(l));
  assert.deepEqual(removedOrder, ['.house/lock.json', 'house.json'], 'house.json is removed last');
  assert.ok(existsSync(join(repo, SECRETS_SCAFFOLD)), 'the scaffold stays');
  assert.ok(existsSync(join(repo, '.claude', 'rules', 'house', 'mine.md')), 'a file not managed stays');
  assert.match(r.out, /^ {2}not managed \.claude\/rules\/house\/mine\.md/m);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), AGENTS_OWN, 'AGENTS.md is the repo\'s own text again, byte for byte');
  assert.equal(localHooksPath(repo, env), '', 'the local hooks path is unset');
  assert.match(r.out, /unset core\.hooksPath at local scope/);
  assert.equal(readFileSync(env.GIT_CONFIG_GLOBAL, 'utf8'), globalBefore, 'global config untouched');
  const status = gitStatusShort(repo).split('\n').filter(Boolean);
  const expected = [...MANAGED.map((p) => ` D ${p}`), ' D house.json', ' M AGENTS.md', ' M .claude/settings.json'].sort();
  assert.deepEqual(status.sort(), expected, 'only deletions of tracked managed files, the AGENTS.md edit and the settings file losing its ask rule; nothing untracked');
  assert.equal(readFileSync(join(repo, '.claude', 'settings.json'), 'utf8'), '{}\n', 'the ask rule went and the emptied permissions with it');
  commitAll(repo, 'uninstall house');
  assert.match(execFileSync('git', ['log', '-1', '--format=%s'], { cwd: repo, encoding: 'utf8' }), /uninstall house/);
  assert.equal(gitStatusShort(repo), '');
});

test('#152 uninstall --apply: a hand-edited managed file is refused by name and nothing is deleted or unset', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const alpha = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  writeFileSync(alpha, `${readFileSync(alpha, 'utf8')}hand edit\n`);
  commitAll(repo, 'hand edit a managed rule');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/alpha\.md/m);
  assert.match(r.err, /nothing was (deleted|written)/);
  for (const rel of MANAGED) assert.ok(existsSync(join(repo, rel)), `${rel} stays`);
  assert.equal(gitStatusShort(repo), '');
  assert.equal(localHooksPath(repo, env), floorDir(repo), 'the hooks path is not touched either');
  assert.ok(existsSync(join(repo, 'house.json')), 'house.json stays when anything is refused');
});

test('#152 uninstall --apply --keep-config: everything managed goes and house.json stays, with what that leaves on', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const houseBefore = readFileSync(join(repo, 'house.json'), 'utf8');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply', '--keep-config'], env);
  assert.equal(r.code, 0, r.out + r.err);
  for (const rel of MANAGED) assert.ok(!existsSync(join(repo, rel)), `${rel} removed`);
  assert.equal(readFileSync(join(repo, 'house.json'), 'utf8'), houseBefore, 'house.json is left as it was');
  assert.match(r.out, /^ {2}house\.json: left \(--keep-config\)/m);
  assert.match(r.out, /keeps treating this repo as adopted/);
  assert.match(r.out, /git-hook floor not rendered here/, 'what session start prints while it stays');
  assert.equal(localHooksPath(repo, env), '');
});

test('#152 uninstall: a house.json git cannot give back needs --keep-config or --discard-untracked-config', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  execFileSync('git', ['rm', '-q', '--cached', 'house.json'], { cwd: repo });
  execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'house.json untracked'], { cwd: repo });
  const plan = runCli(cliPath, ['uninstall', '--repo', repo], env);
  assert.match(plan.out, /house\.json is not in HEAD, so its contents are not recoverable from git/);
  const refused = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(refused.code, 1, refused.out + refused.err);
  assert.match(refused.err, /--keep-config.*--discard-untracked-config/);
  for (const rel of [...MANAGED, 'house.json']) assert.ok(existsSync(join(repo, rel)), `${rel} stays`);
  const discard = runCli(cliPath, ['uninstall', '--repo', repo, '--apply', '--discard-untracked-config'], env);
  assert.equal(discard.code, 0, discard.out + discard.err);
  assert.ok(!existsSync(join(repo, 'house.json')));
  for (const rel of MANAGED) assert.ok(!existsSync(join(repo, rel)), `${rel} removed`);
});

test('#152 uninstall --apply: with house.json already gone, the lock still says what is left, and a rerun completes', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  for (const rel of ['house.json', '.githooks/pre-push']) rmSync(join(repo, rel));
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  for (const rel of MANAGED) assert.ok(!existsSync(join(repo, rel)), `${rel} removed`);
  assert.equal(localHooksPath(repo, env), '');
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), AGENTS_OWN);
});

// The reviewer's sequence: adopt, break the lock, add an uncommitted line to a
// rule file, uninstall. The lock is the proof of ownership, so with it
// missing, unparseable, shapeless, or empty, nothing is deleted or unset,
// house.json included, and the edit survives.
const BROKEN_LOCKS = [
  ['deleted, house.json present', (repo) => rmSync(join(repo, '.house', 'lock.json'))],
  ['deleted, house.json gone too', (repo) => { rmSync(join(repo, '.house', 'lock.json')); rmSync(join(repo, 'house.json')); }],
  ['unparseable', (repo) => writeFileSync(join(repo, '.house', 'lock.json'), '{ not json\n')],
  ['with no files array', (repo) => writeFileSync(join(repo, '.house', 'lock.json'), '{"scaffolds": []}\n')],
  ['with an empty files array', (repo) => writeFileSync(join(repo, '.house', 'lock.json'), '{"files": []}\n')],
  ['whose only path is blank', (repo) => writeFileSync(join(repo, '.house', 'lock.json'), '{"files": [{"path": "   "}]}\n')],
];
for (const [name, breakLock] of BROKEN_LOCKS) {
  test(`#152 uninstall: a lock ${name} proves nothing, so nothing is deleted or unset and the edit survives`, () => {
    const { cliPath } = buildFloorFixture();
    const env = isolatedGitEnv();
    const repo = uninstallRepo(cliPath, env);
    breakLock(repo);
    const alpha = join(repo, '.claude', 'rules', 'house', 'alpha.md');
    writeFileSync(alpha, `${readFileSync(alpha, 'utf8')}an uncommitted line\n`);
    const lockBytes = existsSync(join(repo, '.house', 'lock.json')) ? readFileSync(join(repo, '.house', 'lock.json'), 'utf8') : null;
    const houseThere = existsSync(join(repo, 'house.json'));
    for (const args of [['uninstall', '--repo', repo], ['uninstall', '--repo', repo, '--apply']]) {
      const r = runCli(cliPath, args, env);
      assert.equal(r.code, 1, `${args.join(' ')}: ${r.out}${r.err}`);
      for (const rel of ['.githooks/pre-commit', '.claude/rules/house/alpha.md', '.house/check.mjs', '.house/INDEX.md']) {
        assert.match(r.out, new RegExp(`^ {2}${rel.replace(/\./g, '\\.')}$`, 'm'), `lists ${rel}`);
      }
      assert.match(r.out, /^ {2}AGENTS\.md \(the house-managed block\)$/m);
      assert.doesNotMatch(r.out, /not managed/, 'ownership is unknown, never "yours"');
      assert.match(r.err, /lock\.json is (missing|unreadable|empty)/);
      assert.match(r.err, /house render --apply/, 'names the way forward');
      // #910: render refuses a lock that is not JSON, so it has to go first.
      if (name === 'unparseable') assert.match(r.err, /Restore the lock from a commit that has it, or delete it\./);
    }
    assert.match(readFileSync(alpha, 'utf8'), /an uncommitted line/, 'the edit is still on disk');
    for (const rel of MANAGED.filter((p) => p !== '.house/lock.json')) assert.ok(existsSync(join(repo, rel)), `${rel} stays`);
    assert.equal(existsSync(join(repo, 'house.json')), houseThere, 'house.json is not touched');
    assert.equal(existsSync(join(repo, '.house', 'lock.json')) ? readFileSync(join(repo, '.house', 'lock.json'), 'utf8') : null, lockBytes, 'the lock, broken or not, is not touched');
    assert.match(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), /house-managed:begin/, 'the block stays');
    assert.equal(localHooksPath(repo, env), floorDir(repo), 'the hooks path is not touched either');
  });
}

test('#152 uninstall: after render rebuilds a deleted lock from house.json, uninstall completes', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  rmSync(join(repo, '.house', 'lock.json'));
  assert.equal(runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env).code, 1);
  const rebuilt = runCli(cliPath, ['render', '--repo', repo, '--apply'], env);
  assert.equal(rebuilt.code, 0, rebuilt.out + rebuilt.err);
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  for (const rel of [...MANAGED, 'house.json']) assert.ok(!existsSync(join(repo, rel)), `${rel} removed`);
  assert.equal(localHooksPath(repo, env), '');
});

test('#152 uninstall: the Recovery line names a managed file git cannot give back', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  execFileSync('git', ['rm', '-q', '--cached', '.house/INDEX.md'], { cwd: repo });
  execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'index untracked'], { cwd: repo });
  const r = runCli(cliPath, ['uninstall', '--repo', repo], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^Recovery: \d+ of \d+ file\(s\) to remove are tracked and unchanged in git/m);
  assert.match(r.out, /Not recoverable from git \(untracked, or changed since the last commit\): \.house\/INDEX\.md\./);
});

test('#152 uninstall: of two local core.hooksPath values, only the one naming this repo\'s floor is removed', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  assert.equal(gitIn(repo, ['config', '--local', '--add', 'core.hooksPath', '/opt/other-hooks'], env).status, 0);
  const plan = runCli(cliPath, ['uninstall', '--repo', repo], env);
  assert.equal(plan.code, 0, plan.out + plan.err);
  assert.match(plan.out, /this repo's floor: will be unset; \/opt\/other-hooks, not this repo's floor: left/);
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(gitIn(repo, ['config', '--local', '--get-all', 'core.hooksPath'], env).stdout, '/opt/other-hooks\n', 'the other value is kept');
  const again = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(again.code, 0, again.out + again.err);
});

// #152 review note a: a file in a managed directory that the lock does not
// record is removed only when its bytes are what render would write for it
// now; otherwise it is the repo's, left and listed. Render, disable, and
// uninstall all read the one sweep.
function unrecordedEditedGamma(cliPath) {
  const repo = enabledGammaRepo(cliPath);
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.files = lock.files.filter((f) => f.path !== '.claude/rules/house/gamma.md');
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  const gamma = join(repo, '.claude', 'rules', 'house', 'gamma.md');
  writeFileSync(gamma, `${readFileSync(gamma, 'utf8')}a line of the repo's own\n`);
  commitAll(repo, 'gamma.md unrecorded and edited');
  return { repo, gamma };
}
const UNRECORDED_LEFT = /^left\s+\.claude\/rules\/house\/gamma\.md\s+\(not recorded in the lock and differs from the rendered file, left in place\)/m;
const FORGED_NOTE = /the repo's checker reports it as a forged managed header: delete it, or `house render --force-managed \.claude\/rules\/house\/(gamma|alpha)\.md` if its module is on/;

test('#152 an unrecorded rule file that differs from the render is left by disable and by render', () => {
  const { cliPath } = buildEnableFixture();
  const viaDisable = unrecordedEditedGamma(cliPath);
  const d = runCli(cliPath, ['disable', 'gamma', '--repo', viaDisable.repo, '--apply']);
  assert.equal(d.code, 0, d.out + d.err);
  assert.match(d.out, UNRECORDED_LEFT);
  assert.match(d.out, FORGED_NOTE);
  assert.match(readFileSync(viaDisable.gamma, 'utf8'), /a line of the repo's own/);
  const viaRender = unrecordedEditedGamma(cliPath);
  const house = JSON.parse(readFileSync(join(viaRender.repo, 'house.json'), 'utf8'));
  house.modules.gamma.enabled = false;
  writeHouseJson(viaRender.repo, house);
  const r = runCli(cliPath, ['render', '--repo', viaRender.repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, UNRECORDED_LEFT);
  assert.match(r.out, FORGED_NOTE);
  assert.match(readFileSync(viaRender.gamma, 'utf8'), /a line of the repo's own/);
});

// Drops lock entries matching `drop`, optionally edits one file, commits.
function unrecordInLock(repo, drop, edit = null) {
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.files = lock.files.filter((f) => !drop(f.path));
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  if (edit) writeFileSync(join(repo, edit.path), edit.to(readFileSync(join(repo, edit.path), 'utf8')));
  commitAll(repo, 'entries dropped from the lock');
}

// An adoption the lock records only in part is judged against what render
// would write: an unrecorded file whose body matches goes; one that differs
// cannot be proved render's, so uninstall refuses up front and changes nothing.
test('#152 uninstall: an unrecorded rule file is removed when its body matches the render, whatever version its header names', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  for (const older of [false, true]) {
    const repo = uninstallRepo(cliPath, env);
    unrecordInLock(repo, (p) => p === '.claude/rules/house/alpha.md', older ? { path: '.claude/rules/house/alpha.md', to: (s) => s.replace('house-managed v9.9.9', 'house-managed v9.8.0') } : null);
    const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
    assert.equal(r.code, 0, r.out + r.err);
    assert.ok(!existsSync(join(repo, '.claude', 'rules', 'house', 'alpha.md')), older ? 'an older header over the current body goes' : 'a byte-identical one goes');
  }
});

test('#152 uninstall: an unrecorded rule file whose body differs is refused up front, with the checker note, and nothing changes', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  unrecordInLock(repo, (p) => p === '.claude/rules/house/alpha.md', { path: '.claude/rules/house/alpha.md', to: (s) => s.replace('house-managed v9.9.9', 'house-managed v9.8.0').replace('Body text for alpha.', 'An older body.') });
  for (const args of [['uninstall', '--repo', repo], ['uninstall', '--repo', repo, '--apply']]) {
    const r = runCli(cliPath, args, env);
    assert.equal(r.code, 1, `${args.join(' ')}: ${r.out}${r.err}`);
    assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/alpha\.md\s+\(not recorded in the lock and differs from the rendered file/m);
    assert.match(r.out, FORGED_NOTE);
    assert.doesNotMatch(r.out, /alpha\.md\s+\(yours|not managed \.claude\/rules\/house\/alpha\.md/);
  }
  for (const rel of [...MANAGED, 'house.json']) assert.ok(existsSync(join(repo, rel)), `${rel} stays`);
  assert.equal(localHooksPath(repo, env), floorDir(repo));
});

test('#152 uninstall: a lock without the .githooks entries still accounts for the floor', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const clean = uninstallRepo(cliPath, env);
  unrecordInLock(clean, (p) => p.startsWith('.githooks/'));
  const r = runCli(cliPath, ['uninstall', '--repo', clean, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  for (const rel of [...MANAGED, 'house.json']) assert.ok(!existsSync(join(clean, rel)), `${rel} removed: byte-identical to the render`);
  const edited = uninstallRepo(cliPath, env);
  unrecordInLock(edited, (p) => p.startsWith('.githooks/'), { path: '.githooks/pre-push', to: (s) => `${s}# mine\n` });
  const e = runCli(cliPath, ['uninstall', '--repo', edited, '--apply'], env);
  assert.equal(e.code, 1, e.out + e.err);
  assert.match(e.out, /^REFUSE\s+\.githooks\/pre-push\s+\(not recorded in the lock and differs from the rendered file/m);
  assert.doesNotMatch(e.out, /not managed \.githooks/);
  for (const rel of [...MANAGED, 'house.json']) assert.ok(existsSync(join(edited, rel)), `${rel} stays`);
  assert.equal(localHooksPath(edited, env), floorDir(edited));
});

test('#152 uninstall: a lock that records only a path that is not there still removes what render wrote, block included', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  writeFileSync(join(repo, '.house', 'lock.json'), '{"files": [{"path": "x"}]}\n');
  commitAll(repo, 'a lock that lost its entries');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  for (const rel of [...MANAGED, 'house.json']) assert.ok(!existsSync(join(repo, rel)), `${rel} removed`);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), AGENTS_OWN, 'the unrecorded block matched the render and went');
  assert.equal(localHooksPath(repo, env), '');
});

// Preflight: everything that could stop a removal is checked before the first
// write, so a refusal leaves the hooks path set and every file in place.
test('#152 uninstall: a read-only managed directory is refused before anything is written', (t) => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const dir = join(repo, '.claude', 'rules', 'house');
  chmodSync(dir, 0o555);
  t.after(() => chmodSync(dir, 0o755));
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/alpha\.md\s+\(its directory cannot be written/m);
  assert.match(r.err, /nothing was deleted or unset/);
  assert.equal(localHooksPath(repo, env), floorDir(repo), 'the hooks path is still set');
  for (const rel of [...MANAGED, 'house.json']) assert.ok(existsSync(join(repo, rel)), `${rel} stays`);
});

test('#152 uninstall: a lock entry naming a directory is refused before anything is written', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.files.push({ path: 'src', module: 'alpha', source: 'x', bodySha256: 'x' });
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  commitAll(repo, 'a lock entry naming a directory');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+src\s+\(a directory, not a file\)/m);
  assert.equal(localHooksPath(repo, env), floorDir(repo), 'the hooks path is still set');
  for (const rel of [...MANAGED, 'house.json', 'src/a.js']) assert.ok(existsSync(join(repo, rel)), `${rel} stays`);
});

// A failure after the config phase has to say the config changed. The message
// is a pure function of what was done, lifted out of the CLI and run here.
test('#152 uninstall: a run that stops part way names the config it already changed', () => {
  const src = readFileSync(REAL_CLI_SRC, 'utf8').match(/^function partialRunMessage\([^)]*\) \{\n[^]*?\n\}$/m);
  assert.ok(src, 'partialRunMessage is not a top-level function in the CLI any more');
  const partialRunMessage = new Function(`${src[0]}\nreturn partialRunMessage;`)();
  const msg = partialRunMessage('remove .githooks/pre-push', new Error('EACCES'), ['unset core.hooksPath /r/.githooks at local scope'], [], ['.githooks/pre-push', 'house.json'], true);
  assert.match(msg, /Already changed: unset core\.hooksPath \/r\/\.githooks at local scope\./);
  assert.match(msg, /Not done: \.githooks\/pre-push, house\.json\./);
  assert.doesNotMatch(msg, /nothing/);
  assert.match(msg, /re-run `house uninstall --apply`/);
});

test('#152 uninstall: in a repo path full of pattern characters, only the floor value is unset', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n' }, 'house-repo-a.b (c)+[d] e-');
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} }, github: { enabled: true, config: {} } } });
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply'], env).code, 0);
  commitAll(repo, 'adopt');
  const floor = floorDir(repo);
  assert.equal(localHooksPath(repo, env), floor, 'precondition: armed');
  const lookalike = floor.replace('a.b (c)+[d] e', 'aXb cd e').replace(/\/\.githooks$/, '/Xgithooks');
  assert.ok(new RegExp(`^${floor}$`).test(lookalike), 'precondition: an unescaped pattern would match the second value');
  assert.equal(gitIn(repo, ['config', '--local', '--add', 'core.hooksPath', lookalike], env).status, 0);
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(gitIn(repo, ['config', '--local', '--get-all', 'core.hooksPath'], env).stdout, `${lookalike}\n`);
});

test('#152 uninstall: forged lock entries outside the repo or in .git are refused through the shared deletion check, and nothing is deleted', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const outside = mkdtempSync(join(tmpdir(), 'house-outside-'));
  CLEANUP_DIRS.push(outside);
  writeFileSync(join(outside, 'f.txt'), 'outside\n');
  symlinkSync(outside, join(repo, 'linkdir'));
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  const gitDesc = readFileSync(join(repo, '.git', 'description'), 'utf8');
  lock.files.push({ path: 'linkdir/f.txt', module: 'alpha', source: 'x', bodySha256: sha256Hex('outside\n') });
  lock.files.push({ path: '.git/description', module: 'alpha', source: 'x', bodySha256: sha256Hex(gitDesc) });
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  commitAll(repo, 'forged lock entries');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+linkdir\/f\.txt\s+\(lock entry resolves outside this repo/m);
  assert.match(r.out, /^REFUSE\s+\.git\/description\s+\(lock entry resolves inside \.git/m);
  assert.ok(existsSync(join(outside, 'f.txt')));
  assert.equal(readFileSync(join(repo, '.git', 'description'), 'utf8'), gitDesc);
  for (const rel of MANAGED) assert.ok(existsSync(join(repo, rel)), `${rel} stays`);
  assert.equal(gitStatusShort(repo), '');
});

test('#152 uninstall: a hooks path pointing elsewhere is left and reported, and a global one is never written', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv('[core]\n\thooksPath = /opt/global-hooks\n');
  const repo = uninstallRepo(cliPath, env);
  assert.equal(localHooksPath(repo, env), '', 'precondition: arming refused, since a global value governs this repo');
  assert.equal(gitIn(repo, ['config', '--local', 'core.hooksPath', '/opt/own-hooks'], env).status, 0);
  const globalBefore = readFileSync(env.GIT_CONFIG_GLOBAL, 'utf8');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(localHooksPath(repo, env), '/opt/own-hooks', 'a local value that is not this repo\'s floor stays');
  assert.equal(readFileSync(env.GIT_CONFIG_GLOBAL, 'utf8'), globalBefore, 'global config byte-identical');
  assert.match(r.out, /local scope .*: \/opt\/own-hooks, not this repo's floor: left/);
  assert.match(r.out, /global scope .*: \/opt\/global-hooks, not this repo's floor: left/);
});

test('#152 uninstall --apply: a rerun after a completed run finds it done and exits 0', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  assert.equal(runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env).code, 0);
  const statusAfter = gitStatusShort(repo);
  const again = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(again.code, 0, again.out + again.err);
  assert.match(again.out, /already/i);
  assert.match(again.out, /core\.hooksPath, local scope: unset/);
  assert.equal(gitStatusShort(repo), statusAfter, 'a rerun changes nothing');
});

test('#152 uninstall --apply: a rerun after an interrupted run completes it', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  // Interrupted part way: some managed files already gone, the lock still there.
  for (const rel of ['.githooks/pre-push', '.claude/rules/house/alpha.md']) rmSync(join(repo, rel));
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^already gone\s+\.githooks\/pre-push/m);
  for (const rel of MANAGED) assert.ok(!existsSync(join(repo, rel)), `${rel} removed`);
  assert.equal(localHooksPath(repo, env), '');
  // The hooks path goes first, so no interruption leaves it behind a removed
  // lock. A value set after house.json and the lock are both gone is not
  // house's to undo: nothing records the floor as house's any more.
  assert.equal(gitIn(repo, ['config', '--local', 'core.hooksPath', floorDir(repo)], env).status, 0);
  const rest = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(rest.code, 0, rest.out + rest.err);
  assert.equal(localHooksPath(repo, env), floorDir(repo), 'left: the floor is not house\'s here');
  assert.match(rest.out, /the floor is not house's here/);
});

test('#152 uninstall in a linked worktree: the shared hooks path is not written from there, and the main-checkout command is named', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const main = uninstallRepo(cliPath, env);
  const wt = `${main}-wt`;
  CLEANUP_DIRS.push(wt);
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'feat/out', wt], { cwd: main });
  assert.equal(localHooksPath(main, env), floorDir(main));
  const r = runCli(cliPath, ['uninstall', '--repo', wt, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(localHooksPath(main, env), floorDir(main), 'the shared config is not written from a worktree');
  assert.match(r.out, /shared with the main checkout/);
  assert.match(r.out, new RegExp(`run \`git config --unset core\\.hooksPath\` yourself in the main checkout \\(${realpathSync(main).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`));
  assert.doesNotMatch(r.out, /node \S+\/scripts\/house uninstall/, 'no plugin path that goes stale after an update');
  for (const rel of MANAGED) assert.ok(!existsSync(join(wt, rel)), `${rel} removed in the worktree`);
});

// #152 round 3: only what THIS repo's adoption would have written is house's.
// A destination that belongs only to a module that is off here is the repo's
// own file: never removed, never a reason to refuse, never mentioned.
const OWN_LIB = '#!/usr/bin/env bash\n# fixture floor file: house-lib.sh\nexit 0\n';
const OWN_HOOK = '#!/usr/bin/env bash\n# this repo\'s own pre-commit hook\nexit 0\n';

function githubOffRepo(cliPath, env) {
  const repo = buildTargetRepo({
    'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n',
    '.githooks/house-lib.sh': OWN_LIB, '.githooks/pre-commit': OWN_HOOK,
  });
  writeHouseJson(repo, {
    ...BASE_HOUSE_JSON,
    modules: { alpha: { enabled: true, config: {} }, beta: { enabled: true, config: { slot: ['src/**'] } }, github: { enabled: false, config: {} } },
  });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  commitAll(repo, 'adopt with github off');
  return repo;
}
function ownFilesUntouched(repo, out, label) {
  assert.equal(readFileSync(join(repo, '.githooks', 'house-lib.sh'), 'utf8'), OWN_LIB, `${label}: house-lib.sh byte for byte`);
  assert.equal(readFileSync(join(repo, '.githooks', 'pre-commit'), 'utf8'), OWN_HOOK, `${label}: pre-commit byte for byte`);
  // The one mention allowed: uninstall's short group naming files at house
  // floor paths that it left because their module is off (round 4, note a).
  const rest = out.replace(/^ {2}at house floor paths[^\n]*\n(?: {4}\S+\n)*/gm, '');
  assert.doesNotMatch(rest, /\.githooks\/(house-lib\.sh|pre-commit)(?![\w./-])/, `${label}: not mentioned`);
}

test('#152 with github off, the repo\'s own .githooks files survive render, disable, and uninstall, unmentioned', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = githubOffRepo(cliPath, env);
  ownFilesUntouched(repo, '', 'adopt');
  const dry = runCli(cliPath, ['render', '--repo', repo], env);
  const apply = runCli(cliPath, ['render', '--repo', repo, '--apply'], env);
  assert.equal(apply.code, 0, apply.out + apply.err);
  ownFilesUntouched(repo, dry.out + apply.out, 'render');
  const d = runCli(cliPath, ['disable', 'beta', '--repo', repo, '--apply'], env);
  assert.equal(d.code, 0, d.out + d.err);
  ownFilesUntouched(repo, d.out, 'disable beta');
  commitAll(repo, 'beta off');
  const plan = runCli(cliPath, ['uninstall', '--repo', repo], env);
  assert.equal(plan.code, 0, plan.out + plan.err);
  const u = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(u.code, 0, u.out + u.err);
  ownFilesUntouched(repo, plan.out + u.out, 'uninstall');
  assert.ok(!existsSync(join(repo, '.house', 'check.mjs')), 'the adoption itself is gone');
});

test('#152 a module turned off by hand: with lock entries its files go; without them they are left alone', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  for (const recorded of [true, false]) {
    const repo = uninstallRepo(cliPath, env);
    const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
    house.modules.github.enabled = false;
    writeHouseJson(repo, house);
    if (!recorded) unrecordInLock(repo, (p) => p.startsWith('.githooks/'));
    const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
    assert.equal(r.code, 0, r.out + r.err);
    for (const f of FLOOR_FILES) assert.equal(existsSync(join(repo, '.githooks', f)), !recorded, `${f}: ${recorded ? 'recorded, removed' : 'unrecorded and off, left'}`);
    if (!recorded) {
      assert.doesNotMatch(r.out, /REFUSE|^remove\s+\.githooks/m);
      assert.match(r.out, FLOOR_LEFT_GROUP, 'named once, as files at house floor paths left to the user');
      assert.match(r.out, /^ {4}\.githooks\/pre-push$/m);
    }
  }
});

// What render --apply removes, its dry run lists first.
function renderRemovals(out, apply) {
  if (!apply) return [...out.matchAll(/^remove\s+(\S+)\s+\(no longer in the plan\)$/gm)].map((m) => m[1]).sort();
  const at = out.indexOf('\nRemoved (orphaned');
  return at === -1 ? [] : out.slice(at).split('\n').slice(2).map((l) => l.trim()).filter((l) => l && !l.includes(' ')).sort();
}

test('#152 render: the dry run lists every file --apply removes', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const off = githubOffRepo(cliPath, env);
  const byHand = uninstallRepo(cliPath, env);
  const house = JSON.parse(readFileSync(join(byHand, 'house.json'), 'utf8'));
  house.modules.github.enabled = false;
  writeHouseJson(byHand, house);
  for (const repo of [off, byHand]) {
    const dry = runCli(cliPath, ['render', '--repo', repo], env);
    const apply = runCli(cliPath, ['render', '--repo', repo, '--apply'], env);
    assert.equal(apply.code, 0, apply.out + apply.err);
    assert.deepEqual(renderRemovals(dry.out, false), renderRemovals(apply.out, true));
  }
  assert.ok(renderRemovals(runCli(cliPath, ['render', '--repo', byHand], env).out, false).length === 0, 'and nothing is left to remove');
});

// A FIFO at a managed path is never read; a read would block forever, so each
// run gets five seconds and a hang fails this test, not the suite.
function runCliTimed(cliPath, args, env) {
  const configDir = mkdtempSync(join(tmpdir(), 'house-config-'));
  CLEANUP_DIRS.push(configDir);
  const res = spawnSync(process.execPath, [cliPath, ...args], { encoding: 'utf8', timeout: 5000, env: { ...process.env, ...env, CLAUDE_CONFIG_DIR: configDir } });
  return { code: res.status, signal: res.signal, out: res.stdout || '', err: res.stderr || '' };
}

test('#152 a FIFO at a managed path is reported, not read, by render and uninstall', (t) => {
  if (spawnSync('mkfifo', ['--version']).error && spawnSync('which', ['mkfifo']).status !== 0) { t.skip('no mkfifo on this machine, so a FIFO cannot be made; this case runs on macOS and Linux CI (ubuntu-latest), where mkfifo exists'); return; }
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const alpha = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  rmSync(alpha);
  execFileSync('mkfifo', [alpha]);
  for (const args of [['render', '--repo', repo], ['render', '--repo', repo, '--apply'], ['uninstall', '--repo', repo], ['uninstall', '--repo', repo, '--apply']]) {
    const r = runCliTimed(cliPath, args, env);
    assert.equal(r.signal, null, `${args.join(' ')} hung reading the FIFO`);
    assert.equal(r.code, 1, `${args.join(' ')}: ${r.out}${r.err}`);
    assert.match(r.out, /\.claude\/rules\/house\/alpha\.md\s+\(not a regular file/, args.join(' '));
  }
  assert.ok(lstatSync(alpha).isFIFO(), 'the FIFO is still there');
  assert.equal(localHooksPath(repo, env), floorDir(repo));
});

test('#152 uninstall: a dangling symlink at a recorded path is removed, the link itself', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const pre = join(repo, '.githooks', 'pre-push');
  rmSync(pre);
  symlinkSync(join(repo, 'nowhere'), pre);
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^remove\s+\.githooks\/pre-push\s+\(.*a dangling symlink; the link itself is removed/m);
  assert.doesNotMatch(r.out, /^already gone\s+\.githooks\/pre-push/m);
  assert.throws(() => lstatSync(pre), 'the link is gone');
  assert.ok(!existsSync(join(repo, 'nowhere')), 'nothing was created at its target');
});

// ── #152 round 4 ──────────────────────────────────────────────────────────

const FLOOR_LEFT_GROUP = /^ {2}at house floor paths, not removed \(the lock does not record them and their module is off here; yours to keep or delete\):$/m;

// Every file under the repo, .git aside, by lstat, so a link counts as itself.
function filesIn(repo) {
  const out = new Set();
  const walk = (rel) => {
    for (const ent of readdirSync(join(repo, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${ent.name}` : ent.name;
      if (p === '.git') continue;
      if (ent.isDirectory()) walk(p); else out.add(p);
    }
  };
  walk('');
  return out;
}
const planned = (out) => [...out.matchAll(/^remove +(\S+)/gm)].map((m) => m[1]).sort();
function removedBy(repo, run) {
  const before = filesIn(repo);
  const r = run();
  const after = filesIn(repo);
  return { r, removed: [...before].filter((p) => !after.has(p)).sort() };
}

// The plan is the contract: what it lists as removed is gone after --apply,
// and nothing else is, for render, disable, and uninstall alike.
test('#152 the plan lists exactly what --apply removes, for disable, render, and uninstall', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const scenarios = [
    ['disable github, floor entries missing from the lock', (repo) => unrecordInLock(repo, (p) => p.startsWith('.githooks/')), ['disable', 'github', '--why', 'x'], (removed) => assert.ok(removed.includes('.githooks/house-lib.sh'))],
    ['disable github, lock complete', () => {}, ['disable', 'github', '--why', 'x'], (removed) => assert.ok(removed.includes('.githooks/house-lib.sh'))],
    ['render after github was turned off by hand', (repo) => { const h = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')); h.modules.github.enabled = false; writeHouseJson(repo, h); }, ['render'], (removed) => assert.ok(removed.includes('.githooks/pre-push'))],
    ['uninstall, lock complete', () => {}, ['uninstall'], (removed) => assert.ok(removed.includes('house.json'))],
    ['uninstall, floor entries missing from the lock', (repo) => unrecordInLock(repo, (p) => p.startsWith('.githooks/')), ['uninstall'], (removed) => assert.ok(removed.includes('.githooks/house-lib.sh'))],
  ];
  for (const [name, setup, cmd, positive] of scenarios) {
    const repo = uninstallRepo(cliPath, env);
    setup(repo);
    const plan = runCli(cliPath, [...cmd, '--repo', repo], env);
    assert.equal(plan.code, 0, `${name}: ${plan.out}${plan.err}`);
    const { r, removed } = removedBy(repo, () => runCli(cliPath, [...cmd, '--repo', repo, '--apply'], env));
    assert.equal(r.code, 0, `${name}: ${r.out}${r.err}`);
    assert.deepEqual(removed, planned(plan.out), `${name}: removed on --apply equals the plan's list`);
    positive(removed);
  }
});

test('#152 disable github with the floor missing from the lock removes it and unarms nothing it did not say', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  unrecordInLock(repo, (p) => p.startsWith('.githooks/'));
  const r = runCli(cliPath, ['disable', 'github', '--why', 'x', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  for (const f of FLOOR_FILES) assert.ok(!existsSync(join(repo, '.githooks', f)), `${f} removed, as the plan said`);
  assert.equal(localHooksPath(repo, env), floorDir(repo), 'disable writes no git config, as its plan says');
});

// The hooks path is house's to unset only when the floor is: the github module
// is on before the command, or the lock records floor files.
test('#152 uninstall leaves a hooks path the repo set for its own hooks when the floor is not house\'s', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = githubOffRepo(cliPath, env);
  writeFileSync(join(repo, '.githooks', 'pre-commit'), '#!/bin/sh\ntouch "$(git rev-parse --show-toplevel)/.own-hook-ran"\n');
  chmodSync(join(repo, '.githooks', 'pre-commit'), 0o755);
  commitAll(repo, 'own hook');
  assert.equal(gitIn(repo, ['config', '--local', 'core.hooksPath', floorDir(repo)], env).status, 0);
  rmSync(join(repo, '.own-hook-ran'), { force: true });
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(localHooksPath(repo, env), floorDir(repo), 'the repo\'s own setting is unchanged');
  assert.match(r.out, /the floor is not house's here/);
  commitAll(repo, 'after uninstall');
  assert.ok(existsSync(join(repo, '.own-hook-ran')), 'the repo\'s own hook still runs on a real commit');
});

test('#152 a FIFO at .house/lock.json is refused, not read, before render or disable writes anything', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const lock = join(repo, '.house', 'lock.json');
  rmSync(lock);
  execFileSync('mkfifo', [lock]);
  const house = readFileSync(join(repo, 'house.json'), 'utf8');
  for (const args of [['render', '--repo', repo, '--apply'], ['disable', 'alpha', '--why', 'x', '--repo', repo, '--apply']]) {
    const r = runCliTimed(cliPath, args, env);
    assert.equal(r.signal, null, `${args[0]} hung on the FIFO`);
    assert.equal(r.code, 1, `${args[0]}: ${r.out}${r.err}`);
    assert.match(`${r.out}${r.err}`, /\.house\/lock\.json\s+\(not a regular file/);
    assert.equal(readFileSync(join(repo, 'house.json'), 'utf8'), house, `${args[0]}: house.json not written`);
  }
  assert.ok(lstatSync(lock).isFIFO());
});

test('#152 disable does not hand the checker a FIFO at AGENTS.md, which the vendored checker reads by name', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  execFileSync('mkfifo', [join(repo, 'AGENTS.md')]);
  const r = runCliTimed(cliPath, ['disable', 'gamma', '--repo', repo, '--apply'], {});
  assert.equal(r.signal, null, 'hung');
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.err, /checker not run: AGENTS\.md is not a regular file/);
  assert.match(r.err, /payload\/check\.mjs/);
});

test('#152 a symlink to a device at a recorded path is refused by uninstall as by render', () => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const pre = join(repo, '.githooks', 'pre-push');
  rmSync(pre);
  symlinkSync('/dev/null', pre);
  for (const args of [['render', '--repo', repo, '--apply'], ['uninstall', '--repo', repo, '--apply']]) {
    const r = runCliTimed(cliPath, args, env);
    assert.equal(r.code, 1, `${args[0]}: ${r.out}${r.err}`);
    assert.match(r.out, /\.githooks\/pre-push\s+\(not a regular file/, args[0]);
  }
  assert.ok(lstatSync(pre).isSymbolicLink(), 'the link is still there');
  assert.equal(localHooksPath(repo, env), floorDir(repo));
});

// ── #184, #176, #167 ─────────────────────────────────────────────────────

test('#184 render --apply keeps the execute bit of an executable module file, on write and on restore, and leaves a plain one plain', () => {
  const fx = buildFixturePlugin();
  writeTree(fx.dir, {
    'modules/tools/module.json': `${JSON.stringify({
      name: 'tools', default: 'on', rules: [], configSlots: [], defaultPaths: [],
      files: [{ src: 'files/run.sh', dest: 'scripts/house/run.sh' }, { src: 'files/data.txt', dest: 'scripts/house/data.txt' }],
    }, null, 2)}\n`,
    'modules/tools/files/run.sh': '#!/usr/bin/env bash\nexit 0\n',
    'modules/tools/files/data.txt': 'plain\n',
  });
  chmodSync(join(fx.dir, 'modules/tools/files/run.sh'), 0o755);
  chmodSync(join(fx.dir, 'modules/tools/files/data.txt'), 0o644);
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { tools: { enabled: true, config: {} } } });
  const r = runCli(fx.cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(modeOf(join(repo, 'scripts/house/run.sh')), 0o755);
  assert.equal(modeOf(join(repo, 'scripts/house/data.txt')), 0o644);
  chmodSync(join(repo, 'scripts/house/run.sh'), 0o644);
  assert.equal(runCli(fx.cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.equal(modeOf(join(repo, 'scripts/house/run.sh')), 0o755, 'a clean file that lost the bit is restored');
  rmSync(join(repo, 'scripts/house/run.sh'));
  assert.equal(runCli(fx.cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.equal(modeOf(join(repo, 'scripts/house/run.sh')), 0o755, 'a deleted file comes back executable');
});

// #388: a detect module can name a directory that counts wherever it sits
// below the root, with the checker's skips for vendored, dot, and test dirs.
test('#388 init detects a module from a nested detectNestedDirs directory, and skips vendored, dot, and test ones', () => {
  const fx = buildFixturePlugin();
  writeTree(fx.dir, {
    'modules/dbx/module.json': `${JSON.stringify({ name: 'dbx', default: 'detect', rules: [], files: [], configSlots: [], defaultPaths: [], detectPaths: ['db/'], detectNestedDirs: ['db', 'migrations'] }, null, 2)}\n`,
  });
  const probe = (files) => JSON.parse(runCli(fx.cliPath, ['init', '--repo', buildTargetRepo({ 'README.md': '# hi\n', ...files }), '--json']).out).proposed.modules.dbx.enabled;
  assert.equal(probe({ 'app/db/x.sql': 'select 1;\n' }), true, 'nested db/');
  assert.equal(probe({ 'svc/api/migrations/1.sql': 'select 1;\n' }), true, 'nested migrations/');
  assert.equal(probe({ 'db/x.sql': 'select 1;\n' }), true, 'the root detectPaths entry still works');
  assert.equal(probe({}), false, 'no such directory');
  for (const p of ['node_modules/p/db/x.sql', '.hidden/db/x.sql', 'tests/fixtures/migrations/1.sql', 'spec/db/x.sql', 'src/__tests__/db/x.sql', 'lib/testdata/db/x.sql']) {
    assert.equal(probe({ [p]: 'select 1;\n' }), false, p);
  }
});

test('#388 the shipped database module detects a nested db/ and migrations/', () => {
  const j = JSON.parse(readFileSync(join(dirname(REAL_CLI_SRC), '..', 'modules', 'database', 'module.json'), 'utf8'));
  assert.deepEqual(j.detectNestedDirs, ['db', 'migrations']);
});

test('#388 render keeps a backslash-escaped bracket glob and writes it into paths: so a YAML reader yields the single backslash', () => {
  const fx = buildFixturePlugin();
  writeTree(fx.dir, {
    'modules/dbx/module.json': `${JSON.stringify({ name: 'dbx', default: 'off', rules: ['rules/dbx.md'], files: [], configSlots: ['dbGlobs'], defaultPaths: ['$dbGlobs'] }, null, 2)}\n`,
    'modules/dbx/rules/dbx.md': BETA_BODY,
  });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', 'app[1]/db/x.sql': 'select 1;\n' });
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} }, dbx: { enabled: true, config: { dbGlobs: ['app\\[1\\]/db/**'] } } } });
  const r = runCli(fx.cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  const rule = readFileSync(join(repo, '.claude/rules/house/dbx.md'), 'utf8');
  assert.ok(rule.startsWith('---\npaths:\n  - "app\\\\[1\\\\]/db/**"\n---\n'), rule.slice(0, 120));
  assert.equal(JSON.parse(rule.split('\n')[2].slice(4)), 'app\\[1\\]/db/**', 'the YAML double-quoted scalar decodes to one backslash');
});

test('#176 render prints one available line per shipped module that is off or detect and neither enabled, detected, nor declined', () => {
  const fx = buildFixturePlugin();
  const mod = (name, dflt, extra = {}) => ({
    [`modules/${name}/module.json`]: `${JSON.stringify({ name, default: dflt, rules: [], files: [], configSlots: [], defaultPaths: [], ...extra }, null, 2)}\n`,
  });
  writeTree(fx.dir, {
    ...mod('evals', 'detect', { detectPaths: ['evals/'] }),
    ...mod('retrieval', 'off'),
    ...mod('declined', 'off'),
    ...mod('wanted', 'off'),
    ...mod('chosen', 'off'),
  });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', 'sub/evals/questions.yaml': 'q: 1\n' });
  writeHouseJson(repo, {
    ...BASE_HOUSE_JSON,
    modules: { alpha: { enabled: true, config: {} }, wanted: { enabled: true, config: {} }, declined: { enabled: false, config: {} }, chosen: { enabled: false, config: {} } },
    deviations: [{ kind: 'disabled-module', module: 'declined', what: 'off', why: 'no', decided: '2026-10-01' }],
  });
  const r = runCli(fx.cliPath, ['render', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.out.match(/^available /gm).length, 1, 'one line');
  assert.match(r.out, /^available {3}not enabled here: (beta, )?evals, retrieval \(enable with: house enable <name>\)$/m);
  assert.doesNotMatch(r.out, /available .*\b(declined|wanted|alpha|chosen)\b/);
  const json = JSON.parse(runCli(fx.cliPath, ['render', '--repo', repo, '--json']).out);
  assert.ok(json.available.includes('evals') && json.available.includes('retrieval'));
  // Detected here: render does not call it silent, the existing warning speaks.
  writeTree(repo, { 'evals/q.yaml': 'q: 1\n' });
  const d = runCli(fx.cliPath, ['render', '--repo', repo]);
  assert.doesNotMatch(d.out, /^available .*evals/m);
});

test('#167 render --expect-module is refused outside disable\'s hand-off, with a clear error and nothing written', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const before = gitStatusShort(repo);
  for (const args of [['--expect-module', 'gamma'], ['--expect-module=gamma']]) {
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply', ...args]);
    assert.equal(r.code, 2, r.out + r.err);
    assert.match(r.err, /--expect-module is internal to `house disable`/);
  }
  assert.equal(gitStatusShort(repo), before);
});

test('#167 render --expect-module with the hand-off: a missing value, a flag as the value, an empty or unknown name are errors', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const env = { HOUSE_DISABLE_HANDOFF: '1' };
  for (const args of [['--expect-module'], ['--expect-module', '--apply'], ['--expect-module='], ['--expect-module=nope'], ['--expect-module', 'nope', '--apply']]) {
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply', ...args], env);
    assert.equal(r.code, 2, `${args.join(' ')}: ${r.out}${r.err}`);
    assert.match(r.err, /--expect-module (needs a module name|names no module that ships)/, args.join(' '));
  }
  const ok = runCli(cliPath, ['render', '--repo', repo, '--apply', '--expect-module=gamma'], env);
  assert.equal(ok.code, 0, ok.out + ok.err);
});

// #247: a step decided against leaves the not-confirmed list through a dated
// deviation of kind "declined-step", which `house decline` writes.
const declinedOf = (repo) => JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).deviations.filter((d) => d.kind === 'declined-step');

test('#247 decline: writes a dated declined-step deviation and doctor lists the step as declined, not as not confirmed', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const r = runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'no outside contributors', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const [dev] = declinedOf(repo);
  assert.equal(declinedOf(repo).length, 1);
  assert.deepEqual({ kind: dev.kind, module: dev.module, step: dev.step, why: dev.why, decided: dev.decided }, { kind: 'declined-step', module: 'gamma', step: 'owners', why: 'no outside contributors', decided: today });
  assert.match(dev.what, /owners/);
  assert.equal(runVendoredCheck(repo).status, 0, 'the vendored checker accepts the record');

  const doc = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.match(doc.out, /^at-adoption steps not confirmed for gamma: scan-on$/m);
  assert.doesNotMatch(doc.out, /not confirmed for gamma:[^\n]*owners/);
  assert.match(doc.out, new RegExp(`^at-adoption steps declined for gamma: owners \\(${today}: no outside contributors\\)$`, 'm'));
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.deepEqual(j.atAdoption, [{ module: 'gamma', unconfirmed: ['scan-on'], declined: [{ id: 'owners', decided: today, why: 'no outside contributors' }], deferred: [], expiredDeferrals: [], undeclared: [], undeclaredDeclined: [], undeclaredDeferred: [] }]);

  assert.equal(runCli(cliPath, ['decline', 'gamma', 'scan-on', '--why', 'not needed', '--repo', repo]).code, 0);
  assert.doesNotMatch(runCli(cliPath, ['doctor', '--repo', repo]).out, /not confirmed/, 'nothing left to confirm');
});

test('#247 decline: needs a why, refuses an undeclared step, a disabled or unknown module, and repeats keep the first record', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const noWhy = runCli(cliPath, ['decline', 'gamma', 'owners', '--repo', repo]);
  assert.equal(noWhy.code, 2, noWhy.out + noWhy.err);
  assert.match(noWhy.err, /--why/);
  const flagWhy = runCli(cliPath, ['decline', 'gamma', 'owners', '--why', '--repo', repo]);
  assert.equal(flagWhy.code, 2);
  const undeclared = runCli(cliPath, ['decline', 'gamma', 'nope', '--why', 'x', '--repo', repo]);
  assert.equal(undeclared.code, 2);
  assert.match(undeclared.err, /not an at-adoption step of `gamma`/);
  assert.equal(runCli(cliPath, ['decline', 'delta', 'deny-list', '--why', 'x', '--repo', repo]).code, 2);
  assert.equal(runCli(cliPath, ['decline', 'nosuch', 'x', '--why', 'x', '--repo', repo]).code, 2);
  assert.equal(gitStatusShort(repo), '', 'every refusal wrote nothing');

  assert.equal(runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'first', '--repo', repo]).code, 0);
  const again = runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'second', '--repo', repo]);
  assert.equal(again.code, 0);
  assert.match(again.out, /already declined on/);
  assert.deepEqual(declinedOf(repo).map((d) => d.why), ['first']);
});

test('#247 decline: refuses, writing nothing, while the vendored checker is not the plugin\'s', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  writeFileSync(join(repo, '.house', 'check.mjs'), OLD_CHECK_MJS);
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.files.find((f) => f.path === '.house/check.mjs').bodySha256 = sha256Hex(OLD_CHECK_MJS);
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  commitAll(repo, 'an adopter still on the old checker');
  const r = runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'x', '--repo', repo]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /house decline: nothing was written/);
  assert.match(r.err, /\/house-rules:sync/);
  assert.equal(gitStatusShort(repo), '');
});

test('#247 decline then confirm: the step is confirmed, the decline record stays as history and doctor lists it as neither open nor declined', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  assert.equal(runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'for now', '--repo', repo]).code, 0);
  const c = runCli(cliPath, ['confirm', 'gamma', 'owners', '--repo', repo]);
  assert.equal(c.code, 0, c.out + c.err);
  assert.match(c.out, /earlier decline/);
  assert.equal(declinedOf(repo).length, 1, 'the decline record is kept');
  const doc = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.doesNotMatch(doc.out, /owners/, 'confirmed wins over an older decline');
  assert.equal(runVendoredCheck(repo).status, 0);
  const d = runCli(cliPath, ['decline', 'gamma', 'owners', '--why', 'x', '--repo', repo]);
  assert.equal(d.code, 2, 'a confirmed step is not declined over');
  assert.match(d.err, /already confirmed/);
});

test('#247 doctor: a declined step the module no longer declares is named, not hidden', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  house.deviations = [{ kind: 'declined-step', module: 'gamma', step: 'gone', what: 'x', why: 'y', decided: '2026-10-15' }];
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(house, null, 2)}\n`);
  assert.match(runCli(cliPath, ['doctor', '--repo', repo]).out, /declined steps gamma no longer declares: gone/);
});

// #448: a step planned for later leaves the not-confirmed list until a date,
// through a "deferred-step" deviation that `house defer` writes. Once the date
// passes the step is not confirmed again.
const deferredOf = (repo) => JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')).deviations.filter((d) => d.kind === 'deferred-step');
const FAR_FUTURE = '2099-12-31';
const PAST_DATE = '2026-01-01';

test('#448 defer: writes a dated deferred-step deviation and doctor lists the step as deferred, not as not confirmed', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const r = runCli(cliPath, ['defer', 'gamma', 'owners', '--why', 'waiting on the org admin', '--until', FAR_FUTURE, '--ref', 'https://example.test/issues/9', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const [dev] = deferredOf(repo);
  assert.equal(deferredOf(repo).length, 1);
  assert.deepEqual({ kind: dev.kind, module: dev.module, step: dev.step, why: dev.why, decided: dev.decided, until: dev.until, ref: dev.ref }, { kind: 'deferred-step', module: 'gamma', step: 'owners', why: 'waiting on the org admin', decided: today, until: FAR_FUTURE, ref: 'https://example.test/issues/9' });
  assert.match(dev.what, /owners/);
  assert.equal(runVendoredCheck(repo).status, 0, 'the vendored checker accepts the record');

  const doc = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.match(doc.out, /^at-adoption steps not confirmed for gamma: scan-on$/m);
  assert.doesNotMatch(doc.out, /not confirmed for gamma:[^\n]*owners/);
  assert.match(doc.out, new RegExp(`^at-adoption steps deferred for gamma: owners \\(until ${FAR_FUTURE}, waiting on the org admin; https://example.test/issues/9\\)$`, 'm'));
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.deepEqual(j.atAdoption, [{ module: 'gamma', unconfirmed: ['scan-on'], declined: [], deferred: [{ id: 'owners', until: FAR_FUTURE, why: 'waiting on the org admin', ref: 'https://example.test/issues/9', decided: today }], expiredDeferrals: [], undeclared: [], undeclaredDeclined: [], undeclaredDeferred: [] }]);

  const noRef = runCli(cliPath, ['defer', 'gamma', 'scan-on', '--why', 'next quarter', '--until', FAR_FUTURE, '--repo', repo]);
  assert.equal(noRef.code, 0, noRef.out + noRef.err);
  assert.equal('ref' in deferredOf(repo)[1], false, 'no --ref writes no ref key');
  assert.match(runCli(cliPath, ['doctor', '--repo', repo]).out, new RegExp(`deferred for gamma: scan-on \\(until ${FAR_FUTURE}, next quarter\\), owners \\(until ${FAR_FUTURE}, waiting on the org admin; https://example.test/issues/9\\)$`, 'm'));
  assert.doesNotMatch(runCli(cliPath, ['doctor', '--repo', repo]).out, /not confirmed/, 'nothing left to confirm');
});

test('#448 defer: needs a why and a future real --until, refuses an undeclared step, and writes nothing on a refusal', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const base = ['defer', 'gamma', 'owners'];
  const tail = ['--repo', repo];
  const noUntil = runCli(cliPath, [...base, '--why', 'x', ...tail]);
  assert.equal(noUntil.code, 2, noUntil.out + noUntil.err);
  assert.match(noUntil.err, /--until/);
  assert.equal(runCli(cliPath, [...base, '--why', 'x', '--until', '--ref', 'r', ...tail]).code, 2, 'a flag where the date belongs is not the date');
  const past = runCli(cliPath, [...base, '--why', 'x', '--until', PAST_DATE, ...tail]);
  assert.equal(past.code, 2, past.out + past.err);
  assert.match(past.err, /future/);
  assert.equal(runCli(cliPath, [...base, '--why', 'x', '--until', todayForTest(), ...tail]).code, 2, 'today is not in the future');
  assert.equal(runCli(cliPath, [...base, '--why', 'x', '--until', '2099-02-30', ...tail]).code, 2, 'not a real date');
  assert.equal(runCli(cliPath, [...base, '--why', 'x', '--until', 'next week', ...tail]).code, 2);
  assert.equal(runCli(cliPath, [...base, '--until', FAR_FUTURE, ...tail]).code, 2, 'a deferral needs its why');
  assert.equal(runCli(cliPath, ['defer', 'gamma', 'nope', '--why', 'x', '--until', FAR_FUTURE, ...tail]).code, 2);
  assert.equal(runCli(cliPath, ['defer', 'delta', 'deny-list', '--why', 'x', '--until', FAR_FUTURE, ...tail]).code, 2);
  assert.equal(runCli(cliPath, ['defer', 'nosuch', 'x', '--why', 'x', '--until', FAR_FUTURE, ...tail]).code, 2);
  assert.equal(gitStatusShort(repo), '', 'every refusal wrote nothing');
});

function todayForTest() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

test('#448 doctor: a deferral past its date puts the step back in not confirmed, annotated with the date', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  // defer refuses a past date, so the fixture is written the way a deferral ages: the file outlives its date.
  house.deviations = [{ kind: 'deferred-step', module: 'gamma', step: 'owners', what: 'x', why: 'next quarter', decided: '2025-12-01', until: PAST_DATE }];
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(house, null, 2)}\n`);
  const doc = runCli(cliPath, ['doctor', '--repo', repo]);
  assert.match(doc.out, /^at-adoption steps not confirmed for gamma: scan-on, owners \(deferral expired 2026-01-01\)$/m);
  assert.doesNotMatch(doc.out, /deferred for gamma/);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.deepEqual(j.atAdoption[0].unconfirmed, ['scan-on', 'owners']);
  assert.deepEqual(j.atAdoption[0].deferred, []);
  assert.deepEqual(j.atAdoption[0].expiredDeferrals, [{ id: 'owners', until: PAST_DATE }]);

  // An expired deferral can be renewed; an active one keeps its first record.
  const again = runCli(cliPath, ['defer', 'gamma', 'owners', '--why', 'renewed', '--until', FAR_FUTURE, '--repo', repo]);
  assert.equal(again.code, 0, again.out + again.err);
  assert.deepEqual(deferredOf(repo).map((d) => d.why), ['renewed'], 'the expired record is replaced');
  const keep = runCli(cliPath, ['defer', 'gamma', 'owners', '--why', 'third', '--until', FAR_FUTURE, '--repo', repo]);
  assert.equal(keep.code, 0);
  assert.match(keep.out, /already deferred until/);
  assert.deepEqual(deferredOf(repo).map((d) => d.why), ['renewed']);
});

test('#448 defer with confirm and decline: confirm wins and keeps the record as history, decline replaces it, defer refuses a decided step', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const defer = (id) => runCli(cliPath, ['defer', 'gamma', id, '--why', 'later', '--until', FAR_FUTURE, '--repo', repo]);
  assert.equal(defer('owners').code, 0);
  assert.equal(defer('scan-on').code, 0);

  const c = runCli(cliPath, ['confirm', 'gamma', 'owners', '--repo', repo]);
  assert.equal(c.code, 0, c.out + c.err);
  assert.match(c.out, /earlier deferral/);
  assert.equal(deferredOf(repo).length, 2, 'the deferral record is kept');
  assert.doesNotMatch(runCli(cliPath, ['doctor', '--repo', repo]).out, /owners/, 'confirmed wins over a deferral');
  const onConfirmed = defer('owners');
  assert.equal(onConfirmed.code, 2, 'a confirmed step is not deferred over');
  assert.match(onConfirmed.err, /already confirmed/);

  const d = runCli(cliPath, ['decline', 'gamma', 'scan-on', '--why', 'not needed', '--repo', repo]);
  assert.equal(d.code, 0, d.out + d.err);
  assert.deepEqual(deferredOf(repo).map((x) => x.step), ['owners'], 'declining replaced the deferral of that step');
  const doc = runCli(cliPath, ['doctor', '--repo', repo]).out;
  assert.match(doc, /declined for gamma: scan-on/);
  assert.doesNotMatch(doc, /deferred for gamma/);
  const onDeclined = defer('scan-on');
  assert.equal(onDeclined.code, 2, 'a declined step is not deferred over');
  assert.match(onDeclined.err, /already declined/);
});

test('#448 defer: refuses, writing nothing, while the vendored checker lacks the kind; a checker that has it is not refused', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  vendCheckerAs(repo, DECLINE_ONLY_CHECK_MJS);
  const r = runCli(cliPath, ['defer', 'gamma', 'owners', '--why', 'x', '--until', FAR_FUTURE, '--repo', repo]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /house defer: nothing was written/);
  assert.match(r.err, /\/house-rules:sync/);
  assert.equal(gitStatusShort(repo), '');

  const repo2 = enabledGammaRepo(cliPath);
  vendCheckerAs(repo2, `${readFileSync(join(HERE, '..', 'plugins', 'house', 'payload', 'check.mjs'), 'utf8')}\n// a later plugin release changed something else\n`);
  const ok = runCli(cliPath, ['defer', 'gamma', 'owners', '--why', 'x', '--until', FAR_FUTURE, '--repo', repo2]);
  assert.equal(ok.code, 0, 'the real payload carries the deferred-step support marker: ' + ok.out + ok.err);
});

// #455: three gaps in the #448 defer surface.
test('#455 doctor: a deferral for a step the module no longer declares is named, in text and in --json', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  house.deviations = [{ kind: 'deferred-step', module: 'gamma', step: 'gone', what: 'x', why: 'y', decided: '2026-10-15', until: FAR_FUTURE }];
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(house, null, 2)}\n`);
  assert.match(runCli(cliPath, ['doctor', '--repo', repo]).out, /^at-adoption deferrals gamma no longer declares: gone\n  next: remove their deferred-step deviations from house\.json$/m);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.deepEqual(j.atAdoption.find((a) => a.module === 'gamma').undeclaredDeferred, ['gone']);
});

test('#455 defer: replaces an invalid deferred-step record for the same step and says so', () => {
  const { cliPath } = buildEnableFixture();
  const repo = enabledGammaRepo(cliPath);
  const house = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  house.deviations = [
    { kind: 'deferred-step', module: 'gamma', step: 'owners', what: 'x', why: 'y', decided: '2026-10-15' },
    { kind: 'deferred-step', module: 'gamma', step: 'scan-on', what: 'x', why: 'y', decided: '2026-10-15', until: 'soon' },
  ];
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(house, null, 2)}\n`);
  const r = runCli(cliPath, ['defer', 'gamma', 'owners', '--why', 'later', '--until', FAR_FUTURE, '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /replaced an invalid deferred-step record/);
  assert.deepEqual(deferredOf(repo).map((d) => [d.step, d.until]), [['scan-on', 'soon'], ['owners', FAR_FUTURE]], 'only the same step\'s invalid record is dropped');
});

// ── house hook add (#248) ────────────────────────────────────────────────

const REAL_FLOOR_SRC = join(HERE, '..', 'plugins', 'house', 'modules', 'github', 'files', 'githooks');
const REAL_CHECKER = join(HERE, '..', 'plugins', 'house', 'payload', 'check.mjs');

/** A rendered, armed, committed repo whose floor files are the real ones. */
function buildHookAddRepo() {
  const { cliPath } = buildFloorFixture();
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  // The real dispatchers refuse a commit on a protected branch, so work on a feature branch.
  execFileSync('git', ['checkout', '-q', '-b', 'feat'], { cwd: repo });
  for (const rel of FLOOR_FILES) {
    copyFileSync(join(REAL_FLOOR_SRC, rel), join(repo, '.githooks', rel));
    chmodSync(join(repo, '.githooks', rel), 0o755);
  }
  commitAll(repo, 'adopt with the real floor');
  const src = mkdtempSync(join(tmpdir(), 'house-hookadd-src-'));
  CLEANUP_DIRS.push(src);
  const hook = join(src, 'mycheck');
  writeFileSync(hook, '#!/usr/bin/env bash\nexit 0\n');
  return { cliPath, repo, hook, src };
}

test('#248 hook add copies the file under pre-commit.d, chmods it, and re-arms', () => {
  const { cliPath, repo, hook } = buildHookAddRepo();
  spawnSync('git', ['-C', repo, 'config', '--unset', 'core.hooksPath']);
  const r = runCli(cliPath, ['hook', 'add', hook, '--name', '30-mycheck', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  const dest = join(repo, '.githooks', 'pre-commit.d', '30-mycheck');
  assert.equal(readFileSync(dest, 'utf8'), '#!/usr/bin/env bash\nexit 0\n');
  assert.equal(modeOf(dest), 0o755);
  assert.equal(gitConfigGet(repo, 'core.hooksPath'), floorDir(repo), 'the hooks are re-armed');
  assert.match(r.out, /unarmed while it is untracked or uncommitted/);
  const pp = runCli(cliPath, ['hook', 'add', hook, '--name', '31-push', '--stage', 'pre-push', '--repo', repo]);
  assert.equal(pp.code, 0, pp.out + pp.err);
  assert.ok(existsSync(join(repo, '.githooks', 'pre-push.d', '31-push')));
});

test('#248 hook add refuses the house-owned prefixes, an existing file, and a non-regular source', () => {
  const { cliPath, repo, hook, src } = buildHookAddRepo();
  for (const name of ['10-house-branch', '20-secrets', '20-mine']) {
    const r = runCli(cliPath, ['hook', 'add', hook, '--name', name, '--repo', repo]);
    assert.equal(r.code, 2, `${name}: ${r.out}${r.err}`);
    assert.match(r.err, /belong to house/, name);
  }
  assert.equal(readFileSync(join(repo, '.githooks', 'pre-commit.d', '10-house-branch'), 'utf8'),
    readFileSync(join(REAL_FLOOR_SRC, 'pre-commit.d', '10-house-branch'), 'utf8'), 'the house guard is untouched');
  assert.equal(runCli(cliPath, ['hook', 'add', hook, '--name', '30-a', '--repo', repo]).code, 0);
  const again = runCli(cliPath, ['hook', 'add', hook, '--name', '30-a', '--repo', repo]);
  assert.equal(again.code, 2);
  assert.match(again.err, /already exists/);
  const link = join(src, 'link');
  symlinkSync(hook, link);
  const sym = runCli(cliPath, ['hook', 'add', link, '--name', '32-b', '--repo', repo]);
  assert.equal(sym.code, 2);
  assert.match(sym.err, /not a regular file/);
  assert.equal(runCli(cliPath, ['hook', 'add', src, '--name', '32-b', '--repo', repo]).code, 2);
});

test('#248 hook add refuses a name or a hooks directory that leaves the repo', () => {
  const { cliPath, repo, hook } = buildHookAddRepo();
  const trav = runCli(cliPath, ['hook', 'add', hook, '--name', '../../escape', '--repo', repo]);
  assert.equal(trav.code, 2);
  assert.match(trav.err, /not a usable hook name/);
  const outside = mkdtempSync(join(tmpdir(), 'house-hookadd-out-'));
  CLEANUP_DIRS.push(outside);
  rmSync(join(repo, '.githooks', 'pre-push.d'), { recursive: true, force: true });
  symlinkSync(outside, join(repo, '.githooks', 'pre-push.d'));
  const esc = runCli(cliPath, ['hook', 'add', hook, '--name', '33-c', '--stage', 'pre-push', '--repo', repo]);
  assert.equal(esc.code, 2);
  assert.match(esc.err, /outside the repo/);
  assert.deepEqual(readdirSync(outside), []);
});

test('#248 hook add: after the new file is committed the floor still reads armed and the checker passes', () => {
  const { cliPath, repo, hook } = buildHookAddRepo();
  mkdirSync(join(repo, '.house'), { recursive: true });
  copyFileSync(REAL_CHECKER, join(repo, '.house', 'check.mjs'));
  commitAll(repo, 'vendor the checker');
  const guard = () => spawnSync(process.execPath, [join(repo, '.house', 'check.mjs'), '--only=guard', '--repo', repo], { encoding: 'utf8' });
  assert.equal(guard().status, 0, 'precondition: the checker passes before the hook is added');
  assert.equal(runCli(cliPath, ['hook', 'add', hook, '--name', '30-mycheck', '--repo', repo]).code, 0);
  // Untracked, the dispatcher refuses the commit, which is why add says to stage it first.
  execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'add', '.githooks/pre-commit.d/30-mycheck'], { cwd: repo });
  execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'add own hook'], { cwd: repo });
  assert.equal(spawnSync('git', ['-C', repo, 'status', '--porcelain', '--', '.githooks'], { encoding: 'utf8' }).stdout, '');
  const g = guard();
  assert.equal(g.status, 0, g.stdout + g.stderr);
  const full = spawnSync(process.execPath, [join(repo, '.house', 'check.mjs'), '--only=guard', '--json', '--repo', repo], { encoding: 'utf8' });
  assert.doesNotMatch(full.stdout, /30-mycheck/);
});

test('#248 hook add does not claim re-armed under a foreign hooks path, and exits non-zero', () => {
  const { cliPath, repo, hook } = buildHookAddRepo();
  spawnSync('git', ['-C', repo, 'config', 'core.hooksPath', '.husky']);
  const r = runCli(cliPath, ['hook', 'add', hook, '--name', '30-x', '--repo', repo]);
  assert.notEqual(r.code, 0, r.out + r.err);
  assert.doesNotMatch(r.out + r.err, /re-armed the hooks/);
  assert.match(r.err, /NOT armed/);
  assert.match(r.out, /NOT armed; chain it/);
});

test('#248 hook add creates nothing when .githooks is a symlink out of the repo', () => {
  const { cliPath, repo, hook } = buildHookAddRepo();
  const outside = mkdtempSync(join(tmpdir(), 'house-hookadd-out-'));
  CLEANUP_DIRS.push(outside);
  mkdirSync(join(outside, 'x'));
  writeFileSync(join(outside, 'x', 'pre-commit'), '');
  rmSync(join(repo, '.githooks'), { recursive: true, force: true });
  symlinkSync(join(outside, 'x'), join(repo, '.githooks'));
  const r = runCli(cliPath, ['hook', 'add', hook, '--name', '30-x', '--repo', repo]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /outside the repo/);
  assert.deepEqual(readdirSync(join(outside, 'x')), ['pre-commit']);
});

test('#248 hook add refuses a dangling-symlink or regular-file .d with a message, not a stack trace', () => {
  const { cliPath, repo, hook } = buildHookAddRepo();
  const d = join(repo, '.githooks', 'pre-commit.d');
  rmSync(d, { recursive: true, force: true });
  symlinkSync(join(repo, 'nowhere'), d);
  const dang = runCli(cliPath, ['hook', 'add', hook, '--name', '30-x', '--repo', repo]);
  assert.equal(dang.code, 2);
  assert.match(dang.err, /dangling symlink/);
  rmSync(d, { force: true });
  writeFileSync(d, 'x');
  const reg = runCli(cliPath, ['hook', 'add', hook, '--name', '30-x', '--repo', repo]);
  assert.equal(reg.code, 2);
  assert.match(reg.err, /not a directory/);
  assert.doesNotMatch(dang.err + reg.err, /at \w+ \(|ENOENT/);
});

test('#248 hook add refuses --stage or --name given without a value', () => {
  const { cliPath, repo, hook } = buildHookAddRepo();
  for (const args of [['--stage'], ['--stage', '--repo', repo], ['--stage='], ['--name'], ['--name=']]) {
    const r = runCli(cliPath, ['hook', 'add', hook, ...args, ...(args.includes('--repo') ? [] : ['--repo', repo])]);
    assert.equal(r.code, 2, `${args.join(' ')}: ${r.out}${r.err}`);
    assert.match(r.err, /needs a value/, args.join(' '));
  }
  assert.ok(!existsSync(join(repo, '.githooks', 'pre-commit.d', 'mycheck')));
});

test('#248 hook add from a subdirectory --repo names the repo root, and works', () => {
  const { cliPath, repo, hook } = buildHookAddRepo();
  mkdirSync(join(repo, 'sub'));
  const r = runCli(cliPath, ['hook', 'add', hook, '--name', '34-sub', '--repo', join(repo, 'sub')]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(existsSync(join(repo, '.githooks', 'pre-commit.d', '34-sub')));
});

// #358: `update` is what --apply changes, not what passed the hand-edit check.
// A dry run on a current tree used to label every managed file `update`, so it
// could not answer "is anything pending?".
function buildCurrentTreeFixture() {
  const fx = buildFloorFixture();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} }, github: { enabled: true, config: {} } } });
  const applied = runCli(fx.cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(applied.code, 0, applied.out + applied.err);
  return { ...fx, repo };
}
const labelCount = (out, label) => out.split('\n').filter((l) => l.startsWith(label.padEnd(15))).length;

test('#358 render dry run: a tree that is already current shows no `update`, only `unchanged`', () => {
  const { cliPath, repo } = buildCurrentTreeFixture();
  const r = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(labelCount(r.out, 'update'), 0, r.out);
  assert.match(r.out, /unchanged\s+\.claude\/rules\/house\/alpha\.md/);
  assert.match(r.out, /unchanged\s+\.githooks\/pre-commit\b/);
  assert.match(r.out, /unchanged\s+\.house\/check\.mjs/);
  const json = JSON.parse(runCli(cliPath, ['render', '--repo', repo, '--json']).out);
  assert.ok(json.plan.length > 0 && json.plan.every((p) => p.unchanged === true), 'every entry is flagged unchanged in --json');
});

test('#358 render dry run: exactly the files --apply would change show `update`', () => {
  const { cliPath, dir, repo } = buildCurrentTreeFixture();
  // Plugin moved on: one source changed, the vendored copy is still what the lock recorded.
  writeFileSync(join(dir, 'modules', 'alpha', 'rules', 'alpha.md'), `${ALPHA_BODY}\nA new rule line.\n`);
  const r = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(labelCount(r.out, 'update'), 1, r.out);
  assert.match(r.out, /update\s+\.claude\/rules\/house\/alpha\.md/);
  assert.match(r.out, /unchanged\s+\.githooks\/pre-commit\b/);
  // A hook that lost its executable bit is a change --apply makes, though its bytes match.
  const hook = join(repo, '.githooks', 'pre-commit');
  chmodSync(hook, 0o644);
  const r2 = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(labelCount(r2.out, 'update'), 2, r2.out);
  assert.match(r2.out, /update\s+\.githooks\/pre-commit\b/);
  assert.equal(modeOf(hook), 0o644, 'the dry run must not chmod');
});

// #367: the installed /deep-research fork is machine state nothing else reports.
// Doctor reads the marker `--install` writes (the plugin script's own hash plus
// a hash of the generated body) and compares it to the plugin's copy of the
// script, so a fork built by another version, edited, or built before the
// marker existed never reads as current.
const DR_SCRIPT_REL = join('modules', 'claude-code', 'files', 'check-deep-research-upstream.mjs');
const sha12 = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);

function forkFixture({ withScript = true, realScript = false } = {}) {
  const { cliPath } = buildFixturePlugin();
  const script = join(dirname(cliPath), '..', DR_SCRIPT_REL);
  const scriptText = realScript ? readFileSync(join(HERE, '..', 'plugins', 'house', DR_SCRIPT_REL), 'utf8') : '// fixture of the plugin script\n';
  if (withScript) {
    mkdirSync(dirname(script), { recursive: true });
    writeFileSync(script, scriptText);
  }
  const home = mkdtempSync(join(tmpdir(), 'house-home-'));
  CLEANUP_DIRS.push(home);
  const configDir = join(home, '.claude');
  const forkPath = join(configDir, 'workflows', 'deep-research-tiered.js');
  const writeFork = (text) => { mkdirSync(dirname(forkPath), { recursive: true }); writeFileSync(forkPath, text); };
  const markedFork = (id, head = 'export const meta = {}\n\n', body = 'const x = 1\n') => `${head}// house-fork-build: ${id} ${sha12(head + body)}\n${body}`;
  const doctor = ({ repo = buildTargetRepo(), env: extra = {} } = {}) => {
    const env = { HOME: home, CLAUDE_CONFIG_DIR: configDir, ...extra };
    const r = runCli(cliPath, ['doctor', '--repo', repo], env);
    const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json'], env).out);
    return { r, fork: j.deepResearchFork };
  };
  return { cliPath, script, scriptId: sha12(scriptText), home, forkPath, writeFork, markedFork, doctor };
}

test('#367 doctor: a fork built by this plugin reads current', () => {
  const f = forkFixture();
  f.writeFork(f.markedFork(f.scriptId));
  const { r, fork } = f.doctor();
  assert.equal(r.code, 0);
  assert.equal(fork.state, 'current');
  assert.match(r.out, /^deep-research fork: current \(.+matches this plugin's build\)$/m);
  assert.doesNotMatch(r.out, /--install/);
});

test('#367 doctor: a fork built by another plugin version reads stale and prints the install command', () => {
  const f = forkFixture();
  f.writeFork(f.markedFork('0123456789ab'));
  const { r, fork } = f.doctor();
  assert.equal(fork.state, 'stale');
  assert.match(r.out, /^deep-research fork: STALE \(built by a different plugin version\)\n  next: if the plugin is behind, update it first, .+; then run node .+--install$/m);
  assert.equal(fork.installCommand, `node ${realpathSync(f.script)} --install`);
  assert.ok(r.out.includes(fork.installCommand), r.out);
});

test('#367 doctor: a fork whose body or meta block was edited after install reads stale even with this plugin\'s id', () => {
  const f = forkFixture();
  for (const [from, to] of [['const x = 1', 'const x = 2'], ['export const meta = {}', "export const meta = { name: 'edited' }"]]) {
    f.writeFork(f.markedFork(f.scriptId).replace(from, to));
    const { r, fork } = f.doctor();
    assert.equal(fork.state, 'stale', to);
    assert.match(r.out, /^deep-research fork: STALE \(the body differs from what was installed\)\n  next: if the plugin is behind, update it first, .+; then run node .+--install$/m, to);
  }
});

test('#367 doctor: a fork with no marker (built before it existed) reads stale', () => {
  const f = forkFixture();
  f.writeFork('export const meta = {}\n\nconst x = 1\n');
  const { r, fork } = f.doctor();
  assert.equal(fork.state, 'stale');
  assert.match(r.out, /^deep-research fork: STALE \(no build marker, so it predates this check\)\n  next: if the plugin is behind, update it first, .+; then run node .+--install$/m);
});

test('#367 doctor: no fork is reported neutrally, with the install command, and exits 0', () => {
  const f = forkFixture();
  const { r, fork } = f.doctor();
  assert.equal(r.code, 0);
  assert.equal(fork.state, 'missing');
  assert.match(r.out, /^deep-research fork: not installed \(only needed to run the pinned \/deep-research\)\n  next: if the plugin is behind, update it first, .+; then run node .+--install$/m);
  assert.doesNotMatch(r.out, /STALE/);
});

test('#367 doctor: a plugin without the script says not checked rather than guessing', () => {
  const f = forkFixture({ withScript: false });
  f.writeFork(f.markedFork('0123456789ab'));
  const { r, fork } = f.doctor();
  assert.equal(r.code, 0);
  assert.equal(fork.state, 'not-checked');
  assert.match(r.out, /^deep-research fork: not checked \(.+\)$/m);
});

// #366: `house changes` prints the notes of each published release in a range, for a sync PR body.
const changesList = () => releasesFixture([
  rel('v9.9.11', { body: 'eleven' }),
  rel('v9.9.10', { body: 'ten\n\n- a bullet' }),
  rel('v9.9.9', { body: 'nine' }),
  rel('v9.9.8', { body: 'eight', draft: true }),
  rel('v9.9.7', { body: 'seven' }),
  rel('v9.9.6', { body: 'six', prerelease: true }),
  rel('v9.9.5', { body: 'five' }),
]);

test('#366 changes: prints the range oldest first, compared numerically, as Markdown', () => {
  const { cliPath } = buildFixturePlugin();
  const r = runCli(cliPath, ['changes', '9.9.5', '9.9.11'], { HOUSE_RELEASES_FIXTURE: changesList() });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, '## house-rules v9.9.5 to v9.9.11\n\n### v9.9.7\n\nseven\n\n### v9.9.9\n\nnine\n\n### v9.9.10\n\nten\n\n- a bullet\n\n### v9.9.11\n\neleven\n');
});

test('#964 changes: notes too long for a pull request body become one line per release with its link', () => {
  const { cliPath } = buildFixturePlugin();
  const file = releasesFixture([rel('v9.9.11', { body: 'x'.repeat(40000) }), rel('v9.9.10', { body: 'y'.repeat(40000) })]);
  const r = runCli(cliPath, ['changes', '9.9.5', '9.9.11'], { HOUSE_RELEASES_FIXTURE: file });
  assert.equal(r.code, 0, r.err);
  const link = 'https://github.com/dubbl-a/house-rules/releases/tag';
  assert.equal(r.out, `## house-rules v9.9.5 to v9.9.11\n\nThe release notes for this range are too long for a pull request body, so each release is linked instead.\n\n- v9.9.10: ${link}/v9.9.10\n- v9.9.11: ${link}/v9.9.11\n`);
});

test('#964 changes: a range too long even as links still fits, and points at the releases page', () => {
  const { cliPath } = buildFixturePlugin();
  const file = releasesFixture(Array.from({ length: 1200 }, (_, i) => rel(`v10.0.${i}`, { body: 'z'.repeat(100) })));
  const r = runCli(cliPath, ['changes', '9.9.9', '10.0.1199'], { HOUSE_RELEASES_FIXTURE: file });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.length <= 65536, `${r.out.length} characters`);
  assert.match(r.out, /a list of its 1200 releases is too: see https:\/\/github\.com\/dubbl-a\/house-rules\/releases$/m);
});

test('#366 changes: 9.9.9 to 9.9.10 is one release, not a string-order range', () => {
  const { cliPath } = buildFixturePlugin();
  const r = runCli(cliPath, ['changes', 'v9.9.9', 'v9.9.10'], { HOUSE_RELEASES_FIXTURE: changesList() });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.out.match(/^### .+$/gm), ['### v9.9.10']);
  assert.match(r.out, /^## house-rules v9\.9\.9 to v9\.9\.10$/m);
});

test('#366 changes: to defaults to the loaded plugin version', () => {
  const { cliPath } = buildFixturePlugin();
  const r = runCli(cliPath, ['changes', '9.9.6'], { HOUSE_RELEASES_FIXTURE: changesList() });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^## house-rules v9\.9\.6 to v9\.9\.9$/m);
  assert.deepEqual(r.out.match(/^### .+$/gm), ['### v9.9.7', '### v9.9.9']);
});

test('#366 changes: a bad version is a usage error with a non-zero exit', () => {
  const { cliPath } = buildFixturePlugin();
  const env = { HOUSE_RELEASES_FIXTURE: changesList() };
  for (const args of [[], ['nightly'], ['1.2'], ['1.2.3', 'x'], ['1.2.3-rc.1', '1.2.4'], ['1.2.3', '1.2.4', '1.2.5']]) {
    const r = runCli(cliPath, ['changes', ...args], env);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.match(r.err, /usage: house changes <from> \[<to>\]/, args.join(' '));
    assert.equal(r.out, '');
  }
});

test('#366 changes: from at or past to prints one line and exits 0', () => {
  const { cliPath } = buildFixturePlugin();
  for (const [from, to] of [['9.9.9', '9.9.9'], ['9.9.10', '9.9.9']]) {
    const r = runCli(cliPath, ['changes', from, to], { HOUSE_RELEASES_FIXTURE: changesList() });
    assert.equal(r.code, 0);
    assert.match(r.out, /^nothing between v9\.9\.\d+ and v9\.9\.\d+\n$/);
  }
});

test('#366 changes: offline prints where to read the notes and exits 0', () => {
  const { cliPath } = buildFixturePlugin();
  const r = runCli(cliPath, ['changes', '9.9.1', '9.9.9'], { HOUSE_RELEASES_URL: 'http://127.0.0.1:1/' });
  assert.equal(r.code, 0);
  assert.match(r.out, /^release notes not available \(.+\); see https:\/\/github\.com\/dubbl-a\/house-rules\/releases\n$/);
  const bad = runCli(cliPath, ['changes', '9.9.1', '9.9.9'], { HOUSE_RELEASES_FIXTURE: releasesFixture('x\x1b[31mRED') });
  assert.equal(bad.code, 0);
  assert.match(bad.out, /^release notes not available \(unexpected response from the releases API\); see /);
  assert.doesNotMatch(bad.out, /[\x1b]|RED/);
});

test('#366 changes: a body heading goes one level down, capped at h6, fenced code untouched', () => {
  const { cliPath } = buildFixturePlugin();
  const body = '### Added\n\n- x\n\n```md\n### not a heading\n```\n\n###### deep\n\n#nospace\n## Fixed';
  const file = releasesFixture([rel('v9.9.9', { body })]);
  const r = runCli(cliPath, ['changes', '9.9.8', '9.9.9'], { HOUSE_RELEASES_FIXTURE: file });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, '## house-rules v9.9.8 to v9.9.9\n\n### v9.9.9\n\n#### Added\n\n- x\n\n```md\n### not a heading\n```\n\n###### deep\n\n#nospace\n### Fixed\n');
});

test('#366 changes: no published release in the range says so and exits 0', () => {
  const { cliPath } = buildFixturePlugin();
  const r = runCli(cliPath, ['changes', '9.9.11', '9.9.20'], { HOUSE_RELEASES_FIXTURE: changesList() });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, '## house-rules v9.9.11 to v9.9.20\n\nno published releases between v9.9.11 and v9.9.20\n');
});

// #375 item 2: the fork lives under CLAUDE_CONFIG_DIR when that is set, as it
// does for the rest of the house script, not always under ~/.claude.
test('#375 doctor: the fork is read from CLAUDE_CONFIG_DIR, not from ~/.claude', () => {
  const f = forkFixture();
  const other = mkdtempSync(join(tmpdir(), 'house-cfg-'));
  CLEANUP_DIRS.push(other);
  mkdirSync(join(other, 'workflows'), { recursive: true });
  writeFileSync(join(other, 'workflows', 'deep-research-tiered.js'), f.markedFork(f.scriptId));
  const { r, fork } = f.doctor({ env: { CLAUDE_CONFIG_DIR: other } });
  assert.equal(fork.state, 'current', r.out);
  assert.equal(fork.forkPath, join(other, 'workflows', 'deep-research-tiered.js'));
});

test('#375 doctor: with CLAUDE_CONFIG_DIR unset the fork is read from ~/.claude', () => {
  const f = forkFixture();
  f.writeFork(f.markedFork(f.scriptId));
  const repo = buildTargetRepo();
  const { cliPath } = f;
  const env = { ...process.env, HOME: f.home, HOUSE_RELEASES_URL: 'http://127.0.0.1:1/' };
  delete env.CLAUDE_CONFIG_DIR;
  const res = spawnSync(process.execPath, [cliPath, 'doctor', '--repo', repo, '--json'], { encoding: 'utf8', env });
  assert.equal(JSON.parse(res.stdout).deepResearchFork.state, 'current', res.stdout + res.stderr);
});

// #375 item 4: a repo that does not target Claude Code has no use for the fork.
test('#375 doctor: a repo without the claude-code target prints no fork line', () => {
  const f = forkFixture();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, targets: ['codex'] });
  const { r, fork } = f.doctor({ repo });
  assert.equal(r.code, 0, r.out + r.err);
  assert.doesNotMatch(r.out, /deep-research fork/);
  assert.equal(fork, null);
});

test('#375 doctor: a repo targeting claude-code still prints the fork line (negative control)', () => {
  const f = forkFixture();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, targets: ['claude-code', 'codex'] });
  const { r } = f.doctor({ repo });
  assert.match(r.out, /^deep-research fork: not installed/m);
});

// #375 item 1: a Claude Code update that changes the native body leaves the
// fork current by its own marker; the fork records the native body it was
// built from, and doctor compares that with the installed binary's body.
const NATIVE_BODY_A = '// deep-research: a\nagentCalls: 1\n}';
const NATIVE_BODY_B = '// deep-research: b, changed by an update\nagentCalls: 1\n}';
function nativeBinary(body) {
  const dir = mkdtempSync(join(tmpdir(), 'house-claude-bin-'));
  CLEANUP_DIRS.push(dir);
  const p = join(dir, '2.1.999');
  writeFileSync(p, Buffer.concat([Buffer.from('\x00junk before `'), Buffer.from(body), Buffer.from('`\x00junk after')]));
  return p;
}
function nativeForkHead(body) {
  return `export const meta = { whenToUse: 'House fork (Claude Code 2.1.0, native body sha256 ${sha12(body)}). To run it' }\n\n`;
}

test('#375 doctor: a fork built from an older native body than the installed binary reads stale', () => {
  const f = forkFixture({ realScript: true });
  f.writeFork(f.markedFork(f.scriptId, nativeForkHead(NATIVE_BODY_A)));
  const { r, fork } = f.doctor({ env: { CLAUDE_BINARY: nativeBinary(NATIVE_BODY_B) } });
  assert.equal(fork.state, 'stale', r.out);
  assert.match(r.out, /^deep-research fork: STALE \(built from an older Claude Code native body\)\n  next: if the plugin is behind, update it first, .+; then run node .+--install$/m);
});

// These three read one fork built from native body A, and one repo; each
// test's own input is the Claude Code binary doctor finds.
const currentForkGroup = sharedFixtureGroup(() => {
  const f = forkFixture({ realScript: true });
  f.writeFork(f.markedFork(f.scriptId, nativeForkHead(NATIVE_BODY_A)));
  return { f, repo: buildTargetRepo() };
});

currentForkGroup.test('#375 doctor: a fork built from the installed native body reads current (negative control)', () => {
  const { f, repo } = currentForkGroup.fixture();
  const { fork } = f.doctor({ repo, env: { CLAUDE_BINARY: nativeBinary(NATIVE_BODY_A) } });
  assert.equal(fork.state, 'current');
});

currentForkGroup.test('#375 doctor: with no Claude Code binary to find, an otherwise current fork stays current', () => {
  const { f, repo } = currentForkGroup.fixture();
  const { fork } = f.doctor({ repo, env: { CLAUDE_BINARY: '', PATH: '/usr/bin:/bin' } });
  assert.equal(fork.state, 'current');
});

currentForkGroup.test('#375 doctor: a binary with no recognisable native body leaves a current fork current', () => {
  const { f, repo } = currentForkGroup.fixture();
  const { fork } = f.doctor({ repo, env: { CLAUDE_BINARY: nativeBinary('nothing recognisable here') } });
  assert.equal(fork.state, 'current');
});

// #364: `house upgrade [<tag>]` moves a ref-pinned install to a release. Every
// case runs against a throwaway CLAUDE_CONFIG_DIR and a stub `claude` on PATH,
// never the real one. The stub emulates the Claude Code 2.1.306 behaviour the
// command is built on: `marketplace add '<repo>#<ref>'` fails when the settings
// entry's ref differs from <ref> (or has none), writes the ref into settings
// (when there is no entry) and known_marketplaces.json otherwise; `plugin
// update` moves installed_plugins.json to the version that known_marketplaces
// now names. Its argv log is the proof of what ran, and in what order.
const UPGRADE_REPO = 'dubbl-a/house-rules';
const STUB_CLAUDE = `#!${process.execPath}
import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
const argv = process.argv.slice(2);
appendFileSync(process.env.STUB_LOG, JSON.stringify(argv) + '\\n');
appendFileSync(process.env.STUB_LOG + '.cwd', process.cwd() + '\\n');
const cfg = process.env.CLAUDE_CONFIG_DIR;
const settingsFile = process.env.STUB_SETTINGS_FILE || join(cfg, 'settings.json');
const readJson = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
const known = join(cfg, 'plugins', 'known_marketplaces.json');
const installed = join(cfg, 'plugins', 'installed_plugins.json');
if (argv[0] === 'plugin' && argv[1] === 'marketplace' && argv[2] === 'add') {
  const [repo, ref] = argv[3].split('#');
  const s = readJson(settingsFile, {});
  const entry = Object.values(s.extraKnownMarketplaces || {}).find((e) => e.source && e.source.repo === repo);
  if (entry && entry.source.ref !== ref) {
    console.error("its source doesn't match its extraKnownMarketplaces entry in user or managed settings");
    process.exit(1);
  }
  if (!entry) {
    s.extraKnownMarketplaces = { ...(s.extraKnownMarketplaces || {}), 'house-rules': { source: { source: 'github', repo, ref } } };
    writeFileSync(settingsFile, JSON.stringify(s, null, 2) + '\\n');
  }
  const k = readJson(known, {});
  k['house-rules'] = { source: { source: 'github', repo, ref: process.env.STUB_KNOWN_REF || ref }, installLocation: '/stub', lastUpdated: 'now' };
  mkdirSync(join(cfg, 'plugins'), { recursive: true });
  writeFileSync(known, JSON.stringify(k, null, 2));
  process.exit(0);
}
if (argv[0] === 'plugin' && argv[1] === 'update') {
  if (process.env.STUB_FAIL_UPDATE) { console.error('stub: update failed'); process.exit(1); }
  const i = readJson(installed, {});
  const scope = argv[argv.indexOf('-s') + 1];
  const rp = (p) => { try { return realpathSync(p); } catch { return p; } };
  const rec = i.plugins['house-rules@house-rules'].find((e) => e.scope === scope && (scope === 'user' || rp(e.projectPath) === rp(process.cwd())));
  rec.version = readJson(known, {})['house-rules'].source.ref.replace(/^v/, '');
  writeFileSync(installed, JSON.stringify(i, null, 2));
  console.log('updated');
  process.exit(0);
}
process.exit(3);
`;

const upgradeReleases = () => releasesFixture([rel('v9.9.10'), rel('v9.9.9'), rel('v9.9.8'), rel('v9.9.7'), rel('v9.9.11', { prerelease: true })]);

// `records` replaces the single user-scope installed record; `knownRef` seeds known_marketplaces.json.
function upgradeFixture({ settings, settingsFile, installed = '9.9.8', stub = true, records, knownRef } = {}) {
  const { cliPath } = buildFixturePlugin();
  const cfg = mkdtempSync(join(tmpdir(), 'house-upgrade-cfg-'));
  const bin = mkdtempSync(join(tmpdir(), 'house-upgrade-bin-'));
  CLEANUP_DIRS.push(cfg, bin);
  const log = join(bin, 'argv.log');
  writeFileSync(log, '');
  if (stub) { writeFileSync(join(bin, 'claude'), STUB_CLAUDE); chmodSync(join(bin, 'claude'), 0o755); }
  mkdirSync(join(cfg, 'plugins'), { recursive: true });
  writeFileSync(join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'house-rules@house-rules': records || [{ scope: 'user', version: installed }] } }, null, 2));
  if (knownRef) writeFileSync(join(cfg, 'plugins', 'known_marketplaces.json'), JSON.stringify({ 'house-rules': { source: { source: 'github', repo: UPGRADE_REPO, ref: knownRef } } }));
  const file = settingsFile || join(cfg, 'settings.json');
  mkdirSync(dirname(file), { recursive: true });
  if (settings !== undefined) writeFileSync(file, typeof settings === 'string' ? settings : `${JSON.stringify(settings, null, 2)}\n`);
  const run = (args, env = {}) => runCli(cliPath, ['upgrade', ...args], {
    CLAUDE_CONFIG_DIR: cfg, HOUSE_RELEASES_FIXTURE: upgradeReleases(), STUB_LOG: log, STUB_SETTINGS_FILE: file,
    PATH: stub ? `${bin}:${process.env.PATH}` : bin, ...env,
  });
  const calls = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const installedVersion = () => JSON.parse(readFileSync(join(cfg, 'plugins', 'installed_plugins.json'), 'utf8')).plugins['house-rules@house-rules'][0].version;
  const installedVersions = () => JSON.parse(readFileSync(join(cfg, 'plugins', 'installed_plugins.json'), 'utf8')).plugins['house-rules@house-rules'].map((e) => e.version);
  const knownRefNow = () => JSON.parse(readFileSync(join(cfg, 'plugins', 'known_marketplaces.json'), 'utf8'))['house-rules'].source.ref;
  const settingsRef = () => Object.values(JSON.parse(readFileSync(file, 'utf8')).extraKnownMarketplaces)[0].source.ref;
  const cwds = () => readFileSync(`${log}.cwd`, 'utf8').split('\n').filter(Boolean);
  return { cfg, file, run, calls, cwds, installedVersion, installedVersions, knownRefNow, settingsRef, bakFiles: () => readdirSync(dirname(file)).filter((n) => n.includes('.house-upgrade-') && n.endsWith('.bak')) };
}
const pinnedEntry = (ref, extra = {}) => ({ theme: 'dark', extraKnownMarketplaces: { 'house-rules': { source: { source: 'github', repo: UPGRADE_REPO, ref, ...extra.source }, autoUpdate: true } }, trailing: [1, 2] });
const ADD_V10 = ['plugin', 'marketplace', 'add', `${UPGRADE_REPO}#v9.9.10`, '--scope', 'user'];
const UPDATE_USER = ['plugin', 'update', 'house-rules@house-rules', '-s', 'user'];

test('#364 upgrade: a pinned install prints the plan and changes nothing without --apply', () => {
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8') });
  const before = readFileSync(f.file, 'utf8');
  const r = f.run([]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /v9\.9\.8 -> v9\.9\.10/);
  assert.match(r.out, /set extraKnownMarketplaces\["house-rules"\]\.source\.ref to "v9\.9\.10"/);
  assert.match(r.out, /claude plugin marketplace add 'dubbl-a\/house-rules#v9\.9\.10' --scope user/);
  assert.match(r.out, /claude plugin update house-rules@house-rules -s user/);
  assert.match(r.out, /--apply/);
  assert.equal(readFileSync(f.file, 'utf8'), before);
  assert.deepEqual(f.calls(), []);
  assert.deepEqual(f.bakFiles(), []);
});

test('#364 upgrade --apply: a pinned entry is edited in place, backed up, then added and updated in order', () => {
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8', { source: { sha: 'abc123' } }) });
  const before = readFileSync(f.file, 'utf8');
  const r = f.run(['--apply']);
  assert.equal(r.code, 0, r.err + r.out);
  const after = JSON.parse(readFileSync(f.file, 'utf8'));
  const e = after.extraKnownMarketplaces['house-rules'];
  assert.equal(e.source.ref, 'v9.9.10');
  assert.equal('sha' in e.source, false);
  assert.match(r.out, /source\.sha/);
  assert.equal(e.autoUpdate, true);
  assert.equal(after.theme, 'dark');
  assert.deepEqual(Object.keys(after), ['theme', 'extraKnownMarketplaces', 'trailing']);
  assert.deepEqual(Object.keys(e.source), ['source', 'repo', 'ref']);
  assert.equal(readFileSync(f.file, 'utf8').endsWith('\n'), true);
  const baks = f.bakFiles();
  assert.equal(baks.length, 1);
  assert.equal(readFileSync(join(dirname(f.file), baks[0]), 'utf8'), before);
  assert.ok(r.out.includes(join(dirname(f.file), baks[0])), 'prints the backup path');
  assert.deepEqual(f.calls(), [ADD_V10, UPDATE_USER]);
  assert.equal(f.installedVersion(), '9.9.10');
  assert.match(r.out, /Restart Claude Code, then run \/house-rules:sync in each adopting repo\./);
  assert.match(r.out, /house changes v9\.9\.8 v9\.9\.10/);
});

test('#364 upgrade: an unpinned entry is refused with --apply alone, and applied with --pin', () => {
  const unpinned = { extraKnownMarketplaces: { 'house-rules': { source: { source: 'github', repo: UPGRADE_REPO }, autoUpdate: true } } };
  const f = upgradeFixture({ settings: unpinned });
  const before = readFileSync(f.file, 'utf8');
  const plan = f.run([]);
  assert.equal(plan.code, 0, plan.err);
  assert.match(plan.out, /unpinned/);
  assert.match(plan.out, /--apply --pin/);
  const refused = f.run(['--apply']);
  assert.equal(refused.code, 2);
  assert.match(refused.err, /unpinned/);
  assert.match(refused.err, /--pin/);
  assert.equal(readFileSync(f.file, 'utf8'), before);
  assert.deepEqual(f.calls(), []);
  const done = f.run(['--apply', '--pin']);
  assert.equal(done.code, 0, done.err + done.out);
  const e = JSON.parse(readFileSync(f.file, 'utf8')).extraKnownMarketplaces['house-rules'];
  assert.equal(e.source.ref, 'v9.9.10');
  assert.equal(e.autoUpdate, true);
  assert.deepEqual(f.calls(), [ADD_V10, UPDATE_USER]);
});

test('#364 upgrade: with no settings entry it adds the marketplace at the tag and updates, at user scope', () => {
  const f = upgradeFixture();
  const plan = f.run([]);
  assert.equal(plan.code, 0, plan.err);
  assert.doesNotMatch(plan.out, /set extraKnownMarketplaces/);
  assert.deepEqual(f.calls(), []);
  const r = f.run(['--apply']);
  assert.equal(r.code, 0, r.err + r.out);
  assert.deepEqual(f.calls(), [ADD_V10, UPDATE_USER]);
  assert.deepEqual(f.bakFiles(), []);
  assert.equal(f.installedVersion(), '9.9.10');
});

test('#364 upgrade: an entry in a project settings file runs at project scope', () => {
  const repo = buildTargetRepo();
  const file = join(repo, '.claude', 'settings.json');
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8'), settingsFile: file, records: [{ scope: 'project', projectPath: repo, version: '9.9.8' }] });
  const r = f.run(['--apply', '--repo', repo]);
  assert.equal(r.code, 0, r.err + r.out);
  assert.ok(r.out.includes(`cd ${repo} && claude plugin marketplace add`), r.out);
  assert.deepEqual(f.calls(), [
    ['plugin', 'marketplace', 'add', `${UPGRADE_REPO}#v9.9.10`, '--scope', 'project'],
    ['plugin', 'update', 'house-rules@house-rules', '-s', 'project'],
  ]);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).extraKnownMarketplaces['house-rules'].source.ref, 'v9.9.10');
  // The commands run from the repo (this test process runs from elsewhere), so they act on its settings.
  assert.notEqual(realpathSync(process.cwd()), realpathSync(repo));
  assert.deepEqual(f.cwds(), [realpathSync(repo), realpathSync(repo)]);
  // settings.local.json is the local scope.
  const repo2 = buildTargetRepo();
  const f2 = upgradeFixture({ settings: pinnedEntry('v9.9.8'), settingsFile: join(repo2, '.claude', 'settings.local.json'), records: [{ scope: 'local', projectPath: repo2, version: '9.9.8' }] });
  const r2 = f2.run(['--apply', '--repo', repo2]);
  assert.equal(r2.code, 0, r2.err + r2.out);
  assert.equal(f2.calls()[0].at(-1), 'local');
});

test('#364 upgrade: two entries for the repo refuse and list them, with nothing run', () => {
  const repo = buildTargetRepo();
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8'), settingsFile: join(repo, '.claude', 'settings.json') });
  writeFileSync(join(f.cfg, 'settings.json'), JSON.stringify(pinnedEntry('v9.9.7')));
  const across = f.run(['--apply', '--repo', repo]);
  assert.equal(across.code, 2);
  assert.match(across.err, /more than one/);
  assert.ok(across.err.includes(join(f.cfg, 'settings.json')) && across.err.includes(join(repo, '.claude', 'settings.json')), across.err);
  const within = upgradeFixture({ settings: { extraKnownMarketplaces: {
    a: { source: { source: 'github', repo: UPGRADE_REPO, ref: 'v9.9.8' } },
    b: { source: { source: 'github', repo: UPGRADE_REPO, ref: 'v9.9.7' } },
  } } });
  const r = within.run(['--apply']);
  assert.equal(r.code, 2);
  assert.match(r.err, /more than one/);
  assert.deepEqual(within.calls(), []);
  assert.deepEqual(f.calls(), []);
});

test('#364 upgrade: a settings file that is not JSON exits 2 and is not written', () => {
  const f = upgradeFixture({ settings: '{ "extraKnownMarketplaces": ' });
  const r = f.run(['--apply']);
  assert.equal(r.code, 2);
  assert.match(r.err, /not valid JSON/);
  assert.equal(readFileSync(f.file, 'utf8'), '{ "extraKnownMarketplaces": ');
  assert.deepEqual(f.calls(), []);
  assert.deepEqual(f.bakFiles(), []);
});

test('#364 upgrade: a tag that is not a published release exits 2', () => {
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8') });
  for (const tag of ['v9.9.11', '9.9.6', 'nightly', '1.2']) {
    const r = f.run([tag, '--apply']);
    assert.equal(r.code, 2, tag);
    assert.match(r.err, /house upgrade/, tag);
  }
  assert.deepEqual(f.calls(), []);
  const bare = f.run(['9.9.9']);
  assert.equal(bare.code, 0, bare.err);
  assert.match(bare.out, /v9\.9\.8 -> v9\.9\.9/);
});

test('#364 upgrade: a target below the installed version is refused unless --allow-downgrade', () => {
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.9'), installed: '9.9.9' });
  const refused = f.run(['v9.9.7', '--apply']);
  assert.equal(refused.code, 2);
  assert.match(refused.err, /--allow-downgrade/);
  assert.deepEqual(f.calls(), []);
  const ok = f.run(['v9.9.7', '--apply', '--allow-downgrade']);
  assert.equal(ok.code, 0, ok.err + ok.out);
  assert.deepEqual(f.calls()[0], ['plugin', 'marketplace', 'add', `${UPGRADE_REPO}#v9.9.7`, '--scope', 'user']);
  assert.equal(f.installedVersion(), '9.9.7');
});

test('#364 upgrade: already at the target prints so and runs nothing', () => {
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.10'), installed: '9.9.10', knownRef: 'v9.9.10' });
  const before = readFileSync(f.file, 'utf8');
  const r = f.run(['--apply']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /already at v9\.9\.10/);
  assert.deepEqual(f.calls(), []);
  assert.equal(readFileSync(f.file, 'utf8'), before);
  assert.deepEqual(f.bakFiles(), []);
});

test('#364 upgrade: installed alone at the target is not "already": the settings ref and the marketplace record must agree too', () => {
  // Installed and settings at the target, marketplace record still on the old ref (a half-finished upgrade).
  const a = upgradeFixture({ settings: pinnedEntry('v9.9.10'), installed: '9.9.10', knownRef: 'v9.9.8' });
  const ra = a.run(['--apply']);
  assert.equal(ra.code, 0, ra.err + ra.out);
  assert.doesNotMatch(ra.out, /already at/);
  assert.deepEqual(a.calls(), [ADD_V10, UPDATE_USER]);
  // Installed and marketplace record at the target, settings ref on the old one.
  const b = upgradeFixture({ settings: pinnedEntry('v9.9.8'), installed: '9.9.10', knownRef: 'v9.9.10' });
  const rb = b.run(['--apply']);
  assert.equal(rb.code, 0, rb.err + rb.out);
  assert.doesNotMatch(rb.out, /already at/);
  assert.equal(b.settingsRef(), 'v9.9.10');
  assert.deepEqual(b.calls(), [ADD_V10, UPDATE_USER]);
});

test('#364 upgrade: an unreachable release list exits 1 and changes nothing', () => {
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8') });
  const before = readFileSync(f.file, 'utf8');
  const r = f.run(['--apply'], { HOUSE_RELEASES_FIXTURE: '', HOUSE_RELEASES_URL: 'http://127.0.0.1:1/' });
  assert.equal(r.code, 1);
  assert.match(r.err, /release list/);
  assert.match(r.err, /nothing changed/);
  assert.equal(readFileSync(f.file, 'utf8'), before);
  assert.deepEqual(f.calls(), []);
});

test('#364 upgrade: no claude on PATH exits 1 before any edit', () => {
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8'), stub: false });
  const before = readFileSync(f.file, 'utf8');
  const r = f.run(['--apply']);
  assert.equal(r.code, 1);
  assert.match(r.err, /claude not found on PATH; nothing changed/);
  assert.equal(readFileSync(f.file, 'utf8'), before);
  assert.deepEqual(f.bakFiles(), []);
  // The plan alone needs no claude.
  assert.equal(f.run([]).code, 0);
});

test('#364 upgrade: a failing update step stops, names the backup and the remaining command, and prints one rollback line', () => {
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8') });
  const r = f.run(['--apply'], { STUB_FAIL_UPDATE: '1' });
  assert.equal(r.code, 1);
  const real = realpathSync(f.file);
  const bak = join(dirname(real), f.bakFiles()[0]);
  assert.match(r.err, /step 3 failed: claude plugin update house-rules@house-rules -s user/);
  assert.ok(r.err.includes(bak), r.err);
  assert.match(r.err, /remaining:\n\s+claude plugin update house-rules@house-rules -s user/);
  const lines = r.err.split('\n');
  const at = lines.indexOf('rollback:');
  assert.ok(at >= 0, r.err);
  assert.match(lines[at + 1], /^  node \S+\/scripts\/house upgrade v9\.9\.8 --apply --allow-downgrade$/);
  assert.equal(lines.length, at + 2 + (lines.at(-1) === '' ? 1 : 0), 'the rollback is that one line');
  assert.doesNotMatch(r.err, /\bcp \S+\.bak|\brm \S/);
  assert.deepEqual(f.calls(), [ADD_V10, UPDATE_USER]);
});

test('#364 upgrade: the printed pinned rollback line works: it takes settings, marketplace and install back to the old tag', () => {
  // The entry pins v9.9.7 while v9.9.8 is installed: the rollback returns to what was running,
  // the installed version, not to the ref the entry named.
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.7'), knownRef: 'v9.9.7' });
  const failed = f.run(['--apply'], { STUB_FAIL_UPDATE: '1' });
  assert.equal(failed.code, 1);
  assert.equal(f.settingsRef(), 'v9.9.10');
  assert.equal(f.knownRefNow(), 'v9.9.10');
  assert.deepEqual(f.installedVersions(), ['9.9.8']);
  const lines = failed.err.split('\n');
  const cmd = lines[lines.indexOf('rollback:') + 1].trim().split(' ');
  assert.equal(cmd[0], 'node');
  assert.deepEqual(cmd.slice(2), ['upgrade', 'v9.9.8', '--apply', '--allow-downgrade']);
  assert.match(cmd[1], /\/scripts\/house$/);
  // Run it with the same stub config and no failure injected.
  const back = f.run(cmd.slice(3));
  assert.equal(back.code, 0, back.err + back.out);
  assert.doesNotMatch(back.out, /already at/);
  assert.equal(f.bakFiles().length, 2, 'the rerun keeps the first backup even inside the same second');
  assert.equal(f.settingsRef(), 'v9.9.8');
  assert.equal(f.knownRefNow(), 'v9.9.8');
  assert.deepEqual(f.installedVersions(), ['9.9.8']);
});

test('#364 upgrade: a retry that fails again still rolls back to the installed version, not forward', () => {
  // The first failed run leaves settings and the marketplace on the target while the old version
  // stays installed, so the retry reads a settings ref that already names the target.
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8') });
  assert.equal(f.run(['--apply'], { STUB_FAIL_UPDATE: '1' }).code, 1);
  assert.equal(f.settingsRef(), 'v9.9.10');
  const retry = f.run(['--apply'], { STUB_FAIL_UPDATE: '1' });
  assert.equal(retry.code, 1);
  const lines = retry.err.split('\n');
  assert.match(lines[lines.indexOf('rollback:') + 1], /^  node \S+\/scripts\/house upgrade v9\.9\.8 --apply --allow-downgrade$/);
});

test('#364 upgrade: a project-scope rollback line names the repo, and by-hand commands start with a cd', () => {
  const repo = buildTargetRepo();
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8'), settingsFile: join(repo, '.claude', 'settings.json'), records: [{ scope: 'project', projectPath: repo, version: '9.9.8' }] });
  const r = f.run(['--apply', '--repo', repo], { STUB_FAIL_UPDATE: '1' });
  assert.equal(r.code, 1);
  assert.ok(r.err.includes(`  cd ${repo} && claude plugin update house-rules@house-rules -s project`), r.err);
  assert.match(r.err, new RegExp(`upgrade v9\\.9\\.8 --apply --allow-downgrade --repo ${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n?$`));
});

test('#364 upgrade: an unpinned entry that fails prints the state, the backup and a pointer to the README, no generated commands', () => {
  const f = upgradeFixture({ settings: { extraKnownMarketplaces: { 'house-rules': { source: { source: 'github', repo: UPGRADE_REPO } } } } });
  const before = readFileSync(f.file, 'utf8');
  const r = f.run(['--apply', '--pin'], { STUB_FAIL_UPDATE: '1' });
  assert.equal(r.code, 1);
  const bak = join(dirname(realpathSync(f.file)), f.bakFiles()[0]);
  assert.equal(readFileSync(bak, 'utf8'), before);
  assert.match(r.err, /state now:\n  settings ref: v9\.9\.10; known_marketplaces\.json ref: v9\.9\.10; installed: 9\.9\.8\n/);
  assert.ok(r.err.includes(`  backup: ${bak}\n`), r.err);
  assert.match(r.err, /restore the backup and re-add the marketplace by hand; see README 'To move a pin'/);
  assert.doesNotMatch(r.err, /rollback:|\bcp \S|\brm \S|marketplace add 'dubbl-a\/house-rules'?( |$)/);
});

test('#364 upgrade: a branch ref is not a pin, so it needs --pin and its rollback is by hand', () => {
  const f = upgradeFixture({ settings: pinnedEntry('main') });
  const refused = f.run(['--apply']);
  assert.equal(refused.code, 2);
  assert.match(refused.err, /unpinned/);
  assert.deepEqual(f.calls(), []);
  const r = f.run(['--apply', '--pin'], { STUB_FAIL_UPDATE: '1' });
  assert.equal(r.code, 1);
  assert.match(r.err, /state now:/);
  assert.match(r.err, /see README 'To move a pin'/);
});

test('#364 upgrade: with no entry, user settings are backed up before the add and the failure prints state and backup', () => {
  const f = upgradeFixture({ settings: { theme: 'dark' } });
  const before = readFileSync(f.file, 'utf8');
  const r = f.run(['--apply'], { STUB_FAIL_UPDATE: '1' });
  assert.equal(r.code, 1);
  const bak = join(dirname(realpathSync(f.file)), f.bakFiles()[0]);
  assert.equal(readFileSync(bak, 'utf8'), before);
  assert.notEqual(readFileSync(f.file, 'utf8'), before, 'the add wrote an entry');
  assert.ok(r.err.includes(`  backup: ${bak}\n`), r.err);
  assert.match(r.err, /settings ref: v9\.9\.10; known_marketplaces\.json ref: v9\.9\.10; installed: 9\.9\.8/);
  assert.match(r.err, /see README 'To move a pin'/);
  assert.doesNotMatch(r.err, /\bcp \S|\brm \S/);
  // With no settings file at all, there is no backup to name, and the state line says so.
  const none = upgradeFixture();
  const r2 = none.run(['--apply'], { STUB_FAIL_UPDATE: '1' });
  assert.equal(r2.code, 1);
  assert.ok(r2.err.includes(`backup: none (${none.file} did not exist before)`), r2.err);
});

test('#364 upgrade: a symlinked settings file stays a link and its target takes the edit', () => {
  const f = upgradeFixture();
  const dotfiles = mkdtempSync(join(tmpdir(), 'house-upgrade-dots-'));
  CLEANUP_DIRS.push(dotfiles);
  const target = join(dotfiles, 'settings.json');
  writeFileSync(target, `${JSON.stringify(pinnedEntry('v9.9.8'), null, 2)}\n`);
  const before = readFileSync(target, 'utf8');
  symlinkSync(target, join(f.cfg, 'settings.json'));
  const r = f.run(['--apply']);
  assert.equal(r.code, 0, r.err + r.out);
  assert.equal(lstatSync(join(f.cfg, 'settings.json')).isSymbolicLink(), true);
  assert.equal(JSON.parse(readFileSync(target, 'utf8')).extraKnownMarketplaces['house-rules'].source.ref, 'v9.9.10');
  const baks = readdirSync(dotfiles).filter((n) => n.endsWith('.bak'));
  assert.equal(baks.length, 1);
  assert.equal(readFileSync(join(dotfiles, baks[0]), 'utf8'), before);
  assert.deepEqual(readdirSync(dotfiles).filter((n) => n.endsWith('.tmp')), []);
});

test('#364 upgrade: the installed record for the entry\'s scope decides the old version', () => {
  const repo = buildTargetRepo();
  const other = buildTargetRepo();
  // A user record at 9.9.9 and a project record for another repo at 9.9.9 sit beside this repo's at 9.9.7.
  const records = [
    { scope: 'user', version: '9.9.9' },
    { scope: 'project', projectPath: other, version: '9.9.9' },
    { scope: 'project', projectPath: repo, version: '9.9.7' },
  ];
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.7'), settingsFile: join(repo, '.claude', 'settings.json'), records });
  const r = f.run(['--repo', repo]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /v9\.9\.7 -> v9\.9\.10 \(project scope\)/);
  // Applying moves this repo's record only.
  const done = f.run(['--repo', repo, '--apply']);
  assert.equal(done.code, 0, done.err + done.out);
  assert.deepEqual(f.installedVersions(), ['9.9.9', '9.9.9', '9.9.10']);
});

test('#364 upgrade: no installed record for the entry\'s scope and repo is "not installed", exit 2, nothing run', () => {
  const repo = buildTargetRepo();
  const other = buildTargetRepo();
  const settingsFile = join(repo, '.claude', 'settings.json');
  for (const records of [
    [{ scope: 'project', projectPath: other, version: '9.9.8' }],
    [{ scope: 'project', version: '9.9.8' }],
    [{ scope: 'project', projectPath: join(repo, 'nowhere'), version: '9.9.8' }],
  ]) {
    const f = upgradeFixture({ settings: pinnedEntry('v9.9.7'), settingsFile, records });
    const r = f.run(['--repo', repo, '--apply']);
    assert.equal(r.code, 2, JSON.stringify(records));
    assert.match(r.err, /not installed at project scope/);
    assert.deepEqual(f.calls(), []);
  }
});

test('#386 upgrade: installed at one scope with the entry at another names both and exits 2', () => {
  const repo = buildTargetRepo();
  const settingsFile = join(repo, '.claude', 'settings.json');
  // Installed at user scope, entry in the repo's project settings.
  const a = upgradeFixture({ settings: pinnedEntry('v9.9.7'), settingsFile, records: [{ scope: 'user', version: '9.9.8' }] });
  const ra = a.run(['--repo', repo, '--apply']);
  assert.equal(ra.code, 2, ra.err);
  assert.match(ra.err, /installed at user scope, but the .* marketplace entry is in .*settings\.json \(project scope\); the two scopes disagree/);
  assert.doesNotMatch(ra.err, /is not installed/);
  assert.deepEqual(a.calls(), []);
  // The reverse: installed for this repo at project scope, entry in user settings.
  const repo2 = buildTargetRepo();
  const b = upgradeFixture({ settings: pinnedEntry('v9.9.7'), records: [{ scope: 'project', projectPath: repo2, version: '9.9.8' }] });
  const rb = b.run(['--repo', repo2, '--apply']);
  assert.equal(rb.code, 2, rb.err);
  assert.match(rb.err, /installed at project scope, but the .* marketplace entry is in .*settings\.json \(user scope\); the two scopes disagree/);
  assert.deepEqual(b.calls(), []);
});

test('#364 upgrade: a known_marketplaces ref that is not the target exits 1 with the manual fallback', () => {
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8') });
  const r = f.run(['--apply'], { STUB_KNOWN_REF: 'v9.9.8' });
  assert.equal(r.code, 1);
  assert.match(r.err, /known_marketplaces\.json/);
  assert.match(r.err, /v9\.9\.10/);
  assert.match(r.err, /claude plugin marketplace add 'dubbl-a\/house-rules#v9\.9\.10' --scope user/);
});

test('#364 upgrade: usage names the verb, and a stray flag or extra word is a usage error before any effect', () => {
  const { cliPath } = buildFixturePlugin();
  const bad = runCli(cliPath, ['nope']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /house upgrade \[<tag>\] \[--apply\] \[--pin\] \[--allow-downgrade\]/);
  const f = upgradeFixture({ settings: pinnedEntry('v9.9.8') });
  for (const args of [['--bogus'], ['v9.9.9', 'v9.9.10'], ['--repo']]) {
    const r = f.run([...args, '--apply']);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /usage: house upgrade/, args.join(' '));
  }
  const help = f.run(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.out, /usage: house upgrade/);
  assert.deepEqual(f.calls(), []);
});

// #167: --from-source re-renders every managed file from source, for the
// package's own checkout only. The fixture below is a repo that holds the
// fixture plugin at plugins/house, with the CLI run from that copy.
function buildPackageCheckout() {
  const { dir: pluginDir } = buildFixturePlugin();
  const repo = buildTargetRepo();
  cpSync(pluginDir, join(repo, 'plugins', 'house'), { recursive: true });
  return { repo, cliPath: join(repo, 'plugins', 'house', 'scripts', 'house') };
}

test('#167 render --from-source: refused outside the package checkout, exit 2, nothing written', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  runCli(cliPath, ['render', '--repo', repo, '--apply']);
  const ruleFile = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  const edited = `${readFileSync(ruleFile, 'utf8')}\nhand-edited line\n`;
  writeFileSync(ruleFile, edited);

  const r = runCli(cliPath, ['render', '--from-source', '--apply', '--repo', repo]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /--from-source/);
  assert.match(r.err, /node plugins\/house\/scripts\/house render --from-source --apply --repo \./);
  assert.equal(readFileSync(ruleFile, 'utf8'), edited, 'nothing was written');
});

test('#167 render --from-source: in a package checkout it rewrites a hand-edited rule and checker; dry-run writes nothing', () => {
  const { repo, cliPath } = buildPackageCheckout();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const ruleFile = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  const checkFile = join(repo, '.house', 'check.mjs');
  const ruleOriginal = readFileSync(ruleFile, 'utf8');
  const checkOriginal = readFileSync(checkFile, 'utf8');
  writeFileSync(ruleFile, `${ruleOriginal}\nhand-edited line\n`);
  writeFileSync(checkFile, `${checkOriginal}\n// hand edit\n`);
  assert.notEqual(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0, 'plain render refuses');

  const dry = runCli(cliPath, ['render', '--from-source', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.equal(readFileSync(ruleFile, 'utf8'), `${ruleOriginal}\nhand-edited line\n`, 'dry-run wrote nothing');
  assert.equal(readFileSync(checkFile, 'utf8'), `${checkOriginal}\n// hand edit\n`, 'dry-run wrote nothing');

  const applied = runCli(cliPath, ['render', '--from-source', '--apply', '--repo', repo]);
  assert.equal(applied.code, 0, applied.out + applied.err);
  assert.equal(readFileSync(ruleFile, 'utf8'), ruleOriginal);
  assert.equal(readFileSync(checkFile, 'utf8'), checkOriginal);
});

test('#167 render --from-source=<value> is rejected before anything is written', () => {
  const { repo, cliPath } = buildPackageCheckout();
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  const r = runCli(cliPath, ['render', '--from-source=1', '--apply', '--repo', repo]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /--from-source takes no value/);
  assert.equal(existsSync(join(repo, '.house', 'lock.json')), false, 'nothing was rendered');
});

// #406: render never writes through a symlinked managed destination, or into a
// directory that resolves outside the repo, with or without forcing. Each case
// puts the file render would overwrite in a temp dir outside the repo and
// asserts it is byte-identical afterwards.
function symlinkedAlpha({ fromSource = false } = {}) {
  let cliPath;
  let repo;
  let pluginDir;
  if (fromSource) {
    ({ repo, cliPath } = buildPackageCheckout());
    pluginDir = join(repo, 'plugins', 'house');
  } else {
    ({ cliPath, dir: pluginDir } = buildFixturePlugin());
    repo = buildTargetRepo();
  }
  runCli(cliPath, ['init', '--repo', repo, '--apply']);
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const outside = mkdtempSync(join(tmpdir(), 'house-outside-'));
  CLEANUP_DIRS.push(outside);
  const ruleFile = join(repo, '.claude', 'rules', 'house', 'alpha.md');
  return { cliPath, repo, pluginDir, outside, ruleFile };
}

function gainALine(pluginDir) {
  const src = join(pluginDir, 'modules', 'alpha', 'rules', 'alpha.md');
  writeFileSync(src, `${readFileSync(src, 'utf8')}\nA line the source gained.\n`);
}

test('#406 render --force-managed: a symlinked managed file is refused and the file it points at is untouched', () => {
  const { cliPath, repo, outside, ruleFile } = symlinkedAlpha();
  const target = join(outside, 'target.md');
  writeFileSync(target, 'precious, not a rule\n');
  rmSync(ruleFile);
  symlinkSync(target, ruleFile);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply', '--force-managed', '.claude/rules/house/alpha.md']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/alpha\.md\s+\(a symlink/m);
  assert.equal(readFileSync(target, 'utf8'), 'precious, not a rule\n');
  assert.ok(lstatSync(ruleFile).isSymbolicLink(), 'the link itself is left for the owner to deal with');
});

test('#406 render --from-source: a symlinked managed file is refused and the file it points at is untouched', () => {
  const { cliPath, repo, outside, ruleFile } = symlinkedAlpha({ fromSource: true });
  const target = join(outside, 'target.md');
  writeFileSync(target, 'precious, not a rule\n');
  rmSync(ruleFile);
  symlinkSync(target, ruleFile);
  const r = runCli(cliPath, ['render', '--from-source', '--apply', '--repo', repo]);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/alpha\.md\s+\(a symlink/m);
  assert.equal(readFileSync(target, 'utf8'), 'precious, not a rule\n');
});

test('#406 render --apply: a symlink to a clean copy of the body is not written through when the source moves on', () => {
  const { cliPath, repo, pluginDir, outside, ruleFile } = symlinkedAlpha();
  const target = join(outside, 'target.md');
  const body = readFileSync(ruleFile, 'utf8');
  writeFileSync(target, body);
  rmSync(ruleFile);
  symlinkSync(target, ruleFile);
  gainALine(pluginDir);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/alpha\.md\s+\(a symlink/m);
  assert.equal(readFileSync(target, 'utf8'), body, 'the plain apply did not write through the link');
});

test('#406 render --apply: a dangling symlink at a managed file is refused, and creates nothing at its target', () => {
  const { cliPath, repo, outside, ruleFile } = symlinkedAlpha();
  const target = join(outside, 'not-yet.md');
  rmSync(ruleFile);
  symlinkSync(target, ruleFile);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/alpha\.md\s+\(a symlink/m);
  assert.equal(existsSync(target), false);
});

test('#406 render --apply: a managed directory symlinked outside the repo is refused and the files in it are untouched', () => {
  const { cliPath, repo, pluginDir, outside } = symlinkedAlpha();
  const dir = join(repo, '.claude', 'rules', 'house');
  const moved = join(outside, 'house');
  cpSync(dir, moved, { recursive: true });
  rmSync(dir, { recursive: true });
  symlinkSync(moved, dir);
  const before = readFileSync(join(moved, 'alpha.md'), 'utf8');
  gainALine(pluginDir);
  for (const extra of [[], ['--force-managed', '.claude/rules/house/alpha.md']]) {
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply', ...extra]);
    assert.equal(r.code, 1, r.out + r.err);
    assert.match(r.out, /^REFUSE\s+\.claude\/rules\/house\/alpha\.md\s+\(reached through a path that resolves outside this repo/m);
    assert.equal(readFileSync(join(moved, 'alpha.md'), 'utf8'), before, extra.join(' '));
  }
});

test('#406 render --apply: a symlinked directory that stays inside the repo is still written', () => {
  const { cliPath, repo, pluginDir, ruleFile } = symlinkedAlpha();
  const dir = join(repo, '.claude', 'rules', 'house');
  const moved = join(repo, 'vendored-rules');
  cpSync(dir, moved, { recursive: true });
  rmSync(dir, { recursive: true });
  symlinkSync(moved, dir);
  gainALine(pluginDir);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(readFileSync(ruleFile, 'utf8'), /A line the source gained\./);
});

// ── ADR 0019: the committed SessionStart entry that arms the floor ───────
//
// A cloud session installs no plugin a repo declares, so the github module renders one
// house-owned SessionStart entry into the committed .claude/settings.json that
// runs the vendored scripts/house/arm-git-hooks.sh. House knows its entry only
// by the exact command string; every other key and hook is the adopter's and
// stays byte for byte.

const ARM_COMMAND = 'bash "$CLAUDE_PROJECT_DIR/scripts/house/arm-git-hooks.sh" --repo "$CLAUDE_PROJECT_DIR"';
const ARM_HOOK_LINES = (pad) => [
  `${pad}{`,
  `${pad}  "hooks": [`,
  `${pad}    {`,
  `${pad}      "type": "command",`,
  `${pad}      "command": ${JSON.stringify(ARM_COMMAND)},`,
  `${pad}      "timeout": 10`,
  `${pad}    }`,
  `${pad}  ]`,
  `${pad}}`,
];
// Issue #163: render also writes the one permissions.ask rule that makes Claude
// Code ask before `house uninstall --apply`, so every file it renders holds it.
const ASK_RULE = 'Bash(*house uninstall*--apply*)';
const ASK_RULE_LINES = ['    "ask": [', `      ${JSON.stringify(ASK_RULE)}`, '    ]'];
const ARM_ONLY_SETTINGS = ['{', '  "permissions": {', ...ASK_RULE_LINES, '  },', '  "hooks": {', '    "SessionStart": [', ...ARM_HOOK_LINES('      '), '    ]', '  }', '}', ''].join('\n');

// The adopter's own settings: other keys, a foreign SessionStart entry (one
// whose command differs from house's only by a missing --repo), and another
// event's hooks. In the repo's normal 2-space form, so the only diff render
// may make is the entry itself.
const FOREIGN_GROUP_LINES = [
  '      {',
  '        "matcher": "startup",',
  '        "hooks": [',
  '          {',
  '            "type": "command",',
  '            "command": "bash \\"$CLAUDE_PROJECT_DIR/scripts/house/arm-git-hooks.sh\\""',
  '          }',
  '        ]',
  '      }',
];
const ADOPTER_SETTINGS_PERMS = ['{', '  "permissions": {', '    "allow": ['];
const ADOPTER_SETTINGS_HOOKS = ['  },', '  "hooks": {', '    "SessionStart": ['];
const ADOPTER_SETTINGS_HEAD = [...ADOPTER_SETTINGS_PERMS, '      "Bash(npm test)"', '    ]', ...ADOPTER_SETTINGS_HOOKS];
const ADOPTER_SETTINGS_HEAD_RULED = [...ADOPTER_SETTINGS_PERMS, '      "Bash(npm test)"', '    ],', ...ASK_RULE_LINES, ...ADOPTER_SETTINGS_HOOKS];
const ADOPTER_SETTINGS_TAIL = [
  '    ],',
  '    "PostToolUse": [',
  '      {',
  '        "matcher": "Edit",',
  '        "hooks": [',
  '          {',
  '            "type": "command",',
  '            "command": "npm run lint"',
  '          }',
  '        ]',
  '      }',
  '    ]',
  '  },',
  '  "env": {',
  '    "FOO": "1"',
  '  }',
  '}',
  '',
];
const ADOPTER_SETTINGS = [...ADOPTER_SETTINGS_HEAD, ...FOREIGN_GROUP_LINES, ...ADOPTER_SETTINGS_TAIL].join('\n');
// What render makes of it: the entry appended, the rule added beside the adopter's allow list.
const ADOPTER_SETTINGS_ARMED = [
  ...ADOPTER_SETTINGS_HEAD_RULED, ...FOREIGN_GROUP_LINES.slice(0, -1), '      },', ...ARM_HOOK_LINES('      '), ...ADOPTER_SETTINGS_TAIL,
].join('\n');
// With cloudArming off the entry goes and the rule stays.
const ADOPTER_SETTINGS_RULED = [...ADOPTER_SETTINGS_HEAD_RULED, ...FOREIGN_GROUP_LINES, ...ADOPTER_SETTINGS_TAIL].join('\n');

/** The floor fixture, with the github module also vendoring the real arming script and declaring cloudArming. */
function buildCloudArmingFixture() {
  const fx = buildFloorFixture();
  const mjPath = join(fx.dir, 'modules', 'github', 'module.json');
  const mj = JSON.parse(readFileSync(mjPath, 'utf8'));
  mj.files.push({ src: 'files/arm-git-hooks.sh', dest: 'scripts/house/arm-git-hooks.sh' });
  mj.configSlots.push({ name: 'cloudArming', default: true });
  writeFileSync(mjPath, `${JSON.stringify(mj, null, 2)}\n`);
  copyFileSync(REAL_ARM_SCRIPT, join(fx.dir, 'modules', 'github', 'files', 'arm-git-hooks.sh'));
  chmodSync(join(fx.dir, 'modules', 'github', 'files', 'arm-git-hooks.sh'), 0o755);
  return fx;
}

function settingsPath(repo) { return join(repo, '.claude', 'settings.json'); }

function setGithubConfig(repo, patch, enabled = true) {
  const data = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  data.modules.github = { ...data.modules.github, enabled, config: { ...data.modules.github.config, ...patch } };
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(data, null, 2)}\n`);
}

test('ADR 0019 render: an absent .claude/settings.json is planned on a dry run, then created holding the entry and the ask rule, and the script is vendored executable', () => {
  const { cliPath } = buildCloudArmingFixture();
  const repo = buildFloorRepo();
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /^create-hook\s+\.claude\/settings\.json\s+\(/m);
  assert.match(dry.out, /^add-rule\s+\.claude\/settings\.json\s+\(.*permissions\.ask rule.*accidental run/m, 'the rule is named on its own line');
  assert.equal(existsSync(settingsPath(repo)), false, 'a dry run writes nothing');
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ARM_ONLY_SETTINGS);
  const script = join(repo, 'scripts', 'house', 'arm-git-hooks.sh');
  assert.equal(readFileSync(script, 'utf8'), readFileSync(REAL_ARM_SCRIPT, 'utf8'));
  assert.ok(modeOf(script) & 0o100, 'the vendored script is executable');
});

test('ADR 0019 render: an adopter settings file gains only the entry, every other key and hook byte for byte, and a second render changes nothing', () => {
  const { cliPath } = buildCloudArmingFixture();
  const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': ADOPTER_SETTINGS });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ADOPTER_SETTINGS_ARMED);
  commitAll(repo, 'rendered');
  const dry = runCli(cliPath, ['render', '--repo', repo, '--json']);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.equal(JSON.parse(dry.out).settingsEntry, null, 'a second render plans no settings change');
  const again = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(again.code, 0, again.out + again.err);
  assert.doesNotMatch(again.out, /settings\.json/);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ADOPTER_SETTINGS_ARMED);
});

test('ADR 0019 render: cloudArming false removes only house\'s entry, keeping the adopter\'s file and a foreign hook that shared its group', () => {
  const { cliPath } = buildCloudArmingFixture();
  const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': ADOPTER_SETTINGS });
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  setGithubConfig(repo, { cloudArming: false });
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.match(dry.out, /^remove-hook\s+\.claude\/settings\.json\s+\(/m);
  assert.doesNotMatch(dry.out, /-rule\s+\.claude\/settings\.json/, 'the rule is not touched by cloudArming');
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ADOPTER_SETTINGS_ARMED, 'a dry run writes nothing');
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ADOPTER_SETTINGS_RULED);

  // House's hook beside a foreign one in the same group: only house's goes,
  // and the group stays because it is not empty.
  const shared = { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }, { type: 'command', command: ARM_COMMAND, timeout: 10 }] }] } };
  writeFileSync(settingsPath(repo), `${JSON.stringify(shared, null, 2)}\n`);
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath(repo), 'utf8')), { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] }, permissions: { ask: [ASK_RULE] } });
});

test('ADR 0019 render: a settings file that is not a JSON object is left untouched with a warning naming it', () => {
  const { cliPath } = buildCloudArmingFixture();
  for (const body of ['{ "permissions": { ', '[1, 2]\n']) {
    const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': body });
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, /^warning: \.claude\/settings\.json .*not written/m);
    assert.equal(readFileSync(settingsPath(repo), 'utf8'), body);
  }
});

test('ADR 0019 render: turning the github module off removes house\'s entry but not its ask rule, which render writes with the module off too', () => {
  const { cliPath } = buildCloudArmingFixture();
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ARM_ONLY_SETTINGS);
  commitAll(repo, 'rendered');
  setGithubConfig(repo, {}, false);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), stringifyJson({ permissions: { ask: [ASK_RULE] } }));
  assert.equal(existsSync(join(repo, 'scripts', 'house', 'arm-git-hooks.sh')), false, 'the vendored script goes with its module');
});

test('ADR 0019 uninstall --apply: house\'s SessionStart entry goes with the script it runs, and the adopter\'s settings stay byte for byte', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env, { '.claude/settings.json': ADOPTER_SETTINGS });
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ADOPTER_SETTINGS_ARMED);
  const dry = runCli(cliPath, ['uninstall', '--repo', repo], env);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /^remove-hook\s+\.claude\/settings\.json\s+\(/m);
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(existsSync(join(repo, 'scripts', 'house', 'arm-git-hooks.sh')), false);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ADOPTER_SETTINGS);
});

test('ADR 0019 uninstall --apply: a settings file it cannot read is refused, so the script is not deleted from under the entry', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const broken = `${readFileSync(settingsPath(repo), 'utf8')},`;
  writeFileSync(settingsPath(repo), broken);
  commitAll(repo, 'break the settings');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/settings\.json\s+\(.*not valid JSON/m);
  assert.ok(existsSync(join(repo, 'scripts', 'house', 'arm-git-hooks.sh')), 'nothing was deleted');
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), broken);
});

// ── #163: the permissions.ask rule that makes Claude Code ask before `house uninstall --apply` ──
//
// Auto mode runs an uninstall unprompted unless an explicit ask rule says
// otherwise, and a plugin cannot ship permission rules, so render writes one
// into the repo's own settings, in the same file and apply as the arm entry.

const askOf = (repo) => JSON.parse(readFileSync(settingsPath(repo), 'utf8')).permissions.ask;

test('#163 render: the ask rule is written with cloudArming off and with the module off, named on its own line, and a second render changes nothing', () => {
  const { cliPath } = buildCloudArmingFixture();
  const cases = { 'cloudArming false': { patch: { cloudArming: false } }, 'module off': { patch: {}, enabled: false } };
  for (const [name, c] of Object.entries(cases)) {
    const repo = buildFloorRepo({ 'README.md': '# hi\n' });
    setGithubConfig(repo, c.patch, c.enabled !== false);
    const dry = runCli(cliPath, ['render', '--repo', repo]);
    assert.equal(dry.code, 0, `${name}: ${dry.out}${dry.err}`);
    assert.match(dry.out, /^(create|add)-rule\s+\.claude\/settings\.json\s+\(.*permissions\.ask rule.*accidental run.*no boundary.*another argument order does not match/m, `${name}: ${dry.out}`);
    assert.equal(existsSync(settingsPath(repo)), false, `${name}: a dry run writes nothing`);
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 0, `${name}: ${r.out}${r.err}`);
    assert.deepEqual(askOf(repo), [ASK_RULE], name);
    commitAll(repo, 'rendered');
    const body = readFileSync(settingsPath(repo), 'utf8');
    assert.equal(JSON.parse(runCli(cliPath, ['render', '--repo', repo, '--json']).out).settingsEntry, null, `${name}: a second render plans nothing`);
    assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
    assert.equal(readFileSync(settingsPath(repo), 'utf8'), body, `${name}: a second render changes nothing`);
  }
  // With the module off no hook is written, so the file holds the rule alone.
  const off = buildFloorRepo({ 'README.md': '# hi\n' });
  setGithubConfig(off, {}, false);
  assert.equal(runCli(cliPath, ['render', '--repo', off, '--apply']).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath(off), 'utf8')), { permissions: { ask: [ASK_RULE] } });
});

test('#163 render: an adopter\'s own ask, allow and deny entries stay, the rule joins the end of ask once, and a near miss is not house\'s', () => {
  const { cliPath } = buildCloudArmingFixture();
  const mine = { permissions: { allow: ['Bash(npm test)'], ask: ['Bash(git push*)'], deny: ['Bash(rm -rf *)'] }, env: { FOO: '1' } };
  const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': stringifyJson(mine) });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  const after = JSON.parse(readFileSync(settingsPath(repo), 'utf8'));
  assert.deepEqual(after.permissions, { allow: ['Bash(npm test)'], ask: ['Bash(git push*)', ASK_RULE], deny: ['Bash(rm -rf *)'] });
  assert.deepEqual(after.env, { FOO: '1' });
  commitAll(repo, 'rendered');
  const again = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(again.code, 0, again.out + again.err);
  assert.deepEqual(askOf(repo), ['Bash(git push*)', ASK_RULE], 'a second render adds no second copy');
  const near = 'Bash(*house uninstall*)';
  writeFileSync(settingsPath(repo), stringifyJson({ permissions: { ask: [near] } }));
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.deepEqual(askOf(repo), [near, ASK_RULE]);
});

test('#163 render: a settings file not in the 2-space form, or with a mistyped permissions or ask, is not given the rule, and the warning names the rule to add by hand', () => {
  const { cliPath } = buildCloudArmingFixture();
  const four = `${JSON.stringify({ permissions: { allow: ['Bash(npm test)'] } }, null, 4)}\n`;
  const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': four });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), four, 'the file is untouched');
  assert.match(r.out, /^warning: \.claude\/settings\.json is not in the 2-space JSON form.*permissions\.ask rule Bash\(\*house uninstall\*--apply\*\).*add "Bash\(\*house uninstall\*--apply\*\)" to the "permissions"\."ask" array by hand/m);
  for (const [name, permissions, what] of [['permissions a string', 'allow everything', '"permissions" value that is not an object'], ['ask an object', { ask: { a: 1 } }, '"permissions.ask" value that is not an array']]) {
    const bad = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': stringifyJson({ permissions }) });
    const b = runCli(cliPath, ['render', '--repo', bad, '--apply']);
    assert.equal(b.code, 0, `${name}: ${b.out}${b.err}`);
    assert.ok(b.out.split('\n').some((l) => l.startsWith('warning: .claude/settings.json has a ') && l.includes(what) && l.includes('permissions.ask rule')), `${name}: ${b.out}`);
    assert.deepEqual(JSON.parse(readFileSync(settingsPath(bad), 'utf8')).permissions, permissions, `${name}: the adopter's value is untouched`);
  }
});

test('#163 uninstall --apply: only house\'s ask rule is taken out, the adopter\'s other ask entries stay, and ask and permissions go only when emptied by it', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const mine = { permissions: { allow: ['Bash(npm test)'], ask: ['Bash(git push*)'] } };
  const repo = uninstallRepo(cliPath, env, { '.claude/settings.json': stringifyJson(mine) });
  assert.deepEqual(askOf(repo), ['Bash(git push*)', ASK_RULE]);
  const dry = runCli(cliPath, ['uninstall', '--repo', repo], env);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /^remove-rule\s+\.claude\/settings\.json\s+\(.*permissions\.ask rule/m);
  assert.deepEqual(askOf(repo), ['Bash(git push*)', ASK_RULE], 'a dry run writes nothing');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  const after = JSON.parse(readFileSync(settingsPath(repo), 'utf8'));
  assert.deepEqual(after.permissions, mine.permissions, 'the adopter\'s file is back as it was');
  assert.equal(after.hooks, undefined, 'the entry went with the script');

  // Ask holds the rule alone: ask goes, permissions stays for the allow list. Both empty: both go.
  for (const [body, want] of [[{ permissions: { allow: ['Bash(npm test)'], ask: [ASK_RULE] } }, { permissions: { allow: ['Bash(npm test)'] } }], [{ permissions: { ask: [ASK_RULE] } }, {}]]) {
    const again = uninstallRepo(cliPath, env);
    writeFileSync(settingsPath(again), stringifyJson(body));
    commitAll(again, 'ask only');
    assert.equal(runCli(cliPath, ['uninstall', '--repo', again, '--apply'], env).code, 0);
    assert.deepEqual(JSON.parse(readFileSync(settingsPath(again), 'utf8')), want, JSON.stringify(body));
  }
});

test('#163 uninstall --apply: a read-only settings file holding only the rule is noted and skipped, and the uninstall goes ahead', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const body = stringifyJson({ permissions: { ask: [ASK_RULE] } });
  writeFileSync(settingsPath(repo), body);
  commitAll(repo, 'rule only');
  chmodSync(settingsPath(repo), 0o444);
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.doesNotMatch(r.out, /^REFUSE\s+\.claude\/settings\.json/m);
  assert.match(r.out, /^ {2}\.claude\/settings\.json cannot be written.*rule.*by hand/m, r.out);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), body, 'the read-only file is left alone');
  assert.equal(existsSync(join(repo, 'scripts', 'house', 'arm-git-hooks.sh')), false, 'the rest of the uninstall ran');
});

test('#163 uninstall --apply: a settings file that is not valid JSON and names the rule is told to drop it by hand, not to re-render', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const broken = `{ "permissions": { "ask": [${JSON.stringify(ASK_RULE)}] },`;
  writeFileSync(settingsPath(repo), broken);
  commitAll(repo, 'break the settings');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  const note = r.out.split('\n').find((l) => l.includes('is not valid JSON') && l.includes('permissions.ask rule'));
  assert.ok(note, r.out);
  assert.match(note, /remove "Bash\(\*house uninstall\*--apply\*\)" from the "permissions"\."ask" array by hand/);
  assert.doesNotMatch(note, /house render --apply/, 'render would add the rule back');
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), broken);
});

test('#163 uninstall --apply: a settings file holding the rule in a non-canonical layout is noted, not refused, and nothing is rewritten', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env, { '.claude/settings.json': stringifyJson({ env: { FOO: '1' } }) });
  const four = `${JSON.stringify({ permissions: { ask: [ASK_RULE] } }, null, 4)}\n`;
  writeFileSync(settingsPath(repo), four);
  commitAll(repo, 'reindent the settings');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), four);
  assert.match(r.out, /^ {2}\.claude\/settings\.json is not in the 2-space JSON form.*remove "Bash\(\*house uninstall\*--apply\*\)" from the "permissions"\."ask" array by hand/m);
});

// ── #516: an unwritable settings file, and disable's dry run ─────────────

// Mode bits do not stop root, so these cannot fail there.
const NOT_ROOT = { skip: process.getuid && process.getuid() === 0 ? 'running as root: chmod does not block it' : false };

test('#516 render --apply: a read-only settings file is warned about before the plan is written, not thrown on after it', NOT_ROOT, (t) => {
  const { cliPath } = buildCloudArmingFixture();
  const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': ADOPTER_SETTINGS });
  chmodSync(settingsPath(repo), 0o444);
  t.after(() => chmodSync(settingsPath(repo), 0o644));
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.doesNotMatch(dry.out, /^(add|create)-(hook|rule)\s+\.claude\/settings\.json/m, 'the dry run does not promise a write apply cannot make');
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^warning: \.claude\/settings\.json cannot be written.*SessionStart entry.*chmod u\+w \.claude\/settings\.json.*house render --apply/m, r.out);
  assert.match(r.out, /^warning: \.claude\/settings\.json cannot be written.*permissions\.ask rule/m, r.out);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ADOPTER_SETTINGS, 'the read-only file is left alone');
  assert.equal(existsSync(join(repo, 'scripts', 'house', 'arm-git-hooks.sh')), true, 'the rest of the render ran');
});

test('#516 render --apply: a settings file it cannot read is warned about, with the github module off too', NOT_ROOT, (t) => {
  const { cliPath } = buildCloudArmingFixture();
  const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': ADOPTER_SETTINGS });
  setGithubConfig(repo, {}, false);
  chmodSync(settingsPath(repo), 0o000);
  t.after(() => chmodSync(settingsPath(repo), 0o644));
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^warning: \.claude\/settings\.json cannot be read.*permissions\.ask rule.*chmod u\+rw \.claude\/settings\.json/m, r.out);
});

test('#516 uninstall: a settings file it cannot read is refused when the entry would go, and does not crash the plan', NOT_ROOT, (t) => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  chmodSync(settingsPath(repo), 0o000);
  t.after(() => chmodSync(settingsPath(repo), 0o644));
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/settings\.json\s+\(.*cannot be read/m, r.out);
  assert.ok(existsSync(join(repo, 'scripts', 'house', 'arm-git-hooks.sh')), 'nothing was deleted');
});

test('#516 uninstall: an unreadable settings file that may hold the rule is noted with a by-hand removal, not silently skipped', NOT_ROOT, (t) => {
  const { cliPath } = buildFloorFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  assert.deepEqual(askOf(repo), [ASK_RULE], 'the floor fixture renders the rule and no arming entry');
  chmodSync(settingsPath(repo), 0o000);
  t.after(() => chmodSync(settingsPath(repo), 0o644));
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  const note = r.out.split('\n').find((l) => l.includes('.claude/settings.json cannot be read') && l.includes('permissions.ask rule'));
  assert.ok(note, r.out);
  assert.match(note, /remove "Bash\(\*house uninstall\*--apply\*\)" from the "permissions"\."ask" array by hand/);
  assert.doesNotMatch(note, /house render --apply/, 'render would add the rule back');
  chmodSync(settingsPath(repo), 0o644);
  assert.deepEqual(askOf(repo), [ASK_RULE], 'the rule is still there, as the note says');
});

test('#516 render --apply: a missing settings file in a directory it cannot write is warned about, not thrown on', NOT_ROOT, (t) => {
  const { cliPath } = buildCloudArmingFixture();
  const repo = buildFloorRepo();
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  commitAll(repo, 'rendered');
  rmSync(settingsPath(repo));
  const dir = join(repo, '.claude');
  chmodSync(dir, 0o555);
  t.after(() => chmodSync(dir, 0o755));
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.doesNotMatch(dry.out, /^(add|create)-(hook|rule)\s+\.claude\/settings\.json/m, 'the dry run does not promise a create apply cannot make');
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^warning: \.claude\/settings\.json cannot be written.*\.claude is not writable.*chmod u\+w \.claude.*house render --apply/m, r.out);
  assert.equal(existsSync(settingsPath(repo)), false);
});

test('#516 disable --apply: the settings change is printed once, by the render it runs', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env, { '.claude/settings.json': ADOPTER_SETTINGS });
  const r = runCli(cliPath, ['disable', 'github', '--why', 'a test', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.out.match(/^remove-hook\s+\.claude\/settings\.json/gm).length, 1, r.out);
});

test('#516 disable: the dry run lists the settings change --apply makes', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env, { '.claude/settings.json': ADOPTER_SETTINGS });
  const dry = runCli(cliPath, ['disable', 'github', '--why', 'a test', '--repo', repo], env);
  assert.equal(dry.code, 0, dry.out + dry.err);
  assert.match(dry.out, /^remove-hook\s+\.claude\/settings\.json\s+\(removes house's SessionStart entry only/m, dry.out);
  assert.doesNotMatch(dry.out, /-rule\s+\.claude\/settings\.json/, 'the rule is already there, so there is nothing to say about it');
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ADOPTER_SETTINGS_ARMED, 'a dry run writes nothing');
  const r = runCli(cliPath, ['disable', 'github', '--why', 'a test', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), ADOPTER_SETTINGS_RULED, 'apply made the change the dry run named');
});

// ── #479: edge cases of the ADR 0019 entry ───────────────────────────────

const ARM_HOOK = { type: 'command', command: ARM_COMMAND, timeout: 10 };
const stringifyJson = (obj) => `${JSON.stringify(obj, null, 2)}\n`;

test('#479 render: a settings file not in the 2-space form is left untouched, with a warning naming the file and the entry to add by hand', () => {
  const { cliPath } = buildCloudArmingFixture();
  const base = { permissions: { allow: ['Bash(npm test)'] } };
  const variants = {
    'four-space indent': `${JSON.stringify(base, null, 4)}\n`,
    'CRLF line endings': stringifyJson(base).replace(/\n/g, '\r\n'),
    'a number form a round trip changes': '{\n  "ratio": 1.0\n}\n',
    'duplicate keys a round trip drops': '{\n  "a": 1,\n  "a": 2\n}\n',
  };
  for (const [name, body] of Object.entries(variants)) {
    const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': body });
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 0, `${name}: ${r.out}${r.err}`);
    assert.equal(readFileSync(settingsPath(repo), 'utf8'), body, `${name}: the file is untouched`);
    assert.match(r.out, /^warning: \.claude\/settings\.json is not in the 2-space JSON form.*append this group to the "hooks"\."SessionStart" array by hand.*arm-git-hooks\.sh/m, name);
    assert.doesNotMatch(r.out, /keys and values stay/, name);
  }
});

test('#479 render: the by-hand add instruction, followed literally, arms the file (render then finds the entry and warns of nothing)', () => {
  const { cliPath } = buildCloudArmingFixture();
  const bases = [
    { env: { FOO: '1' } },
    { hooks: { SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'echo hi' }] }] } },
  ];
  for (const base of bases) {
    const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': `${JSON.stringify(base, null, 4)}\n` });
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 0, r.out + r.err);
    const line = r.out.split('\n').find((l) => /^warning: \.claude\/settings\.json is not in the 2-space/.test(l));
    assert.ok(line, r.out);
    assert.match(line, /append this group to the "hooks"\."SessionStart" array/);
    const group = JSON.parse(line.slice(line.lastIndexOf(': ') + 2));
    const edited = JSON.parse(JSON.stringify(base));
    edited.hooks = edited.hooks || {};
    edited.hooks.SessionStart = [...(edited.hooks.SessionStart || []), group];
    edited.permissions = { ask: [ASK_RULE] };
    writeFileSync(settingsPath(repo), stringifyJson(edited));
    const after = runCli(cliPath, ['render', '--repo', repo, '--json']);
    assert.equal(JSON.parse(after.out).settingsEntry, null, JSON.stringify(base));
    const text = runCli(cliPath, ['render', '--repo', repo]);
    assert.doesNotMatch(text.out, /warning: \.claude\/settings\.json/, JSON.stringify(base));
  }
});

test('#479 render: a refused scripts/house/arm-git-hooks.sh leaves a settings file holding the entry alone, while cloudArming false still removes it', () => {
  const { cliPath } = buildCloudArmingFixture();
  const body = stringifyJson({ hooks: { SessionStart: [{ hooks: [ARM_HOOK] }] } });
  const repo = buildFloorRepo({ 'README.md': '# hi\n', 'scripts/house/arm-git-hooks.sh': '#!/bin/sh\necho mine\n', '.claude/settings.json': body });
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.doesNotMatch(dry.out, /-hook\s+\.claude\/settings\.json/, dry.out);
  assert.doesNotMatch(dry.out, /by hand: /, dry.out);
  assert.match(dry.out, /^warning: scripts\/house\/arm-git-hooks\.sh is not a file house manages.*see its REFUSE line/m, dry.out);
  assert.equal(JSON.parse(runCli(cliPath, ['render', '--repo', repo, '--json']).out).settingsEntry.action, null, 'the entry is left as it is; only the rule is planned');
  setGithubConfig(repo, { cloudArming: false });
  const off = runCli(cliPath, ['render', '--repo', repo]);
  assert.match(off.out, /^remove-hook\s+\.claude\/settings\.json/m, 'the adopter\'s explicit off still plans the removal');
});

test('#479 render: a canonical file still gains the entry, and a 4-space file with no entry to remove is left alone, warned of the rule only', () => {
  const { cliPath } = buildCloudArmingFixture();
  const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': stringifyJson({ env: { FOO: '1' } }) });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath(repo), 'utf8')).hooks.SessionStart, [{ hooks: [ARM_HOOK] }]);
  assert.doesNotMatch(r.out, /warning: \.claude\/settings\.json/);
  commitAll(repo, 'armed');
  setGithubConfig(repo, { cloudArming: false });
  const four = `${JSON.stringify({ env: { FOO: '1' } }, null, 4)}\n`;
  writeFileSync(settingsPath(repo), four);
  const off = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(off.code, 0, off.out + off.err);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), four);
  assert.doesNotMatch(off.out, /SessionStart/, 'nothing is said of an entry that is not there');
  assert.match(off.out, /^warning: \.claude\/settings\.json is not in the 2-space JSON form.*the rule/m, 'the rule still wants a place');
});

test('#479 render: a 4-space file that holds house\'s entry is not rewritten when cloudArming turns off, and the warning names the entry to remove', () => {
  const { cliPath } = buildCloudArmingFixture();
  const body = `${JSON.stringify({ hooks: { SessionStart: [{ hooks: [ARM_HOOK] }] } }, null, 4)}\n`;
  const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': body });
  setGithubConfig(repo, { cloudArming: false });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), body);
  assert.match(r.out, /^warning: \.claude\/settings\.json is not in the 2-space JSON form.*remove this hook from "hooks"\."SessionStart" by hand/m);
});

test('#479 uninstall --apply: a settings file in a non-canonical layout holding the entry is refused, so the script is not deleted from under it', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const four = `${JSON.stringify(JSON.parse(readFileSync(settingsPath(repo), 'utf8')), null, 4)}\n`;
  writeFileSync(settingsPath(repo), four);
  commitAll(repo, 'reindent the settings');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^REFUSE\s+\.claude\/settings\.json\s+\(.*2-space JSON form/m);
  assert.ok(existsSync(join(repo, 'scripts', 'house', 'arm-git-hooks.sh')), 'nothing was deleted');
  assert.equal(readFileSync(settingsPath(repo), 'utf8'), four);
});

test('#479 render: an unmanaged scripts/house/arm-git-hooks.sh gets no entry, and the warning says why', () => {
  const { cliPath } = buildCloudArmingFixture();
  const repo = buildFloorRepo({ 'README.md': '# hi\n', 'scripts/house/arm-git-hooks.sh': '#!/bin/sh\necho mine\n' });
  const dry = runCli(cliPath, ['render', '--repo', repo]);
  assert.doesNotMatch(dry.out, /-hook\s+\.claude\/settings\.json/, dry.out);
  assert.match(dry.out, /^warning: scripts\/house\/arm-git-hooks\.sh is not a file house manages here.*SessionStart entry.*not written/m, dry.out);
  const json = JSON.parse(runCli(cliPath, ['render', '--repo', repo, '--json']).out);
  assert.equal(json.settingsEntry.action, null, 'no entry is planned; only the rule is');
  const forced = runCli(cliPath, ['render', '--repo', repo, '--force-managed', 'scripts/house/arm-git-hooks.sh']);
  assert.match(forced.out, /^create-hook\s+\.claude\/settings\.json/m, 'a file house now manages gets its entry');
});

test('#479 uninstall --apply: a settings file that is not a regular file is refused, so the script is not deleted from under a possible entry', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  for (const shape of ['directory', 'symlink to a directory', 'symlink to a file']) {
    const repo = uninstallRepo(cliPath, env);
    const file = settingsPath(repo);
    const target = join(repo, 'elsewhere');
    if (shape === 'directory') { rmSync(file); mkdirSync(file); }
    else if (shape === 'symlink to a directory') { rmSync(file); mkdirSync(target); symlinkSync(target, file); }
    else { renameSync(file, target); symlinkSync(target, file); }
    const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
    assert.equal(r.code, 1, `${shape}: ${r.out}${r.err}`);
    assert.match(r.out, /^REFUSE\s+\.claude\/settings\.json\s+\(/m, shape);
    assert.ok(existsSync(join(repo, 'scripts', 'house', 'arm-git-hooks.sh')), `${shape}: nothing was deleted`);
  }
});

test('#479 render: house\'s command in a matcher-scoped SessionStart group does not count as present, so the unscoped entry is added', () => {
  const { cliPath } = buildCloudArmingFixture();
  const scoped = { matcher: 'resume', hooks: [ARM_HOOK] };
  const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': stringifyJson({ hooks: { SessionStart: [scoped] } }) });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath(repo), 'utf8')).hooks.SessionStart, [scoped, { hooks: [ARM_HOOK] }]);
  commitAll(repo, 'armed');
  const again = runCli(cliPath, ['render', '--repo', repo, '--json']);
  assert.equal(JSON.parse(again.out).settingsEntry, null, 'a second render adds nothing');
});

test('#479 render: an unscoped group (no matcher, an empty one, or "*") counts as present (negative control)', () => {
  const { cliPath } = buildCloudArmingFixture();
  for (const group of [{ hooks: [ARM_HOOK] }, { matcher: '', hooks: [ARM_HOOK] }, { matcher: '*', hooks: [ARM_HOOK] }]) {
    const body = stringifyJson({ hooks: { SessionStart: [group] }, permissions: { ask: [ASK_RULE] } });
    const repo = buildFloorRepo({ 'README.md': '# hi\n', '.claude/settings.json': body });
    const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(readFileSync(settingsPath(repo), 'utf8'), body, JSON.stringify(group));
  }
});

test('#479 uninstall --apply: house\'s command is removed from a matcher-scoped group too, so no entry is left naming the deleted script', () => {
  const { cliPath } = buildCloudArmingFixture();
  const env = isolatedGitEnv();
  const repo = uninstallRepo(cliPath, env);
  const mine = { type: 'command', command: 'echo mine' };
  writeFileSync(settingsPath(repo), stringifyJson({ hooks: { SessionStart: [{ matcher: 'resume', hooks: [mine, ARM_HOOK] }] } }));
  commitAll(repo, 'scope the entry');
  const r = runCli(cliPath, ['uninstall', '--repo', repo, '--apply'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath(repo), 'utf8')), { hooks: { SessionStart: [{ matcher: 'resume', hooks: [mine] }] } });
});

test('#729 render keeps a brace glob that matches a tracked file and drops one that matches nothing', () => {
  const fx = buildFixturePlugin();
  writeTree(fx.dir, {
    'modules/dbx/module.json': `${JSON.stringify({ name: 'dbx', default: 'off', rules: ['rules/dbx.md'], files: [], configSlots: ['dbGlobs'], defaultPaths: ['$dbGlobs'] }, null, 2)}\n`,
    'modules/dbx/rules/dbx.md': BETA_BODY,
  });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', 'app/db/x.sql': 'select 1;\n', 'app/db/y.css': 'a {}\n' });
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} }, dbx: { enabled: true, config: { dbGlobs: ['app/**/*.{sql,prisma}', 'app/**/*.{ts,tsx}', 'app/db/[x-z].css'] } } } });
  const r = runCli(fx.cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  const paths = readFileSync(join(repo, '.claude/rules/house/dbx.md'), 'utf8').split('---')[1].trim().split('\n').slice(1).map((l) => JSON.parse(l.slice(4)));
  assert.deepEqual(paths, ['app/**/*.{sql,prisma}', 'app/db/[x-z].css'], 'the sql brace glob and the bracket class match tracked files; the ts/tsx brace glob matches none');
  assert.match(r.out + r.err, /dropped 1 paths: glob\(s\) matching nothing here \(app\/\*\*\/\*\.\{ts,tsx\}\)/);
});

// ── the always-loaded rule list (ADR 0021) ──────────────────────────────
//
// A path-scoped rule loads only once a matching file is read, so render also
// writes one file with no `paths:` that names every rendered rule by heading.

const RULES_LIST = '.claude/rules/house/all-rules.md';
const RULES_LIST_ALPHA_BETA = [
  '<!-- house-managed v9.9.9 generated=rules-list DO NOT EDIT: house render writes this list from the rule files beside it; "rulesList": false in house.json turns it off -->',
  'Each line is a rule this repo follows. The full text is in `.claude/rules/house/`.',
  '',
  '### alpha.md',
  '- Do the thing',
  '',
  '### beta.md',
  '- Detect the thing',
  '',
].join('\n');

test('ADR 0021 render: all-rules.md lists the headings of exactly the rules rendered, by file, and stays out of the index and the AGENTS.md block', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, targets: ['claude-code', 'codex'], modules: { alpha: { enabled: true, config: {} }, beta: { enabled: true, config: { slot: ['src/**'] } } } });
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /create\s+\.claude\/rules\/house\/all-rules\.md/);
  assert.equal(readFileSync(join(repo, RULES_LIST), 'utf8'), RULES_LIST_ALPHA_BETA, 'no frontmatter, one group per rule file, "Don\'t" left out');
  const entry = JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8')).files.find((e) => e.path === RULES_LIST);
  assert.equal(entry && entry.kind, 'rules-list', 'the lock records what the file is, which is what the checker exempts');
  assert.doesNotMatch(readFileSync(join(repo, '.house', 'INDEX.md'), 'utf8'), /all-rules/);
  assert.doesNotMatch(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), /all-rules/);

  // A module turned off leaves the list with it.
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, targets: ['claude-code', 'codex'], modules: { alpha: { enabled: true, config: {} }, beta: { enabled: false, config: {} } } });
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.doesNotMatch(readFileSync(join(repo, RULES_LIST), 'utf8'), /beta|Detect the thing/);
});

test('ADR 0021 render: "rulesList": false writes no list, and turning it off removes the one rendered', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  const on = { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} } } };
  writeHouseJson(repo, { ...on, rulesList: false });
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.ok(!existsSync(join(repo, RULES_LIST)), 'off: not written');
  assert.ok(!JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8')).files.some((e) => e.path === RULES_LIST), 'off: not in the lock');

  writeHouseJson(repo, on);
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  assert.ok(existsSync(join(repo, RULES_LIST)), 'absent key: on');
  commitAll(repo, 'list on');

  writeHouseJson(repo, { ...on, rulesList: false });
  const off = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(off.code, 0, off.out + off.err);
  assert.ok(!existsSync(join(repo, RULES_LIST)), 'off again: swept');
  assert.match(off.out, /Removed[^\n]*\n(?: {2}\S+\n)* {2}\.claude\/rules\/house\/all-rules\.md/);
});

test('ADR 0021 disable: turning off the last rule-bearing module removes the list with the rules', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} }, beta: { enabled: false, config: {} } } });
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  commitAll(repo, 'adopt');
  assert.ok(existsSync(join(repo, RULES_LIST)));
  const r = runCli(cliPath, ['disable', 'alpha', '--repo', repo, '--apply', '--why', 'fixture']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(!existsSync(join(repo, RULES_LIST)), 'no rule left to list, so no list');
  assert.ok(!JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8')).files.some((e) => e.path === RULES_LIST));
});

test('ADR 0021 render: a repo file of its own at the list path is refused as the repo\'s, with "rulesList": false as a way out', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', [RULES_LIST]: '# Our own list\n' });
  const on = { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} } } };
  writeHouseJson(repo, on);
  const r = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /REFUSE\s+\.claude\/rules\/house\/all-rules\.md/);
  assert.match(r.out, /this repo already has its own file at \.claude\/rules\/house\/all-rules\.md/);
  assert.match(r.out, /"rulesList": false/);
  assert.doesNotMatch(r.out, /no longer matches its managed source/, 'the file was never managed');
  assert.equal(readFileSync(join(repo, RULES_LIST), 'utf8'), '# Our own list\n');

  writeHouseJson(repo, { ...on, rulesList: false });
  const off = runCli(cliPath, ['render', '--repo', repo, '--apply']);
  assert.equal(off.code, 0, off.out + off.err);
  assert.equal(readFileSync(join(repo, RULES_LIST), 'utf8'), '# Our own list\n', 'the repo\'s file is left alone');
});

// ADR 0030: where root CLAUDE.md imports AGENTS.md, Claude Code loads the
// block's headings, so the list holds only the names the block leaves out.
const RULES_LIST_UNLISTED = [
  '<!-- house-managed v9.9.9 generated=rules-list DO NOT EDIT: house render writes this list from the rule files beside it; "rulesList": false in house.json turns it off -->',
  'Each line is a rule this repo follows that `AGENTS.md` does not list; that file names the rest. The full text is in `.claude/rules/house/`.',
  '',
  '### claude-code.md',
  '- Keep the thing local',
  '',
].join('\n');
const WRAPPER = '# Repo\n\n@AGENTS.md\n';

// The alpha/beta fixture plus a claude-code module, the one the block omits,
// and a repo that targets codex with `claudeMd` as its root file (null: none).
function importingRepo(claudeMd = WRAPPER, targets = ['claude-code', 'codex']) {
  const fx = buildFixturePlugin();
  writeTree(fx.dir, {
    'modules/claude-code/module.json': `${JSON.stringify({ name: 'claude-code', default: 'off', rules: ['rules/claude-code.md'], files: [], configSlots: [], defaultPaths: ['src/**'] }, null, 2)}\n`,
    'modules/claude-code/rules/claude-code.md': '# Claude Code rules\n\n## Keep the thing local\nAnchor: none (because fixture)\n\nBody text.\n',
  });
  const repo = buildTargetRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'scripts/b.mjs': '//b\n', ...(claudeMd === null ? {} : { 'CLAUDE.md': claudeMd }) });
  const modules = { alpha: { enabled: true, config: {} }, beta: { enabled: true, config: { slot: ['src/**'] } }, 'claude-code': { enabled: true, config: {} } };
  const house = { ...BASE_HOUSE_JSON, ...(targets ? { targets } : {}), modules };
  writeHouseJson(repo, house);
  const render = () => {
    const r = runCli(fx.cliPath, ['render', '--repo', repo, '--apply']);
    assert.equal(r.code, 0, r.out + r.err);
    return r;
  };
  return { repo, house, render };
}
const listText = (repo) => readFileSync(join(repo, RULES_LIST), 'utf8');
const headingCounts = (repo) => {
  const text = [RULES_LIST, 'AGENTS.md'].filter((f) => existsSync(join(repo, f))).map((f) => readFileSync(join(repo, f), 'utf8')).join('\n');
  return ['Do the thing', 'Detect the thing', 'Keep the thing local'].map((h) => text.split('\n').filter((l) => l === `- ${h}`).length);
};

test('ADR 0030 render: with the import and the block, the list holds only the names the block leaves out, each name is in one file once, and a second render changes nothing', () => {
  const { repo, render } = importingRepo();
  assert.ok(!existsSync(join(repo, 'AGENTS.md')), 'the block is created by this same render');
  render();
  assert.equal(listText(repo), RULES_LIST_UNLISTED);
  assert.deepEqual(headingCounts(repo), [1, 1, 1]);
  commitAll(repo, 'adopt');
  render();
  assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }), '');
});

test('ADR 0030 render: without the import, or without the block, the list is the full one', () => {
  const full = (name) => `### ${name}.md`;
  for (const [claudeMd, targets] of [
    [null, ['claude-code', 'codex']],
    ['# Repo\n\nSee AGENTS.md.\n', ['claude-code', 'codex']],
    ['# Repo\n\nWrite `@AGENTS.md` here.\n\n```\n@AGENTS.md\n```\n', ['claude-code', 'codex']],
    [WRAPPER, null],
  ]) {
    const { repo, render } = importingRepo(claudeMd, targets);
    render();
    const list = listText(repo);
    for (const m of ['alpha', 'beta', 'claude-code']) assert.ok(list.includes(full(m)), `${JSON.stringify([claudeMd, targets])}: ${m} missing from\n${list}`);
    assert.equal(list.split('\n')[1], 'Each line is a rule this repo follows. The full text is in `.claude/rules/house/`.');
  }
});

test('ADR 0030 render: removing the import brings the full list back', () => {
  const { repo, render } = importingRepo();
  render();
  writeFileSync(join(repo, 'CLAUDE.md'), '# Repo\n');
  commitAll(repo, 'drop the import');
  render();
  assert.match(listText(repo), /### alpha\.md\n- Do the thing\n\n### beta\.md\n- Detect the thing\n\n### claude-code\.md/);
});

test('ADR 0030 render: with the import and the block but no claude-code module, there is no list and the old one is removed', () => {
  const { repo, house, render } = importingRepo('# Repo\n');
  render();
  assert.ok(existsSync(join(repo, RULES_LIST)));
  writeFileSync(join(repo, 'CLAUDE.md'), WRAPPER);
  writeHouseJson(repo, { ...house, modules: { ...house.modules, 'claude-code': { enabled: false, config: {} } } });
  render();
  assert.ok(!existsSync(join(repo, RULES_LIST)), 'nothing left to list');
  assert.ok(!JSON.parse(readFileSync(join(repo, '.house', 'lock.json'), 'utf8')).files.some((e) => e.path === RULES_LIST));
  assert.deepEqual(headingCounts(repo), [1, 1, 0]);
});

test('ADR 0021 doctor: a lock entry whose kind was edited to "rules-list" still counts as a vendored rule', () => {
  const { cliPath } = buildFixturePlugin();
  const repo = buildTargetRepo();
  writeHouseJson(repo, { ...BASE_HOUSE_JSON, modules: { alpha: { enabled: true, config: {} } } });
  assert.equal(runCli(cliPath, ['render', '--repo', repo, '--apply']).code, 0);
  const lockPath = join(repo, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  for (const e of lock.files) if (e.path === '.claude/rules/house/alpha.md') e.kind = 'rules-list';
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  const j = JSON.parse(runCli(cliPath, ['doctor', '--repo', repo, '--json']).out);
  assert.equal(j.ruleLoadProbe.vendoredTotal, 1, 'alpha.md stays counted; only the list path is the list');
});
