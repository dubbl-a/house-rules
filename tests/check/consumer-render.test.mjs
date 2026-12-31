import '../tmp-sandbox.mjs';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = join(ROOT, 'plugins/house/scripts/house');
// #58: `house render --apply` now ARMS the git-hook floor in whatever repo it
// renders into (core.hooksPath -> <repo>/.githooks), which is the point of the
// floor and is exercised for real against real git in tests/githooks/run.sh.
// These fixtures are about render's OUTPUT, and several of them commit on
// `main` after rendering, which the floor then correctly refuses. Pointing
// every git call in this file at an empty hooks directory keeps it testing
// render rather than re-testing the guards.
const NO_HOOKS_DIR = mkdtempSync(join(tmpdir(), 'house-no-hooks-'));
const git = (cwd, ...a) => execFileSync('git', ['-c', `core.hooksPath=${NO_HOOKS_DIR}`, ...a], { cwd, stdio: 'pipe' });
const house = (repo, ...a) => execFileSync('node', [CLI, ...a, '--repo', repo], { stdio: 'pipe' });

function fixtureRepo(files) {
  const d = mkdtempSync(join(tmpdir(), 'house-consumer-'));
  git(d, 'init', '-q'); git(d, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  git(d, 'config', 'user.email', 't@t'); git(d, 'config', 'user.name', 't');
  for (const [p, c] of Object.entries(files)) { mkdirSync(join(d, dirname(p)), { recursive: true }); writeFileSync(join(d, p), c); }
  git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', 'init');
  return d;
}

// PR 3 parity control: buildProposedManifest now writes {} for a slot instead
// of its declared default, so this proves a repo whose house.json leaves a
// slot out checks and renders identically to the same repo with that slot
// spelled out at the value house init used to write there.
//
// The four scalars/objects below are an ANSWER KEY, not a live read of the
// CLI: they are exactly the SCALAR_SLOT_DEFAULTS/OBJECT_SLOT_DEFAULTS table
// in plugins/house/scripts/house as it stood at commit dcab836 (the last
// commit before this PR), i.e. what a repo's house.json already has on disk
// from the OLD init behavior. Hardcoding them here, rather than importing or
// reading plugins/house/scripts/house's own table at run time, is the point:
// this test compares the new {} against that frozen historical answer, not
// against the code under test, so a future change to the CLI's defaults (or
// to check.mjs's own fallback constants) cannot silently move both sides of
// the comparison at once and hide a real drift. If either default value ever
// changes, update this table by hand to match what pre-existing adopters'
// house.json files actually contain, not what the CLI computes today.
const MODULES_DIR = join(ROOT, 'plugins/house/modules');
const NAMED_SLOT_DEFAULTS = { scanArchive: false, maxCoLoadLines: 400, actionsBudgetMinutes: 2000, lengthLimits: {} };

function declaredConfig(moduleName) {
  const json = JSON.parse(readFileSync(join(MODULES_DIR, moduleName, 'module.json'), 'utf8'));
  const out = {};
  for (const s of json.configSlots || []) {
    if (typeof s === 'string') {
      out[s] = Object.prototype.hasOwnProperty.call(NAMED_SLOT_DEFAULTS, s)
        ? JSON.parse(JSON.stringify(NAMED_SLOT_DEFAULTS[s]))
        : [];
    } else if (s && typeof s === 'object' && typeof s.name === 'string') {
      out[s.name] = JSON.parse(JSON.stringify(s.default));
    }
  }
  return out;
}

function readHouseJson(repo) { return JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8')); }

// Rewrites every module's config in place (keeping enabled flags, version,
// ratchet, everything else house.json already carries) and commits, so a
// later render sees a real, tracked change rather than an uncommitted edit.
function setEveryModuleConfig(repo, configFor) {
  const hj = readHouseJson(repo);
  for (const name of Object.keys(hj.modules)) hj.modules[name].config = configFor(name);
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'rewrite module configs');
}

function readFiles(repo, paths) {
  const out = {};
  for (const p of paths) out[p] = existsSync(join(repo, p)) ? readFileSync(join(repo, p), 'utf8') : null;
  return out;
}

// A repo-authored rule file (not a house one) with a `paths:` frontmatter and
// exactly `lines` body lines, per countLinesExcludingFrontmatter's counting
// (one line per trailing newline in the body). Used to make the coload
// family's 400-line ceiling load-bearing in the parity fixture below: the
// family sums every `.claude/rules/**/*.md` file's line count per tracked
// path it governs, house-vendored or not.
function ruleFixture(paths, lines) {
  return `---\npaths:\n${paths.map((p) => `  - ${p}`).join('\n')}\n---\n${'line\n'.repeat(lines)}`;
}

// The vendored checker exits non-zero on a finding (execFileSync would throw
// mid-test), and the parity test below deliberately provokes a coload
// finding and a minutes warning on both sides to make those defaults
// load-bearing, so it needs stdout regardless of exit code.
function runCheck(repo) {
  const res = spawnSync('node', [join(repo, '.house/check.mjs'), '--repo', repo], { encoding: 'utf8' });
  return res.stdout || '';
}

// The anti-false-negative control the package-repo dogfood lacked: a freshly
// rendered consumer must pass its own vendored checker with zero findings.
test('a freshly rendered consumer repo passes .house/check.mjs with zero findings', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x","scripts":{"test":"node --test","check:docs":"node .house/check.mjs --only=drift,todo","check:house":"node .house/check.mjs"}}',
    'README.md': '# X\n', 'CLAUDE.md': '# X\n',
    'scripts/a.mjs': 'export const a = 1;\n', 'tests/a.test.mjs': "import 'node:test';\n",
    'src/index.mjs': 'export default 1;\n', 'db/schema.sql': 'create table t();\n',
    '.github/workflows/x.yml': 'name: x\non: workflow_dispatch\npermissions:\n  contents: read\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: [{run: "true"}]\n',
    'docs/note.md': '# note\n', 'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n',
  });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  git(repo, 'add', '-A');
  assert.ok(existsSync(join(repo, '.house/check.mjs')), 'render wrote .house/check.mjs');
  assert.ok(readdirSync(join(repo, '.claude/rules/house')).length > 0, 'render vendored at least one rule');
  // #18 negative control for scaffold gating: github is default-on here, so
  // both one-time github scaffolds land.
  assert.ok(existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), 'github enabled: PR template scaffolded');
  assert.ok(existsSync(join(repo, '.github/workflows/pr-checks.yml')), 'github enabled: pr-checks scaffolded');
  // #32: and the third, which this repo qualifies for because it has a
  // package.json. Asserted here as well as in its own test below so a
  // dependabot.yml that landed but reddened the gate cannot pass unnoticed.
  assert.ok(existsSync(join(repo, '.github/dependabot.yml')), 'github enabled + package.json: dependabot scaffolded');
  // exit 0 = no findings (warnings allowed). execFileSync throws on non-zero.
  const out = execFileSync('node', [join(repo, '.house/check.mjs'), '--repo', repo], { encoding: 'utf8' });
  assert.match(out, /Summary: 0 finding/, `expected zero findings, got:\n${out}`);
});

// #181: a managed rule names the package's own surface (`GIT_DIR`) and a
// sibling module's vendored file (deployment's scripts/house/deploy-guards.mjs)
// that no adopter can act on; neither may print as drift in a synced adopter.
test('#181: a freshly synced adopter prints no drift warning for a house-managed rule file', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x","scripts":{"test":"node --test","check:house":"node .house/check.mjs"}}',
    'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a = 1;\n',
    'tests/a.test.mjs': "import 'node:test';\n", 'src/index.mjs': 'export default 1;\n',
    'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n',
  });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  git(repo, 'add', '-A');
  const out = runCheck(repo);
  assert.doesNotMatch(out, /== drift ==/, `expected no drift section, got:\n${out}`);
  assert.doesNotMatch(out, /unreferenced script/, `a fresh default render must not trip #178:\n${out}`);
});

test('render into a repo with an existing CLAUDE.md writes a sidecar, never overwrites', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'CLAUDE.md': '# ORIGINAL\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply'); house(repo, 'render', '--apply');
  assert.equal(readFileSync(join(repo, 'CLAUDE.md'), 'utf8'), '# ORIGINAL\n', 'existing CLAUDE.md untouched');
  assert.ok(existsSync(join(repo, 'CLAUDE.md.house-skeleton')), 'skeleton written as sidecar');
});

// #13: docs.md matched README.md at any depth and engineering.md matched src/**
// via HARDCODED module.json defaultPaths, so a consumer could not scope them to
// resolve a co-load. Those load-bearing paths are now behind config slots
// ($docFiles, $codeRoots) whose DEFAULT is the historical literals, so an
// unchanged repo renders identically but a consumer can narrow them.
test('#13: a house.json slot override narrows what the docs rule vendors; the default keeps the full set', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x"}',
    'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'CHANGELOG.md': '# c\n',
    'docs/note.md': '# note\n', 'scripts/a.mjs': 'export const a=1;\n',
  });
  house(repo, 'init', '--apply');

  // init writes {} for docFiles (it is not probe-derived), so the module's
  // own declared default governs until the operator sets the slot.
  const hjInit = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  assert.ok(!('docFiles' in hjInit.modules.docs.config), 'init does not freeze docFiles at its current default');

  // Default render: render spreads the module's declared default under the
  // (empty) adopter config, so the docs rule still governs the full literal set.
  house(repo, 'render', '--apply');
  const full = readFileSync(join(repo, '.claude/rules/house/docs.md'), 'utf8');
  assert.match(full, /^ {2}- "CLAUDE\.md"$/m);
  assert.match(full, /^ {2}- "docs\/\*\*"$/m);

  // Narrow docFiles to README.md only, then re-render.
  const hj = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  hj.modules.docs.config.docFiles = ['README.md'];
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'narrow docFiles');
  house(repo, 'render', '--apply');
  const narrowed = readFileSync(join(repo, '.claude/rules/house/docs.md'), 'utf8');
  assert.match(narrowed, /^ {2}- "README\.md"$/m);
  assert.doesNotMatch(narrowed, /^ {2}- "CLAUDE\.md"$/m);
  assert.doesNotMatch(narrowed, /^ {2}- "docs\/\*\*"$/m);
});

// #18: render wrote the github scaffolds (PR template, pr-checks.yml) even when
// the github module was disabled; repo-e (no CI, direct-to-main) had to
// delete them by hand. The scaffolds are owned by the github module, so a
// disabled github module must not produce them. The CLAUDE.md skeleton is the
// docs module's and still lands.
function disableGithub(repo) {
  const hj = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  hj.modules.github = { enabled: false, config: hj.modules.github ? hj.modules.github.config : {} };
  hj.deviations = [{ kind: 'disabled-module', module: 'github', what: 'no CI or PR flow here', why: 'fixture', decided: '2026-08-25' }];
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'disable github');
}

test('#18: github disabled -> render writes no .github/ scaffold; the CLAUDE.md skeleton still lands', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  disableGithub(repo);
  const out = house(repo, 'render', '--apply').toString();
  assert.ok(!existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), 'github disabled: no PR template');
  assert.ok(!existsSync(join(repo, '.github/workflows/pr-checks.yml')), 'github disabled: no pr-checks.yml');
  assert.ok(!existsSync(join(repo, '.github/dependabot.yml')), 'github disabled: no dependabot.yml either');
  assert.ok(existsSync(join(repo, 'CLAUDE.md.house-skeleton')), 'docs skeleton still written');
  // Never silent: a repo on branchPolicy "pr" with github off has just lost
  // its CI step, and the note is how it learns that.
  const notes = out.split('\n').filter((l) => /github module is disabled/.test(l));
  assert.equal(notes.length, 1, `expected exactly one note, got:\n${out}`);
  assert.match(notes[0], /PULL_REQUEST_TEMPLATE\.md/);
  assert.match(notes[0], /pr-checks\.yml/);
  assert.match(notes[0], /dependabot\.yml/);
  assert.match(notes[0], /not written/);
});

test('#18: github disabled with pre-existing scaffolds leaves them byte-identical and prints one note', () => {
  const mine = 'name: mine\non: workflow_dispatch\n';
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n', '.github/workflows/pr-checks.yml': mine });
  house(repo, 'init', '--apply');
  disableGithub(repo);
  const out = house(repo, 'render', '--apply').toString();
  assert.equal(readFileSync(join(repo, '.github/workflows/pr-checks.yml'), 'utf8'), mine, 'existing scaffold untouched');
  assert.ok(!existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), 'the missing scaffold is not written either');
  const notes = out.split('\n').filter((l) => /github module is disabled/.test(l));
  assert.equal(notes.length, 1, `expected exactly one note, got:\n${out}`);
  assert.match(notes[0], /pr-checks\.yml/);
});

// #32: the dependabot.yml template shipped in the handbook manifest with
// nothing wiring it, so no consumer ever received it. It is a github-module
// scaffold like the other two, with one extra condition: the template
// hardcodes `package-ecosystem: npm`, so it must not land in a repo with no
// package.json.
const templateBody = (name) => readFileSync(join(ROOT, 'plugins/house/templates', name), 'utf8');

test('#32: a fresh render scaffolds .github/dependabot.yml byte-identical to the template', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  const out = house(repo, 'render', '--apply').toString();
  const landed = join(repo, '.github/dependabot.yml');
  assert.ok(existsSync(landed), `dependabot.yml scaffolded:\n${out}`);
  assert.equal(readFileSync(landed, 'utf8'), templateBody('dependabot.yml'), 'vendored verbatim from the template');
  assert.match(out, /Scaffolded[^]*dependabot\.yml/, 'and announced like any other one-time scaffold');
  assert.ok(scaffoldTemplates(repo).includes('dependabot.yml'), 'the lock records that it was offered');
});

test('#101: a fresh render scaffolds .worktreeinclude from the template and leaves an edited copy alone', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  const out = house(repo, 'render', '--apply').toString();
  const landed = join(repo, '.worktreeinclude');
  assert.ok(existsSync(landed), `.worktreeinclude scaffolded:\n${out}`);
  const body = readFileSync(landed, 'utf8');
  assert.equal(body, templateBody('.worktreeinclude'), 'vendored verbatim from the template');
  assert.match(body, /^#/m, 'the template explains itself in a comment line');
  assert.ok(scaffoldTemplates(repo).includes('.worktreeinclude'), 'the lock records that it was offered');
  writeFileSync(landed, '.env.local\n');
  house(repo, 'render', '--apply');
  assert.equal(readFileSync(landed, 'utf8'), '.env.local\n', 'an adopter edit survives a second render');
});

test('#32: a repo with no package.json gets no dependabot.yml, and still gets the other github scaffolds', () => {
  // No package.json anywhere: the npm ecosystem block in the template would
  // be unresolvable, so the row's `when` keeps it out.
  const repo = fixtureRepo({ 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  const out = house(repo, 'render', '--apply').toString();
  assert.ok(!existsSync(join(repo, '.github/dependabot.yml')), `no package.json: no dependabot.yml:\n${out}`);
  assert.doesNotMatch(out, /dependabot\.yml/, 'and it is not announced as scaffolded');
  // Negative control: the gate is the missing package.json, not a broken
  // github scaffold path, so the module's other scaffolds still land.
  assert.ok(existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), 'the PR template still lands');
  assert.ok(existsSync(join(repo, '.github/workflows/pr-checks.yml')), 'and so does pr-checks.yml');
  assert.deepEqual(scaffoldTemplates(repo), ['.worktreeinclude', 'CLAUDE.md.skeleton', 'PULL_REQUEST_TEMPLATE.md', 'pr-checks.yml', 'pre-commit.d/20-secrets', 'pre-commit.d/25-secret-content'],
    'an inapplicable scaffold is not recorded either, so adding a package.json later still delivers it');
});

// #19: #13 put docs' and engineering's load-bearing paths behind slots but
// left github, claude-code, database, and testing on hardcoded literals, so a
// co-load involving those modules stayed unresolvable from house.json. Every
// literal now sits behind a slot whose DEFAULT is the historical set: an
// untouched repo renders exactly what it did before, and a consumer can narrow.
test('#19: every module literal path sits behind a slot defaulting to the historical set, and each narrows', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n',
    '.github/workflows/x.yml': 'name: x\n', '.githooks/pre-commit': '#!/bin/sh\n', '.env.example': 'A=1\n',
    '.claude/settings.json': '{}\n', 'tests/a.test.mjs': '// a\n', 'test/b.test.mjs': '// b\n',
    'db/schema.sql': '-- s\n', 'migrations/001.sql': '-- m\n', 'src/lib/db/x.mjs': '// x\n', 'scripts/db-seed.mjs': '// seed\n',
  });
  house(repo, 'init', '--apply');
  const hj = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  // init writes {} for every one of these slots: none is probe-derived, so
  // none is frozen at today's default. `database` still detects on from the
  // probe (a boolean, unrelated to its config's contents).
  assert.deepEqual(hj.modules.github.config, {});
  assert.deepEqual(hj.modules['claude-code'].config, {});
  assert.equal(hj.modules.database.enabled, true, 'db/ exists, so database detects on');
  assert.deepEqual(hj.modules.database.config, {});
  assert.deepEqual(hj.modules.testing.config, {});

  house(repo, 'render', '--apply');
  // Assert on the rendered `paths:` frontmatter only; a rule's prose may name
  // any of these paths in passing (github.md mentions `.env.example`). Render
  // spreads each module's declared slot default under the (empty) config, so
  // the historical literal set still governs on an untouched repo.
  const vendored = (f) => readFileSync(join(repo, '.claude/rules/house', f), 'utf8').split('\n---\n')[0];
  assert.match(vendored('github.md'), /^ {2}- "\.githooks\/\*\*"$/m);
  assert.match(vendored('github.md'), /^ {2}- "\.env\.example"$/m);
  assert.match(vendored('claude-code.md'), /^ {2}- "CLAUDE\.md"$/m);
  assert.match(vendored('database.md'), /^ {2}- "migrations\/\*\*"$/m);
  assert.match(vendored('testing.md'), /^ {2}- "\*\*\/test\/\*\*"$/m);

  hj.modules.github.config.githubGlobs = ['.github/workflows/**'];
  hj.modules.testing.config.testRoots = [];
  hj.modules.testing.config.testGlobs = ['tests/**'];
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'narrow slots');
  house(repo, 'render', '--apply');
  const gh = vendored('github.md');
  assert.match(gh, /^ {2}- "\.github\/workflows\/\*\*"$/m);
  assert.doesNotMatch(gh, /githooks|\.env\.example/);
  const t = vendored('testing.md');
  assert.equal((t.match(/^ {2}- "tests\/\*\*"$/gm) || []).length, 1, `tests/** exactly once:\n${t}`);
  assert.doesNotMatch(t, /^ {2}- "test\/\*\*"$/m);
});

// #119: the measurement and eval-tier rules live in an evals module rooted at
// evals/** and eval/**. Like database it defaults to detect: init turns it on
// only where an eval directory exists, since an enabled module whose roots
// match nothing would never load.
test('#119: evals detects on from an eval directory, renders its root, and stays off without one', () => {
  const withEvals = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'evals/case.mjs': '// c\n' });
  house(withEvals, 'init', '--apply');
  const hj = JSON.parse(readFileSync(join(withEvals, 'house.json'), 'utf8'));
  assert.equal(hj.modules.evals.enabled, true, 'evals/ exists, so evals detects on');
  assert.deepEqual(hj.modules.evals.config, {});
  house(withEvals, 'render', '--apply');
  const front = readFileSync(join(withEvals, '.claude/rules/house/evals.md'), 'utf8').split('\n---\n')[0];
  assert.match(front, /^ {2}- "evals\/\*\*"$/m);

  const withEval = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'eval/case.mjs': '// c\n' });
  house(withEval, 'init', '--apply');
  assert.equal(JSON.parse(readFileSync(join(withEval, 'house.json'), 'utf8')).modules.evals.enabled, true, 'eval/ exists, so evals detects on');

  const without = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'tests/a.test.mjs': '// a\n' });
  house(without, 'init', '--apply');
  assert.equal(JSON.parse(readFileSync(join(without, 'house.json'), 'utf8')).modules.evals.enabled, false, 'no eval directory, so evals stays off');
});

// #123 review: an adopter whose house.json predates the evals module has no
// key for it, which render reads as off, so a sync silently drops the eight
// rules it moved out of engineering and testing. A missing key stays off, but
// render (plan and apply) and the checker must say so when the module's
// detect paths match the repo, naming the directory and the one-line fix.
test('#123: a detect module missing from house.json whose detect path matches is warned by render and the checker', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'tests/a.test.mjs': '// a\n' });
  house(repo, 'init', '--apply');
  const hj = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  delete hj.modules.evals;
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  mkdirSync(join(repo, 'evals'), { recursive: true });
  writeFileSync(join(repo, 'evals/case.mjs'), '// c\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'an older manifest, and an eval dir');

  const want = /module `evals` is not in house\.json, but evals\/ exists here, so its rules never load: add "evals": \{"enabled": true\} under modules/;
  assert.match(house(repo, 'render').toString(), want, 'render plan warns');
  assert.match(house(repo, 'render', '--apply').toString(), want, 'render --apply warns');
  assert.ok(!existsSync(join(repo, '.claude/rules/house/evals.md')), 'a missing key stays off');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'render');

  const cfg = mkdtempSync(join(tmpdir(), 'house-cfg-'));
  mkdirSync(join(cfg, 'plugins'), { recursive: true });
  writeFileSync(join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'house-rules@house-rules': [{ scope: 'user', installPath: join(ROOT, 'plugins/house') }] } }));
  const r = spawnSync('node', ['.house/check.mjs'], { cwd: repo, encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: cfg } });
  assert.match(r.stdout + r.stderr, want, 'the checker warns');
});

// #126: an adopter's CI has no installed plugin and no plugins/house/modules,
// so the checker reads the detect list render wrote into the lock. Run the
// vendored checker under an empty CLAUDE_CONFIG_DIR to prove it needs neither.
const noPluginCheck = (repo) => {
  const cfg = mkdtempSync(join(tmpdir(), 'house-cfg-empty-'));
  const r = spawnSync('node', ['.house/check.mjs'], { cwd: repo, encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: cfg } });
  return r.stdout + r.stderr;
};

function olderManifest(files, dropped) {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'tests/a.test.mjs': '// a\n', ...files });
  house(repo, 'init', '--apply');
  const hj = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  for (const name of dropped) delete hj.modules[name];
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'an older manifest');
  return repo;
}

test('#126: database and deployment detect through detectPaths, and the checker warns with no plugin source present', () => {
  const repo = olderManifest({ 'db/schema.sql': 'create table t();\n', 'wrangler.toml': 'name = "x"\n' }, []);
  const hj = readHouseJson(repo);
  assert.equal(hj.modules.database.enabled, true, 'db/ exists, so database detects on');
  assert.equal(hj.modules.deployment.enabled, true, 'wrangler.toml exists, so deployment detects on');
  const bare = olderManifest({ 'notes.txt': 'x\n' }, []);
  assert.equal(readHouseJson(bare).modules.database.enabled, false, 'no db signal, so database stays off');
  assert.equal(readHouseJson(bare).modules.deployment.enabled, false, 'no deploy signal, so deployment stays off');

  const older = olderManifest({ 'db/schema.sql': 'create table t();\n', 'wrangler.toml': 'name = "x"\n' }, ['database', 'deployment']);
  const wantDb = /module `database` is not in house\.json, but db\/ exists here/;
  const wantDeploy = /module `deployment` is not in house\.json, but wrangler\.toml exists here/;
  const out = house(older, 'render', '--apply').toString();
  assert.match(out, wantDb, 'render warns for database');
  assert.match(out, wantDeploy, 'render warns for deployment');
  git(older, 'add', '-A'); git(older, 'commit', '-q', '-m', 'render');
  const checked = noPluginCheck(older);
  assert.match(checked, wantDb, 'the checker warns for database from the rendered payload alone');
  assert.match(checked, wantDeploy, 'the checker warns for deployment from the rendered payload alone');
});

// #129: the lock's detectPaths map is advisory, but a hand-edited entry that
// escapes the repo root must be refused, never probed and reported as present.
test('#129: a lock detectPaths entry that escapes the repo root is refused, and a well-formed entry still works', () => {
  const older = olderManifest({ 'db/schema.sql': 'create table t();\n', 'wrangler.toml': 'name = "x"\n' }, ['database', 'deployment']);
  house(older, 'render', '--apply');
  const marker = `${basename(older)}-outside.marker`;
  writeFileSync(join(older, '..', marker), 'outside the repo\n');
  const lockPath = join(older, '.house', 'lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.detectPaths.database = [`../${marker}`, resolve(older, '..', marker), ...lock.detectPaths.database];
  writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
  git(older, 'add', '-A'); git(older, 'commit', '-q', '-m', 'render');
  const checked = noPluginCheck(older);
  assert.match(checked, /lock detectPaths entry `database: \.\.\/[^`]*outside\.marker` escapes the repo root; refusing to probe it/, checked);
  assert.doesNotMatch(checked, /but \.\.\/[^ ]*outside\.marker exists here/, 'the escaping entry is never reported as existing');
  assert.doesNotMatch(checked, /but \/[^ ]*outside\.marker exists here/, 'nor an absolute one');
  assert.match(checked, /module `database` is not in house\.json, but db\/ exists here/, 'the well-formed entry still works');
  assert.match(checked, /module `deployment` is not in house\.json, but wrangler\.toml exists here/);
});

test('#126: a FILE named like a detect directory matches nothing at init, render, or the checker', () => {
  const repo = olderManifest({ evals: 'not a directory\n', db: 'not a directory\n' }, []);
  const hj = readHouseJson(repo);
  assert.equal(hj.modules.evals.enabled, false, 'a file named evals is not an eval directory');
  assert.equal(hj.modules.database.enabled, false, 'a file named db is not a db directory');

  const older = olderManifest({ evals: 'not a directory\n', db: 'not a directory\n' }, ['evals', 'database']);
  const out = house(older, 'render', '--apply').toString();
  assert.doesNotMatch(out, /module `(evals|database)` is not in house\.json/, out);
  git(older, 'add', '-A'); git(older, 'commit', '-q', '-m', 'render');
  assert.doesNotMatch(noPluginCheck(older), /module `(evals|database)` is not in house\.json/);
  const cfg = mkdtempSync(join(tmpdir(), 'house-cfg-'));
  mkdirSync(join(cfg, 'plugins'), { recursive: true });
  writeFileSync(join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'house-rules@house-rules': [{ scope: 'user', installPath: join(ROOT, 'plugins/house') }] } }));
  const r = spawnSync('node', ['.house/check.mjs'], { cwd: older, encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: cfg } });
  assert.doesNotMatch(r.stdout + r.stderr, /module `(evals|database)` is not in house\.json/, 'nor with the plugin source present');
});

// The security module is opt-in (default off), its agent half rooted where
// agent config and the dependency manifest live and its server-code half on the
// code roots (#177), with a securityGlobs slot both read; its
// lockfile rule anchors on the cooldown the dependabot template carries in
// every entry. Its agent-config roots name the settings file and hooks rather
// than all of .claude/**, since claude-code.md and docs.md already load on
// .claude/rules/** and the three together pass the co-load ceiling.
test('security: off at init, renders its roots once enabled, narrows by slot, and the dependabot template carries a cooldown', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n',
    'src/a.mjs': '// a\n', '.claude/settings.json': '{}\n', '.claude/hooks/h.sh': '#!/bin/sh\n', '.mcp.json': '{}\n',
  });
  house(repo, 'init', '--apply');
  const hj = readHouseJson(repo);
  assert.equal(hj.modules.security.enabled, false, 'security is opt-in, so init leaves it off');
  assert.deepEqual(hj.modules.security.config, {});
  house(repo, 'render', '--apply');
  assert.ok(!existsSync(join(repo, '.claude/rules/house/security.md')), 'an off module vendors nothing');

  hj.modules.security.enabled = true;
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'enable security');
  house(repo, 'render', '--apply');
  const front = (f = 'security.md') => readFileSync(join(repo, '.claude/rules/house', f), 'utf8').split('\n---\n')[0];
  for (const p of [/^ {2}- "\.claude\/settings\.json"$/m, /^ {2}- "\.claude\/hooks\/\*\*"$/m, /^ {2}- "\.mcp\.json"$/m, /^ {2}- "package\.json"$/m]) assert.match(front(), p);
  assert.doesNotMatch(front(), /^ {2}- "\.claude\/\*\*"$/m, 'not all of .claude/**, which would co-load with claude-code and docs');
  assert.doesNotMatch(front(), /^ {2}- "src\/\*\*"$/m, 'the code roots load the server-code half, not this one');
  assert.match(front('security-server.md'), /^ {2}- "src\/\*\*"$/m);
  assert.doesNotMatch(front('security-server.md'), /^ {2}- "lib\/\*\*"$/m, 'a default root matching nothing is dropped');

  hj.modules.security.config = { securityRoots: [], securityAgentRoots: [], securityGlobs: ['src/**'] };
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'narrow security');
  house(repo, 'render', '--apply');
  for (const f of ['security.md', 'security-server.md']) {
    assert.match(front(f), /^ {2}- "src\/\*\*"$/m);
    assert.doesNotMatch(front(f), /\.claude|\.mcp\.json|package\.json/);
  }

  const dependabot = templateBody('dependabot.yml');
  const entries = dependabot.split(/^ {2}- package-ecosystem:/m).slice(1);
  assert.ok(entries.length > 0);
  for (const e of entries) assert.match(e, /^ {4}cooldown:\n {6}default-days: 3$/m, `every updates entry carries a 3-day default cooldown:\n${e}`);
  assert.match(entries[0], /^ {6}semver-major-days: 7$/m, 'npm waits a week on a major');
  assert.match(entries[0], /^ {6}exclude: \["@anthropic-ai\/\*"\]$/m, 'npm exempts the first-party SDK scope');
});

// An adopter whose house.json predates the security module has no key for it.
// The module is opt-in, so a resync must not vendor it, name it in the index
// or the AGENTS.md block, add it to house.json, or have the checker raise
// anything about it, with or without the plugin source present.
test('security: a house.json written before the module existed gets nothing about security on a resync', () => {
  // SECURITY.md is present so the github module's own security-policy
  // warning (#134), which is not the security module, stays out of the output.
  const repo = olderManifest({ 'src/a.mjs': '// a\n', '.claude/settings.json': '{}\n', 'CLAUDE.md': '# X\n', 'SECURITY.md': '# Security\n' }, ['security']);
  const hj = readHouseJson(repo);
  hj.targets = ['claude-code', 'codex'];
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'an older manifest that also targets codex');

  const out = house(repo, 'render', '--apply').toString();
  // #176: the one line render may say is the `available` notice that the module exists.
  assert.match(out, /^available {3}not enabled here: .*\bsecurity\b.* \(enable with: house enable <name>\)$/m);
  // #1084: the checklist prints other modules' steps, and github's names a security policy.
  const rest = out.split('\n').filter((l) => !l.startsWith('available ') && !l.startsWith('    [ ] ')).join('\n');
  assert.doesNotMatch(rest, /security/i, `render says nothing else about security:\n${out}`);
  assert.ok(!existsSync(join(repo, '.claude/rules/house/security.md')), 'no security rule is vendored');
  assert.doesNotMatch(readFileSync(join(repo, '.house/INDEX.md'), 'utf8'), /security\.md/, 'the index names no security rule');
  assert.ok(existsSync(join(repo, 'AGENTS.md')), 'the codex target renders an AGENTS.md block');
  assert.doesNotMatch(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), /security\.md/, 'the AGENTS.md block names no security rule');
  const after = readHouseJson(repo);
  assert.ok(!(after.modules.security && after.modules.security.enabled), 'house.json gains no enabled security entry');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'render');

  assert.doesNotMatch(noPluginCheck(repo), /security/i, 'the checker is silent about security with no plugin source');
  const cfg = mkdtempSync(join(tmpdir(), 'house-cfg-'));
  mkdirSync(join(cfg, 'plugins'), { recursive: true });
  writeFileSync(join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'house-rules@house-rules': [{ scope: 'user', installPath: join(ROOT, 'plugins/house') }] } }));
  const r = spawnSync('node', ['.house/check.mjs'], { cwd: repo, encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: cfg } });
  assert.doesNotMatch(r.stdout + r.stderr, /security/i, `nor with the plugin source present:\n${r.stdout}`);
});

// #177: security's rules loaded on every code file beside engineering's, so
// with data-pipelines on the same scripts the house rules alone passed the
// co-load ceiling. The module now ships two rule files, each with its own
// paths: the agent and supply-chain half on agent config, the manifest, and
// workflows, the server-code half on securityRoots. data-pipelines has no
// default path, so it is pointed at scripts/**, the collision the issue measured.
// The house rules there summed under the ceiling but left room for only a
// short repo rule, so the fixture carries a 60-line one on the same path: the
// single security file failed with it, and the split must pass with it.
test('#177: security at defaults beside engineering, github, and data-pipelines adds no co-load finding', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'CHANGELOG.md': '# c\n',
    'scripts/a.mjs': '// a\n', 'src/a.mjs': '// a\n', 'lib/a.mjs': '// a\n', 'tests/a.test.mjs': '// a\n',
    '.github/workflows/x.yml': 'name: x\n', '.githooks/pre-commit': '#!/bin/sh\n', '.env.example': 'A=1\n',
    '.claude/settings.json': '{}\n', '.claude/hooks/h.sh': '#!/bin/sh\n', '.mcp.json': '{}\n', 'docs/note.md': '# note\n',
    '.claude/rules/scripts.md': ruleFixture(['scripts/**'], 60),
  });
  house(repo, 'init', '--apply');
  const hj = readHouseJson(repo);
  for (const m of ['engineering', 'github', 'data-pipelines', 'security']) hj.modules[m].enabled = true;
  hj.modules['data-pipelines'].config = { pipelineGlobs: ['scripts/**'] };
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'enable modules');
  house(repo, 'render', '--apply');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'render');

  const res = spawnSync('node', [join(repo, '.house/check.mjs'), '--repo', repo, '--only=coload'], { encoding: 'utf8' });
  assert.equal(res.status, 0, `expected no co-load finding:\n${res.stdout}${res.stderr}`);
  assert.doesNotMatch(res.stdout, /\[coload\]/);

  const front = (f) => readFileSync(join(repo, '.claude/rules/house', f), 'utf8').split('\n---\n')[0];
  assert.match(front('security.md'), /^ {2}- "\.github\/workflows\/\*\*"$/m, 'the agent and supply-chain half loads on workflows');
  assert.doesNotMatch(front('security.md'), /^ {2}- "(src|lib|scripts)\/\*\*"$/m, 'and not on the code roots');
  assert.match(front('security-server.md'), /^ {2}- "scripts\/\*\*"$/m, 'the server-code half loads on the code roots');
  assert.doesNotMatch(front('security-server.md'), /\.claude|package\.json/, 'and not on agent config');
});

// #664: render owns the co-load byte record and the checker only reads it, so
// a fresh render leaves a record a plain check accepts whether or not the
// rules it just vendored are staged yet.
const coloadRun = (repo, ...a) => spawnSync('node', [join(repo, '.house/check.mjs'), '--repo', repo, '--only=coload', ...a], { encoding: 'utf8' });
function coloadAdopter() {
  return fixtureRepo({
    'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n',
    'scripts/a.mjs': '// a\n', 'src/a.mjs': '// a\n',
    '.claude/rules/scripts.md': ruleFixture(['"**"'], 60),
  });
}

test('#664: after render --apply a plain check passes before and after git add, and the record is the live total', () => {
  const repo = coloadAdopter();
  house(repo, 'init', '--apply');
  const out = house(repo, 'render', '--apply').toString();
  const before = coloadRun(repo);
  assert.equal(before.status, 0, `unstaged: ${before.stdout}${before.stderr}`);
  git(repo, 'add', '-A');
  const after = coloadRun(repo);
  assert.equal(after.status, 0, `staged: ${after.stdout}${after.stderr}`);
  const live = JSON.parse(coloadRun(repo, '--json').stdout).coloadBytes;
  assert.ok(live && live.bytes > 0, 'the vendored rules load somewhere');
  assert.equal(readHouseJson(repo).ratchet['coload:bytes'], live.bytes);
  assert.match(out, new RegExp(`co-load bytes: recorded ${live.bytes}`));
});

test('#664: a second render after a rule grows re-records, prints the old and new totals, and the findings the record does not clear', () => {
  const repo = coloadAdopter();
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'adopt');
  const old = readHouseJson(repo).ratchet['coload:bytes'];
  writeFileSync(join(repo, '.claude/rules/scripts.md'), ruleFixture(['"**"'], 460));
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'grow');
  const grown = coloadRun(repo);
  assert.equal(grown.status, 1, `positive control: the grown rule is over the record: ${grown.stdout}`);
  assert.match(grown.stdout, /bytes > the recorded/);
  const out = house(repo, 'render', '--apply').toString();
  const now = readHouseJson(repo).ratchet['coload:bytes'];
  assert.equal(now, old + 2000); // 400 more lines of "line\n"
  assert.match(out, new RegExp(`co-load bytes: recorded ${now} \\(was ${old}\\)`));
  assert.match(out, /\.claude\/rules\/scripts\.md \(\d+\)/);
  // 460 always-on lines pass the 400-line ceiling without help from the shipped
  // rules, so trimming a rule cannot break this test: render
  // prints that finding, still exits 0 (house() would throw), and the
  // checker keeps only the line finding.
  assert.match(out, /Co-load findings that still hold[\s\S]*co-load \d+ lines > 400/);
  const settled = coloadRun(repo);
  assert.equal(settled.status, 1, settled.stdout);
  assert.match(settled.stdout, /\d+ lines > 400/);
  assert.doesNotMatch(settled.stdout, /bytes > the recorded/);
});

// #177: before the split, securityRoots carried the agent config too, and the
// issue itself suggested narrowing it to those files. Such an entry now feeds
// only the server-code half, so the agent and supply-chain rules stop loading
// there unless securityAgentRoots holds it. Render names each such entry once.
test('#177: an agent-config entry left in securityRoots that securityAgentRoots does not hold is warned by name', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n',
    'src/a.mjs': '// a\n', 'worker/a.mjs': '// a\n', '.mcp.json': '{}\n', '.codex/config.toml': 'a = 1\n', '.claude/settings.json': '{}\n',
  });
  house(repo, 'init', '--apply');
  const render = (config) => {
    const hj = readHouseJson(repo);
    hj.modules.security = { enabled: true, config };
    writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
    git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'security config', '--allow-empty');
    return house(repo, 'render', '--apply').toString();
  };
  const moved = /securityRoots holds (\S+), which securityAgentRoots now carries/g;
  const named = (out) => [...out.matchAll(moved)].map((x) => x[1]);
  assert.deepEqual(named(render({ securityRoots: ['src/**', 'worker/**', '.mcp.json', '.codex/**'] })), ['.codex/**'],
    'a code root and an entry the agent defaults already hold stay quiet; a dot path they do not hold is named');
  assert.deepEqual(named(render({ securityRoots: ['package.json'], securityAgentRoots: ['.claude/settings.json'] })), ['package.json'],
    'an agent default the adopter narrowed out of securityAgentRoots is named too');
  assert.deepEqual(named(render({ securityRoots: ['src/**'], securityAgentRoots: ['.claude/settings.json', '.codex/**'] })), []);
});

// #23: the CLAUDE.md skeleton exists to be merged into CLAUDE.md by hand and
// then deleted, but every later `render --apply` wrote it back, so each adopter
// re-sync had to `rm` it again to keep the commit clean. A scaffold is now
// offered once per repo: the lock records which templates were offered, and a
// recorded template is not rewritten whether or not its file survives.
const lockOf = (repo) => JSON.parse(readFileSync(join(repo, '.house/lock.json'), 'utf8'));
const scaffoldTemplates = (repo) => (lockOf(repo).scaffolds || []).map((s) => s.template).sort();

test('#23: a deleted CLAUDE.md skeleton does not come back on the next render --apply', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  assert.ok(existsSync(join(repo, 'CLAUDE.md.house-skeleton')), 'first render still writes the skeleton');
  assert.deepEqual(scaffoldTemplates(repo), ['.worktreeinclude', 'CLAUDE.md.skeleton', 'PULL_REQUEST_TEMPLATE.md', 'dependabot.yml', 'pr-checks.yml', 'pre-commit.d/20-secrets', 'pre-commit.d/25-secret-content'], 'the lock records every template offered');

  // The adopter merges it into CLAUDE.md and deletes the sidecar.
  rmSync(join(repo, 'CLAUDE.md.house-skeleton'));
  const out = house(repo, 'render', '--apply').toString();
  assert.ok(!existsSync(join(repo, 'CLAUDE.md.house-skeleton')), 'the skeleton stays deleted');
  assert.doesNotMatch(out, /CLAUDE\.md\.house-skeleton/, 'and is not announced as scaffolded');
  assert.deepEqual(scaffoldTemplates(repo), ['.worktreeinclude', 'CLAUDE.md.skeleton', 'PULL_REQUEST_TEMPLATE.md', 'dependabot.yml', 'pr-checks.yml', 'pre-commit.d/20-secrets', 'pre-commit.d/25-secret-content'], 'the record survives the delete');

  // Same for a deleted .github/ scaffold, which has the same shape.
  rmSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md'));
  house(repo, 'render', '--apply');
  assert.ok(!existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), 'a deleted github scaffold stays deleted too');
});

// The record is keyed by TEMPLATE, not destination. Kept after #26 pinned the
// skeleton to one dest: the key is what makes the record survive a dest
// change, and a path key would have to be migrated if the dest ever moves
// again.
test('#26: a first render never originates CLAUDE.md; only the sidecar lands', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  assert.ok(!existsSync(join(repo, 'CLAUDE.md')), 'the repo root file is the repo\'s to author, not house\'s');
  assert.ok(existsSync(join(repo, 'CLAUDE.md.house-skeleton')), 'the skeleton lands as a sidecar');
  assert.deepEqual(scaffoldTemplates(repo), ['.worktreeinclude', 'CLAUDE.md.skeleton', 'PULL_REQUEST_TEMPLATE.md', 'dependabot.yml', 'pr-checks.yml', 'pre-commit.d/20-secrets', 'pre-commit.d/25-secret-content']);
  // and still once per repo: delete it, re-render, it stays gone (#23)
  rmSync(join(repo, 'CLAUDE.md.house-skeleton'));
  house(repo, 'render', '--apply');
  assert.ok(!existsSync(join(repo, 'CLAUDE.md.house-skeleton')), 'still once per repo');
  assert.ok(!existsSync(join(repo, 'CLAUDE.md')), 'and never falls back to originating the root file');
});

// The half of #26 that makes the half above safe. A `paths:` glob was dropped
// when it matched no TRACKED file, but a first render creates files that
// satisfy some of those globs. `.claude/**` was the load-bearing case: it
// matched nothing on a first render, so claude-code's default claudeGlobs
// collapsed to `CLAUDE.md` alone, and a repo without one had the whole module
// vendor zero rules, which the manifest family reports as a FINDING. Stopping
// CLAUDE.md origination without this would have handed every fresh adopter a
// red checker.
test('#26: a repo with no CLAUDE.md still vendors claude-code and gates clean', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x","scripts":{"check:house":"node .house/check.mjs"}}',
    'README.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n', 'tests/a.test.mjs': "import 'node:test';\n",
  });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  assert.ok(!existsSync(join(repo, 'CLAUDE.md')), 'precondition: no root file exists');
  assert.ok(existsSync(join(repo, '.claude/rules/house/claude-code.md')), 'claude-code vendored anyway, via .claude/**');
  git(repo, 'add', '-A');
  const out = execFileSync('node', [join(repo, '.house/check.mjs'), '--repo', repo], { encoding: 'utf8' });
  assert.match(out, /Summary: 0 finding/, `a repo with no CLAUDE.md must still gate clean:\n${out}`);
});

// The next two read one first render of a repo with no CLAUDE.md and write
// nothing: after it, the github case only reads files and the glob case runs
// render --json, a dry run. The #26 sidecar case above deletes and re-renders,
// so it builds its own.
describe('#26: a first render with no CLAUDE.md, read only', () => {
  let repo;
  let firstOut;
  before(() => {
    repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
    house(repo, 'init', '--apply');
    firstOut = house(repo, 'render', '--apply').toString();
  });
  after(() => { rmSync(repo, { recursive: true, force: true }); });

  // Same defect one module over: the github rule is governed by `.github/**`,
  // and this render writes the two .github/ scaffolds, so the glob must not be
  // dropped for matching nothing beforehand. Before the fix the rule appeared
  // only on a SECOND render.
  test('#26: the github rule is vendored on a FIRST render, because that render creates .github/', () => {
    assert.ok(existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), 'precondition: the render scaffolds .github/');
    assert.ok(existsSync(join(repo, '.claude/rules/house/github.md')), 'and the rule that governs it is vendored in the same pass');
  });

  // Negative control for that widening: a glob matching neither a tracked file
  // nor anything this render writes is still dropped.
  test('#26: a glob matching nothing tracked and nothing rendered is still dropped', () => {
    const out = firstOut;
    // #25: src/** and lib/** are engineering's own declared codeRoots default
    // (scripts/** is the sibling that matches here), a known alternative
    // convention rather than something this adopter wrote, so the drop goes
    // quiet in text mode.
    assert.doesNotMatch(out, /warning:/, 'a dropped default prints no warning');
    const eng = readFileSync(join(repo, '.claude/rules/house/engineering.md'), 'utf8').split('\n---\n')[0];
    assert.doesNotMatch(eng, /^ {2}- "src\/\*\*"$/m, 'src/** is absent here and stays dropped from the frontmatter');

    const outJson = JSON.parse(house(repo, 'render', '--json').toString());
    const eng2 = outJson.droppedDefaults.find((d) => d.rule === '.claude/rules/house/engineering.md');
    assert.ok(eng2, `expected an engineering.md droppedDefaults entry, got ${JSON.stringify(outJson.droppedDefaults)}`);
    assert.deepEqual(eng2.paths.sort(), ['lib/**', 'src/**'], 'the drop still surfaces, just in --json rather than as a warning');
  });
});

// #25: the flip side, an adopter-written glob is not a known alternative
// convention, so it must keep warning even though a default-list drop next
// to it now goes quiet.
test('#25: an adopter-written glob matching nothing still warns', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  const hj = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  hj.modules.engineering.config.codeGlobs = ['nope/**'];
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'pin an adopter-written codeGlobs entry');

  const out = house(repo, 'render', '--apply').toString();
  assert.match(out, /warning: modules\/engineering\/rules\/engineering\.md: dropped 1 paths: glob\(s\) matching nothing here \(nope\/\*\*\)/,
    `an adopter-written glob still warns:\n${out}`);

  const outJson = JSON.parse(house(repo, 'render', '--json').toString());
  const eng = outJson.droppedDefaults.find((d) => d.rule === '.claude/rules/house/engineering.md');
  assert.ok(!eng || !eng.paths.includes('nope/**'), 'the adopter-written glob is never reported as a droppedDefault');
});

// #25: membership is checked against the module's DECLARED default list, not
// against whether house.json still matches what init originally wrote, so an
// adopter who explicitly re-pins a slot to its own default value (exactly
// what init seeds) gets the same quiet treatment.
test('#25: a default path re-pinned verbatim in house.json still counts as a default', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  const hj = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  hj.modules.engineering.config.codeRoots = ['scripts/**', 'src/**', 'lib/**'];
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 're-pin codeRoots to its own default');

  const out = house(repo, 'render', '--apply').toString();
  assert.doesNotMatch(out, /warning:/, 'a default re-pinned to its own value is still a default, so it stays quiet');

  const outJson = JSON.parse(house(repo, 'render', '--json').toString());
  const eng = outJson.droppedDefaults.find((d) => d.rule === '.claude/rules/house/engineering.md');
  assert.ok(eng, `expected an engineering.md droppedDefaults entry, got ${JSON.stringify(outJson.droppedDefaults)}`);
  assert.deepEqual(eng.paths.sort(), ['lib/**', 'src/**']);
});

// Migration: every repo rendered at 0.2.2 or earlier has a lock with no
// `scaffolds` key. Such a lock reads as "already offered" for each template
// whose module gate passes now, so the very next re-sync is the quiet one the
// issue asks for, without a render that writes the skeleton one last time.
test('#23: a pre-0.2.3 lock (no scaffolds key) is read as already-scaffolded', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  rmSync(join(repo, 'CLAUDE.md.house-skeleton'));
  // #32: dependabot.yml is the case a real adopter hits, since a pre-0.2.3
  // lock predates the scaffold entirely. Deleting it here stands in for a repo
  // that never had it: the seed reads the github gate as it stands now, so the
  // new scaffold is suppressed until `render --apply --scaffold`.
  rmSync(join(repo, '.github/dependabot.yml'));
  const lock = lockOf(repo);
  delete lock.scaffolds;
  writeFileSync(join(repo, '.house/lock.json'), JSON.stringify(lock, null, 2) + '\n');

  house(repo, 'render', '--apply');
  assert.ok(!existsSync(join(repo, 'CLAUDE.md.house-skeleton')), 'no skeleton on the first render after the upgrade');
  assert.ok(!existsSync(join(repo, '.github/dependabot.yml')), 'and no dependabot.yml either: the seed covers every template whose module gate passes');
  assert.deepEqual(scaffoldTemplates(repo), ['.worktreeinclude', 'CLAUDE.md.skeleton', 'PULL_REQUEST_TEMPLATE.md', 'dependabot.yml', 'pr-checks.yml', 'pre-commit.d/20-secrets', 'pre-commit.d/25-secret-content'], 'the seeded record is written back');

  // `--scaffold` is the documented way back, the same as for any other
  // scaffold a pre-0.2.3 lock suppresses.
  house(repo, 'render', '--apply', '--scaffold');
  assert.equal(readFileSync(join(repo, '.github/dependabot.yml'), 'utf8'), templateBody('dependabot.yml'), '--scaffold delivers it');
});

// The record is gated per module, so it must not swallow a scaffold the repo
// was never offered: a repo that rendered with github off and turns it on later
// still gets the PR template and pr-checks.yml.
test('#23: enabling github after a render with it disabled still delivers its scaffolds', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  disableGithub(repo);
  house(repo, 'render', '--apply');
  assert.deepEqual(scaffoldTemplates(repo), ['.worktreeinclude', 'CLAUDE.md.skeleton'], 'a disabled module records nothing (claude-code\'s own row still lands)');

  const hj = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  hj.modules.github.enabled = true;
  delete hj.deviations;
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 're-enable github');

  house(repo, 'render', '--apply');
  assert.ok(existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), 'github back on: PR template lands');
  assert.ok(existsSync(join(repo, '.github/workflows/pr-checks.yml')), 'github back on: pr-checks lands');
  assert.deepEqual(scaffoldTemplates(repo), ['.worktreeinclude', 'CLAUDE.md.skeleton', 'PULL_REQUEST_TEMPLATE.md', 'dependabot.yml', 'pr-checks.yml', 'pre-commit.d/20-secrets', 'pre-commit.d/25-secret-content']);
});

// The one case the migration seed cannot get right, pinned rather than left to
// be discovered: a pre-0.2.3 lock records nothing, so the seed can only read
// the module gates as they stand NOW. A repo that turns a module ON in the same
// render that upgrades it is seeded as though it had already been offered that
// module's scaffolds, and does not get them. `--scaffold` is the way back, and
// this is why the flag exists.
test('#23: a module enabled in the same render that migrates a pre-0.2.3 lock needs --scaffold', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  disableGithub(repo);
  house(repo, 'render', '--apply');
  const lock = lockOf(repo);
  delete lock.scaffolds; // as every repo rendered at 0.2.2 or earlier looks
  writeFileSync(join(repo, '.house/lock.json'), JSON.stringify(lock, null, 2) + '\n');
  const hj = JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
  hj.modules.github.enabled = true;
  delete hj.deviations;
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 're-enable github');

  house(repo, 'render', '--apply');
  assert.ok(!existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), 'seeded as already-offered, so nothing lands');
  house(repo, 'render', '--apply', '--scaffold');
  assert.ok(existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), '--scaffold recovers it');
  assert.ok(existsSync(join(repo, '.github/workflows/pr-checks.yml')), '--scaffold recovers both');
});

test('#23: --scaffold writes a recorded scaffold back, and never overwrites one on disk', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  const skeleton = readFileSync(join(repo, 'CLAUDE.md.house-skeleton'), 'utf8');
  rmSync(join(repo, 'CLAUDE.md.house-skeleton'));
  writeFileSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md'), '# mine\n');

  const out = house(repo, 'render', '--apply', '--scaffold').toString();
  assert.equal(readFileSync(join(repo, 'CLAUDE.md.house-skeleton'), 'utf8'), skeleton, '--scaffold writes the missing one back');
  assert.match(out, /CLAUDE\.md\.house-skeleton/, 'and says so');
  assert.equal(readFileSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md'), 'utf8'), '# mine\n', 'an edited scaffold on disk is still never overwritten');
});

// Review finding against #26's own fix: counting every enabled scaffold as a
// render target was wrong once #23 made a scaffold write-once-per-repo. A repo
// that deletes the two .github/ scaffolds (the documented "yours to edit or
// delete" path) and re-renders kept `paths: - .github/**` in the vendored
// rule, and check.mjs reports a glob matching zero tracked files as a drift
// FINDING: render would hand the repo a red gate.
test('#26: a deleted scaffold stops counting as a render target, so no dead glob is vendored', () => {
  // A realistic repo: .github/ holds a workflow of its own, so deleting the
  // two scaffolds leaves the module something to govern.
  const repo = fixtureRepo({
    'package.json': '{"name":"x","scripts":{"check:house":"node .house/check.mjs"}}',
    'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n',
    'tests/a.test.mjs': "import 'node:test';\n",
    '.github/workflows/x.yml': 'name: x\non: workflow_dispatch\npermissions:\n  contents: read\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: [{run: "true"}]\n',
  });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  rmSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md'));
  rmSync(join(repo, '.github/workflows/pr-checks.yml'));
  house(repo, 'render', '--apply');
  git(repo, 'add', '-A');
  const out = execFileSync('node', [join(repo, '.house/check.mjs'), '--repo', repo], { encoding: 'utf8' });
  assert.match(out, /Summary: 0 finding/, `render must never leave a red gate behind:\n${out}`);
});

// The narrow guarantee, isolated from whether the repo has any other github
// surface: a vendored rule never carries a paths: glob that matches nothing.
// With both scaffolds deleted and no other .github/ content, the old code
// vendored `.github/**` anyway and check.mjs flagged it as drift.
test('#26: a scaffold the render will not write does not keep its glob alive', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n',
    'scripts/a.mjs': 'export const a=1;\n',
  });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  rmSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md'));
  rmSync(join(repo, '.github/workflows/pr-checks.yml'));
  rmSync(join(repo, '.github/dependabot.yml')); // #32: the third github scaffold, or `.github/**` still matches
  house(repo, 'render', '--apply');
  // Always assert something: an `if (existsSync(...))` wrapper around the only
  // assertion makes this print green while checking nothing the moment the
  // fixture stops vendoring the rule for an unrelated reason.
  const gh = join(repo, '.claude/rules/house/github.md');
  const frontmatter = existsSync(gh) ? readFileSync(gh, 'utf8').split('\n---\n')[0] : '';
  assert.doesNotMatch(frontmatter, /\.github\/\*\*/,
    'a glob that neither the tree nor this render satisfies must not be vendored');
  // #25: .github/** is githubGlobs' own declared default (alongside
  // .githooks/** and .env.example, neither of which this fixture has either),
  // so the drop goes quiet in text mode and surfaces only in --json.
  const out2 = house(repo, 'render', '--apply').toString();
  assert.doesNotMatch(out2, /warning:/, 'a dropped default prints no warning');
  const outJson = JSON.parse(house(repo, 'render', '--json').toString());
  const ghDropped = outJson.droppedDefaults.find((d) => d.rule === '.claude/rules/house/github.md');
  assert.ok(ghDropped, `expected a github.md droppedDefaults entry, got ${JSON.stringify(outJson.droppedDefaults)}`);
  assert.ok(ghDropped.paths.includes('.github/**'), `expected .github/** among the dropped defaults, got ${JSON.stringify(ghDropped.paths)}`);
});

// Second review pass: `plannedDestPaths` skipped a scaffold that already
// existed, assuming `git ls-files` covered it. False for a scaffold the LAST
// render wrote and nobody has staged: it was in neither set, so the glob was
// dropped, the rule skipped, and the orphan sweep DELETED the rule file the
// previous render had just written. Two renders in a row flip-flopped.
test('#26: a second render before any git add does not delete the rule the first one wrote', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  const gh = join(repo, '.claude/rules/house/github.md');
  assert.ok(existsSync(gh), 'precondition: the first render vendors the github rule');
  // deliberately no `git add` between the two renders
  const out = house(repo, 'render', '--apply').toString();
  assert.ok(existsSync(gh), `the second render must not delete it:\n${out}`);
  assert.doesNotMatch(out, /Removed \(orphaned/, 'and must not report it as an orphan');
});

// Same divergence on the other side: --scaffold writes the scaffolds back, so
// the glob they satisfy has to count as a render target in that pass too.
test('#26: --scaffold writes scaffolds back without dropping the rule that governs them', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'adopt');
  rmSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md'));
  rmSync(join(repo, '.github/workflows/pr-checks.yml'));
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'drop scaffolds');
  const out = house(repo, 'render', '--apply', '--scaffold').toString();
  assert.ok(existsSync(join(repo, '.github/PULL_REQUEST_TEMPLATE.md')), '--scaffold writes them back');
  assert.ok(existsSync(join(repo, '.claude/rules/house/github.md')), `and keeps the rule that governs them:\n${out}`);
});

test('parity: a house.json with every slot absent renders and checks identically to one with every slot spelled out at its declared default', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x","scripts":{"check:house":"node .house/check.mjs"}}',
    'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'CHANGELOG.md': '# c\n',
    '.github/workflows/x.yml': 'name: x\non: workflow_dispatch\npermissions:\n  contents: read\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: [{run: "true"}]\n',
    // Every 10 minutes is ~4320 runs/month (estimateRunsPerMonth), well past
    // a 2000-minute budget: this makes actionsBudgetMinutes load-bearing. If
    // check.mjs's own fallback (2000) ever diverges from the literal this
    // test hardcodes below, the sparse side warns or stays quiet differently
    // than the spelled-out side.
    '.github/workflows/scheduled.yml': "name: scheduled\non:\n  schedule:\n    - cron: '*/10 * * * *'\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: [{run: \"true\"}]\n",
    '.githooks/pre-commit': '#!/bin/sh\n', '.env.example': 'A=1\n',
    'tests/a.test.mjs': "import 'node:test';\n", 'test/b.test.mjs': "import 'node:test';\n",
    'db/schema.sql': '-- s\n', 'migrations/001.sql': '-- m\n', 'src/lib/db/x.mjs': '// x\n', 'scripts/db-seed.mjs': '// seed\n',
    'src/index.mjs': 'export default 1;\n', 'scripts/a.mjs': 'export const a = 1;\n', 'docs/note.md': '# note\n',
    // Two repo-authored rules that both govern conflict.txt and sum to 440
    // lines, past the 400-line ceiling: this makes maxCoLoadLines
    // load-bearing the same way. Neither alone is over budget; only their
    // sum on the one shared path is, which is what the coload family (not
    // lengths) actually gates.
    'conflict.txt': 'co-load fixture file\n',
    '.claude/rules/custom-a.md': ruleFixture(['conflict.txt'], 220),
    '.claude/rules/custom-b.md': ruleFixture(['conflict.txt'], 220),
  });
  house(repo, 'init', '--apply');

  // scanArchive and lengthLimits are NOT made sensitive here. scanArchive
  // only changes behavior in combination with a non-empty archiveDirs, and
  // archiveDirs' own declared default is [] on both the sparse and the
  // spelled-out side (there is no non-default archiveDirs value to give the
  // full side without breaking the "every slot at its OWN declared default"
  // premise this test rests on); lengthLimits' declared default is {} on
  // both sides too, and there is no wrong-typed alternative worth reaching
  // for a fixture over. maxCoLoadLines and actionsBudgetMinutes are the two
  // slots here whose default is a number a fixture can straddle, so those
  // are the two this fixture actually exercises.

  const managed = [
    '.claude/rules/house/claude-code.md', '.claude/rules/house/database.md', '.claude/rules/house/docs.md',
    '.claude/rules/house/engineering.md', '.claude/rules/house/github.md', '.claude/rules/house/testing.md',
  ];

  // render --json plans, both taken before any apply exists on disk (so
  // neither run can differ only because one repo already has a lock and the
  // other does not): every slot absent, then every slot spelled out.
  setEveryModuleConfig(repo, () => ({}));
  const sparsePlan = house(repo, 'render', '--json').toString();
  setEveryModuleConfig(repo, declaredConfig);
  const fullPlan = house(repo, 'render', '--json').toString();
  assert.deepEqual(JSON.parse(fullPlan), JSON.parse(sparsePlan),
    'a fresh render --json plan must not depend on whether a slot is absent or spelled out at its default');

  // Vendored rule bodies and checker output: render with every slot absent
  // first, capture the result, then switch to every slot spelled out and
  // render again over the SAME tree. A real divergence would compute a
  // different target body hash and overwrite the file; an absent divergence
  // leaves the bytes exactly as they were.
  setEveryModuleConfig(repo, () => ({}));
  house(repo, 'render', '--apply');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'sparse render');
  const sparseFiles = readFiles(repo, managed);
  const sparseCheck = runCheck(repo);

  setEveryModuleConfig(repo, declaredConfig);
  house(repo, 'render', '--apply');
  // --allow-empty: a genuine parity means this render changes nothing on
  // disk, so there may be nothing new to stage.
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'full render', '--allow-empty');
  const fullFiles = readFiles(repo, managed);
  const fullCheck = runCheck(repo);

  assert.deepEqual(fullFiles, sparseFiles,
    'the vendored rule bodies must be byte-identical whether a slot is absent or spelled out at its declared default');
  assert.equal(fullCheck, sparseCheck,
    `checker output must be identical whether a slot is absent or spelled out at its default:\nsparse:\n${sparseCheck}\nfull:\n${fullCheck}`);
});

// ADR 0015 review: a render-created AGENTS.md opens with the block's begin
// marker, which used to read as a managed header, so drift demoted the
// adopter's own tokens below the block to warnings. Only the lines between
// the markers are house's; everything outside is gated like any other doc.
test('targets: an adopter token below a render-created AGENTS.md block is a drift finding, not a warning', () => {
  const repo = fixtureRepo({ 'README.md': '# hi\n', 'src/a.js': '//a\n', 'CLAUDE.md': '# root\n' });
  house(repo, 'init', '--apply');
  const hj = readHouseJson(repo);
  hj.targets = ['claude-code', 'codex'];
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(hj, null, 2)}\n`);
  house(repo, 'render', '--apply');
  const agents = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  assert.match(agents.split('\n')[0], /house-managed:begin/, 'render created the file with the block first');
  writeFileSync(join(repo, 'AGENTS.md'), `${agents}\nSee \`src/nope.js\` for details.\n`);
  git(repo, 'add', '-A');
  const res = spawnSync('node', [join(repo, '.house/check.mjs'), '--repo', repo, '--only=drift', '--json'], { encoding: 'utf8' });
  const j = JSON.parse(res.stdout);
  assert.ok((j.findings || []).some((f) => f.path === 'AGENTS.md' && /src\/nope\.js/.test(f.message)), res.stdout);
  assert.ok(!(j.warnings || []).some((w) => /src\/nope\.js/.test(w.message)), 'not demoted to a warning');
  assert.ok(!(j.findings || []).some((f) => f.path === 'AGENTS.md' && /forged/.test(f.kind)), 'the begin marker is not a forged header');
});

// #883: the docs and claude-code rules load on the root instruction file, and
// under ADR 0026 that is AGENTS.md as well as CLAUDE.md. A repo with no
// AGENTS.md drops the glob as matching nothing, so its rules do not change.
test('#883: docs.md and claude-code.md load on AGENTS.md where one exists or this render creates one, and not otherwise', () => {
  const globs = (repo, rule) => readFileSync(join(repo, '.claude/rules/house', rule), 'utf8').split('\n---\n')[0];
  const has = /^ {2}- "AGENTS\.md"$/m;
  const tracked = fixtureRepo({ 'README.md': '# X\n', 'CLAUDE.md': '# X\n@AGENTS.md\n', 'AGENTS.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(tracked, 'init', '--apply');
  house(tracked, 'render', '--apply');
  for (const rule of ['docs.md', 'claude-code.md']) assert.match(globs(tracked, rule), has, `${rule} loads on a tracked AGENTS.md`);

  // A codex target with no AGENTS.md yet: this render creates the block's file,
  // so the glob must survive the same render rather than appear on the next.
  const created = fixtureRepo({ 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(created, 'init', '--apply');
  const hj = readHouseJson(created);
  hj.targets = ['claude-code', 'codex'];
  writeFileSync(join(created, 'house.json'), `${JSON.stringify(hj, null, 2)}\n`);
  house(created, 'render', '--apply');
  assert.ok(existsSync(join(created, 'AGENTS.md')), 'precondition: render created AGENTS.md');
  for (const rule of ['docs.md', 'claude-code.md']) assert.match(globs(created, rule), has, `${rule} loads on the AGENTS.md this render created`);

  const none = fixtureRepo({ 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(none, 'init', '--apply');
  house(none, 'render', '--apply');
  for (const rule of ['docs.md', 'claude-code.md']) assert.doesNotMatch(globs(none, rule), has, `${rule} is unchanged in a repo with no AGENTS.md`);
});

// #883: preflight runs the checker on adopters' default branches, so it cannot
// show the ADR 0026 shape works before an adopter has it. This is that
// adopter: authored text in AGENTS.md above the block, a CLAUDE.md that imports
// it, rendered with the real modules. It gates clean, and the checker reads
// AGENTS.md through the import (the planted TODO is the positive control).
test('#883: a migrated adopter (AGENTS.md authored above the block, CLAUDE.md importing it) gates clean and is read through the import', () => {
  const repo = fixtureRepo({
    'package.json': '{"name":"x","scripts":{"test":"node --test","check:docs":"node .house/check.mjs --only=drift,todo","check:house":"node .house/check.mjs"}}',
    'README.md': '# X\n', 'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n',
    'AGENTS.md': '# X\n\nRun `npm test` before pushing. Branch and open a PR for every change.\n',
    'CLAUDE.md': '# X\n\n@AGENTS.md\n\n- Plan before a change that touches more than one module.\n',
    'scripts/a.mjs': 'export const a = 1;\n', 'tests/a.test.mjs': "import 'node:test';\n",
  });
  house(repo, 'init', '--apply');
  const hj = readHouseJson(repo);
  hj.targets = ['claude-code', 'codex'];
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(hj, null, 2)}\n`);
  house(repo, 'render', '--apply');
  const agents = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  assert.ok(agents.startsWith('# X\n\nRun `npm test`'), 'the authored text stays above the block');
  assert.match(agents, /<!-- house-managed:begin/, 'render added the block');
  git(repo, 'add', '-A');
  const clean = spawnSync('node', [join(repo, '.house/check.mjs'), '--repo', repo, '--json'], { encoding: 'utf8' });
  const j = JSON.parse(clean.stdout);
  assert.deepEqual(j.findings, [], `a migrated adopter must gate clean:\n${clean.stdout}`);
  const budget = j.warnings.find((w) => w.path === 'CLAUDE.md' && w.kind === 'length');
  // 3 authored lines plus the blank line render puts before the block.
  assert.match(budget?.message ?? '', /plus 4 in AGENTS\.md outside the house-managed block, which CLAUDE\.md imports/, 'the budget follows the import');

  writeFileSync(join(repo, 'AGENTS.md'), agents.replace('Branch and open', 'TODO: name the deploy command. Branch and open'));
  git(repo, 'add', '-A');
  const todo = JSON.parse(spawnSync('node', [join(repo, '.house/check.mjs'), '--repo', repo, '--only=todo', '--json'], { encoding: 'utf8' }).stdout);
  assert.deepEqual(todo.findings.map((f) => `${f.path}:${f.line}`), ['AGENTS.md:3'], 'a TODO above the block is read through the import');
});

// #883: a new adopter that targets another agent is handed the ADR 0026 root
// shape: authored sections for AGENTS.md, and a CLAUDE.md that is a title, an
// `@AGENTS.md` line, and the Claude-Code-only rules table. A repo with no
// other target gets the template byte for byte, as before.
test('#883: the skeleton takes the ADR 0026 shape when targets names codex, and is unchanged otherwise', () => {
  const skeleton = (repo) => readFileSync(join(repo, 'CLAUDE.md.house-skeleton'), 'utf8');
  const codex = fixtureRepo({ 'README.md': '# X\n', 'AGENTS.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(codex, 'init', '--apply');
  assert.deepEqual(readHouseJson(codex).targets, ['claude-code', 'codex'], 'precondition: init proposed the codex target');
  house(codex, 'render', '--apply');
  const [agentsPart, claudePart] = skeleton(codex).split(/^<!-- CLAUDE\.md -->$/m);
  assert.ok(claudePart, 'the skeleton has a CLAUDE.md part');
  assert.match(agentsPart, /^<!-- AGENTS\.md, above the house-managed block -->$/m);
  assert.match(agentsPart, /^## Contributing workflow$/m, 'the repo-wide sections are meant for AGENTS.md');
  assert.doesNotMatch(agentsPart, /^## Domain rules/m, 'the Claude Code rules table is not');
  assert.match(claudePart, /^@AGENTS\.md$/m, 'CLAUDE.md imports AGENTS.md');
  assert.match(claudePart, /^## Domain rules \(path-scoped\)$/m);
  assert.doesNotMatch(claudePart, /^## Contributing workflow$/m, 'nothing repo-wide is repeated in CLAUDE.md');

  const plain = fixtureRepo({ 'README.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(plain, 'init', '--apply');
  house(plain, 'render', '--apply');
  assert.equal(skeleton(plain), readFileSync(join(ROOT, 'plugins/house/templates/CLAUDE.md.skeleton'), 'utf8'), 'no other target: the skeleton is unchanged');
});

// The lock keys the skeleton by its template path, and every existing adopter
// has been offered it and deleted the sidecar. Adding a codex target must not
// count as a new offer, or the next sync drops a skeleton into each of them.
test('#883: an adopter whose lock records the skeleton gets no new skeleton file when it adds a codex target', () => {
  const repo = fixtureRepo({ 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'scripts/a.mjs': 'export const a=1;\n' });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  rmSync(join(repo, 'CLAUDE.md.house-skeleton'));
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'adopted; skeleton merged and deleted');
  const recorded = scaffoldTemplates(repo);
  assert.ok(recorded.includes('CLAUDE.md.skeleton'), 'precondition: the lock records the skeleton');
  const hj = readHouseJson(repo);
  hj.targets = ['claude-code', 'codex'];
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify(hj, null, 2)}\n`);
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'target codex');
  house(repo, 'render', '--apply');
  const added = git(repo, 'status', '--porcelain', '--untracked-files=all').toString().split('\n').filter((l) => l.startsWith('??')).map((l) => l.slice(3));
  assert.deepEqual(added, ['AGENTS.md'], 'the block file is the only new file');
  assert.deepEqual(scaffoldTemplates(repo), recorded, 'the scaffold record is unchanged');
});

// ADR 0019 Confirmation / #479: the vendored arming script is an ordinary
// managed file, so editing it by hand is a tamper finding like any other.
test('#479: editing the vendored scripts/house/arm-git-hooks.sh makes .house/check.mjs report [tamper] (untouched copy is clean)', () => {
  const repo = fixtureRepo({ 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'src/index.mjs': 'export default 1;\n' });
  house(repo, 'init', '--apply');
  house(repo, 'render', '--apply');
  git(repo, 'add', '-A');
  const script = join(repo, 'scripts/house/arm-git-hooks.sh');
  assert.ok(existsSync(script), 'render vendored the arming script');
  const clean = spawnSync('node', [join(repo, '.house/check.mjs'), '--repo', repo, '--only=tamper'], { encoding: 'utf8' });
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.doesNotMatch(clean.stdout, /\[tamper\]/);
  writeFileSync(script, `${readFileSync(script, 'utf8')}\n# edited by hand\n`);
  const tampered = spawnSync('node', [join(repo, '.house/check.mjs'), '--repo', repo, '--only=tamper'], { encoding: 'utf8' });
  assert.notEqual(tampered.status, 0, tampered.stdout + tampered.stderr);
  assert.match(tampered.stdout, /\[tamper\] scripts\/house\/arm-git-hooks\.sh/);
});

// #163: render creates .claude/settings.json to hold its ask rule. Security's
// default agent roots name that file, so a first render that did not count it
// dropped the glob, skipped security.md, and the next render (after the file
// existed) planned a new rule file and the manifest family reported it.
test('#163: security on and github off, with no other agent-config path, a second render after the first is a no-op and the checker is clean', () => {
  const repo = fixtureRepo({ 'README.md': '# X\n', 'CLAUDE.md': '# X\n', 'notes.txt': 'x\n' });
  house(repo, 'init', '--apply');
  const hj = readHouseJson(repo);
  hj.modules.github = { ...hj.modules.github, enabled: false };
  hj.modules.security = { ...hj.modules.security, enabled: true };
  writeFileSync(join(repo, 'house.json'), JSON.stringify(hj, null, 2) + '\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'security on');
  house(repo, 'render', '--apply');
  assert.ok(existsSync(join(repo, '.claude/settings.json')), 'render created the settings file for its ask rule');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'render');
  const again = JSON.parse(house(repo, 'render', '--json').toString());
  assert.deepEqual(again.plan.filter((p) => p.status !== 'clean' && !p.unchanged), [], 'a second render plans nothing new');
  const res = spawnSync('node', [join(repo, '.house/check.mjs'), '--repo', repo, '--only=manifest'], { encoding: 'utf8' });
  // Other manifest findings (github off with no deviation, testing with no test files) are this fixture's, not security's.
  assert.doesNotMatch(res.stdout, /security/i, `the checker agrees with the first render about security:\n${res.stdout}${res.stderr}`);
});

// #890: a skill kept once at .agents/skills/<name>/, with .claude/skills/<name>
// a relative link to it, is tracked under .agents/, so the default paths have
// to reach it there.
test('#890: a skill under .agents/skills loads the same rules as one under .claude/skills', () => {
  const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', '.agents/skills/x/SKILL.md': '---\nname: x\ndescription: x\n---\n# X\n' });
  mkdirSync(join(repo, '.claude/skills'), { recursive: true });
  symlinkSync('../../.agents/skills/x', join(repo, '.claude/skills/x'));
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'link the skill');
  house(repo, 'init', '--apply');
  assert.ok(readHouseJson(repo).modules.docs.config.roots.includes('.agents/skills'), 'init proposes the folder that holds the markdown');
  house(repo, 'render', '--apply');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'render');
  const rulesFor = (p) => execFileSync('node', ['.house/check.mjs', '--coload-for', p], { cwd: repo, encoding: 'utf8' })
    .split('\n').filter((l) => l.startsWith('.claude/rules/'));
  const linked = rulesFor('.claude/skills/x/SKILL.md');
  assert.ok(linked.length > 0, 'precondition: rules load on the .claude/skills path');
  assert.deepEqual(rulesFor('.agents/skills/x/SKILL.md'), linked);
  assert.match(runCheck(repo), /Summary: 0 finding/);
});

test('#890: the checker reads a skill under .agents/skills as it reads one under .claude/skills', () => {
  for (const base of ['.claude/skills', '.agents/skills']) {
    // A root scripts/ makes `scripts/own.sh` look like a repo path; it is the skill's own file.
    const repo = fixtureRepo({ 'package.json': '{"name":"x"}', 'README.md': '# X\n', 'scripts/root.sh': 'true\n', [`${base}/x/scripts/own.sh`]: 'true\n', [`${base}/x/SKILL.md`]: '---\nname: x\ndescription: x\n---\n# X\n\nRun `scripts/own.sh`.\n' });
    house(repo, 'init', '--apply');
    const cfg = readHouseJson(repo);
    cfg.modules.docs.config.excludeFiles = [`${base}/x/SKILL.md`];
    writeFileSync(join(repo, 'house.json'), JSON.stringify(cfg, null, 2));
    house(repo, 'render', '--apply');
    git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'render');
    assert.doesNotMatch(runCheck(repo), /own\.sh/, `${base}: its own file resolves`);
    writeFileSync(join(repo, base, 'x/SKILL.md'), '---\nname: x\ndescription: x\n---\n# X\n\nRun `scripts/gone.sh`.\n');
    assert.match(runCheck(repo), /gone\.sh/, `${base}: excludeFiles cannot drop a skill from the scan`);
  }
});
