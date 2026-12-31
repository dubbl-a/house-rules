// #135: a rule that defers a step to adoption ("confirmed at adoption",
// "turned on at adoption") names repository or account state the checker cannot
// read, so what surfaces it to an adopter is the step its
// module declares in module.json's atAdoption array, which `house enable`
// prints and `house doctor` lists until confirmed. The first tests read the real
// modules: a rule that grows such a phrase without a declared step fails here.

import './tmp-sandbox.mjs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULES_DIR = join(HERE, '..', 'plugins', 'house', 'modules');
const AT_ADOPTION = /\bat adoption\b/i;
const STEP_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const modules = readdirSync(MODULES_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory() && existsSync(join(MODULES_DIR, e.name, 'module.json')))
  .map((e) => {
    const dir = join(MODULES_DIR, e.name);
    const json = JSON.parse(readFileSync(join(dir, 'module.json'), 'utf8'));
    const ruleText = (json.rules || []).map((r) => readFileSync(join(dir, typeof r === 'string' ? r : r.file), 'utf8')).join('\n');
    return { name: e.name, json, ruleText };
  });

// The check itself, kept separate from the real-module loop so the negative
// controls below exercise the same code.
function atAdoptionProblems({ name, json, ruleText }) {
  const problems = [];
  const steps = json.atAdoption;
  if (steps !== undefined && !Array.isArray(steps)) return [`${name}: atAdoption must be an array`];
  const list = steps || [];
  if (AT_ADOPTION.test(ruleText) && list.length === 0) {
    problems.push(`${name}: a rule defers a step to adoption, but module.json declares no atAdoption step`);
  }
  const seen = new Set();
  for (const s of list) {
    if (!s || typeof s.id !== 'string' || !STEP_ID.test(s.id)) problems.push(`${name}: step id ${JSON.stringify(s && s.id)} is not kebab-case`);
    if (!s || typeof s.step !== 'string' || !s.step.trim()) problems.push(`${name}: step ${JSON.stringify(s && s.id)} has no sentence`);
    if (s && seen.has(s.id)) problems.push(`${name}: step id \`${s.id}\` is declared twice`);
    if (s) seen.add(s.id);
  }
  return problems;
}

test('every module whose rule defers a step to adoption declares atAdoption steps, each id unique', () => {
  const deferring = modules.filter((m) => AT_ADOPTION.test(m.ruleText)).map((m) => m.name);
  assert.ok(deferring.includes('github') && deferring.includes('security'), `positive control: expected github and security among ${deferring}`);
  assert.deepEqual(modules.flatMap(atAdoptionProblems), []);
});

test('negative controls: a deferring rule with no step fails, and a duplicated step id fails', () => {
  const rule = 'Anchor: a repository setting, confirmed at adoption.';
  assert.match(atAdoptionProblems({ name: 'x', json: {}, ruleText: rule })[0], /declares no atAdoption step/);
  const dup = { atAdoption: [{ id: 'a', step: 'One.' }, { id: 'a', step: 'Two.' }] };
  assert.match(atAdoptionProblems({ name: 'x', json: dup, ruleText: rule }).join('\n'), /declared twice/);
  assert.deepEqual(atAdoptionProblems({ name: 'x', json: { atAdoption: [{ id: 'a', step: 'One.' }] }, ruleText: rule }), []);
});

// ── the real CLI over throwaway repos, with `gh` stood in (#1084, #1085, #1086) ──

const CLI = join(HERE, '..', 'plugins', 'house', 'scripts', 'house');
const CLEANUP = [];
after(() => { for (const d of CLEANUP) rmSync(d, { recursive: true, force: true }); });
function scratch() {
  const d = mkdtempSync(join(tmpdir(), 'at-adoption-'));
  CLEANUP.push(d);
  return d;
}

// Answers by endpoint; an endpoint with no answer fails as a gh that is not signed in does.
function fakeGh(answers = {}) {
  const bin = scratch();
  const arm = ([pattern, a]) => a.status
    ? `*'${pattern}'*) echo '{"message":"${a.message}"}'; echo 'gh: ${a.message} (HTTP ${a.status})' >&2; exit 1;;`
    : `*'${pattern}'*) echo '${JSON.stringify(a.body ?? '')}';;`;
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncase "$*" in\n${Object.entries(answers).map(arm).join('\n')}\n*) exit 1;;\nesac\n`, { mode: 0o755 });
  return `${bin}${delimiter}${process.env.PATH}`;
}

function house(repo, args, path = fakeGh()) {
  const home = scratch();
  const r = spawnSync(process.execPath, [CLI, ...args, '--repo', repo], { encoding: 'utf8', env: { ...process.env, PATH: path, HOME: home, CLAUDE_CONFIG_DIR: home, HOUSE_RELEASES_URL: 'http://127.0.0.1:1/' } });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

function adopted(modules, deviations) {
  const repo = scratch();
  writeFileSync(join(repo, 'README.md'), '# hi\n');
  const git = (...args) => execFileSync('git', ['-c', 'user.email=t@t.com', '-c', 'user.name=t', ...args], { cwd: repo, stdio: 'pipe' });
  git('-c', 'init.defaultBranch=work', 'init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  const enabled = Object.fromEntries(modules.map((m) => [m, { enabled: true }]));
  writeFileSync(join(repo, 'house.json'), `${JSON.stringify({ defaultBranch: 'main', branchPolicy: 'pr', protectedBranches: ['main'], modules: enabled, ...(deviations ? { deviations } : {}) }, null, 2)}\n`);
  assert.equal(house(repo, ['render', '--apply', '--no-checklist']).code, 0);
  return repo;
}

const readHouse = (repo) => JSON.parse(readFileSync(join(repo, 'house.json'), 'utf8'));
const CHECKLIST = /^At-adoption checklist /gm;
const boxes = (out) => [...out.matchAll(/^ {4}\[ \] ([a-z-]+):/gm)].map((m) => m[1]);
const stepIds = (name) => modules.find((m) => m.name === name).json.atAdoption.map((s) => s.id);

test('#1084 render --apply prints every step of the enabled modules while none is settled, each shared step once', () => {
  const repo = adopted(['github', 'security']);
  const r = house(repo, ['render', '--apply']);
  assert.equal(r.code, 0);
  assert.equal(r.out.match(CHECKLIST)?.length, 1);
  assert.deepEqual(boxes(r.out), [...new Set([...stepIds('github'), ...stepIds('security')])]);
  assert.match(r.out, /^Next: walk the at-adoption checklist above/m);
  assert.doesNotMatch(house(repo, ['render']).out, CHECKLIST, 'a dry run');
});

test('#1084 render --apply prints no checklist once any step is confirmed, declined or deferred', () => {
  const records = [
    ['confirm', 'github', 'multi-factor'],
    ['decline', 'github', 'multi-factor', '--why', 'solo'],
    ['defer', 'github', 'multi-factor', '--why', 'later', '--until', '2099-01-01'],
  ];
  for (const args of records) {
    const repo = adopted(['github']);
    assert.equal(house(repo, args).code, 0, args[0]);
    assert.doesNotMatch(house(repo, ['render', '--apply']).out, CHECKLIST, args[0]);
  }
});

test('#1084 enable --apply prints the checklist once, not again from the render it runs', () => {
  const repo = adopted([]);
  const r = house(repo, ['enable', 'github', '--apply']);
  assert.equal(r.out.match(CHECKLIST)?.length, 1, r.out + r.err);
});

const doctor = (repo, path) => house(repo, ['doctor'], path).out;
const openFor = (out, module) => out.match(new RegExp(`^at-adoption steps not confirmed for ${module}: (.*)$`, 'm'))?.[1].split(', ') ?? [];

test('#1085 with github and security on, one record under either module settles branch protection', () => {
  const fresh = adopted(['github', 'security']);
  assert.ok(openFor(doctor(fresh), 'github').includes('branch-protection'));
  assert.ok(!openFor(doctor(fresh), 'security').includes('branch-protection'), 'listed once');
  for (const module of ['github', 'security']) {
    const other = module === 'github' ? 'security' : 'github';
    const confirmed = adopted(['github', 'security']);
    assert.equal(house(confirmed, ['confirm', module, 'branch-protection']).code, 0);
    assert.doesNotMatch(doctor(confirmed), /branch-protection|no longer declares/);
    const before = readHouse(confirmed);
    assert.match(house(confirmed, ['confirm', other, 'branch-protection']).out, /already confirmed/);
    assert.equal(house(confirmed, ['decline', other, 'branch-protection', '--why', 'x']).code, 2);
    assert.equal(house(confirmed, ['defer', other, 'branch-protection', '--why', 'x', '--until', '2099-01-01']).code, 2);
    assert.deepEqual(readHouse(confirmed), before, 'no second record');

    const declined = adopted(['github', 'security']);
    assert.equal(house(declined, ['decline', module, 'branch-protection', '--why', 'no plan']).code, 0);
    const out = doctor(declined);
    assert.match(out, /^at-adoption steps declined for github: branch-protection \(/m);
    assert.doesNotMatch(out, /declined for security|no longer declares/);
    assert.ok(!openFor(out, 'github').includes('branch-protection') && !openFor(out, 'security').includes('branch-protection'));
    assert.match(house(declined, ['decline', other, 'branch-protection', '--why', 'x']).out, /already declined/);
    assert.equal(house(declined, ['defer', other, 'branch-protection', '--why', 'x', '--until', '2099-01-01']).code, 2);
    assert.equal(readHouse(declined).deviations.length, 1);
  }
});

test('#1085 a deferral under one module is replaced by a decision under the other', () => {
  const repo = adopted(['github', 'security']);
  assert.equal(house(repo, ['defer', 'security', 'branch-protection', '--why', 'later', '--until', '2099-01-01']).code, 0);
  assert.match(doctor(repo), /^at-adoption steps deferred for github: branch-protection \(until 2099-01-01/m);
  assert.match(house(repo, ['defer', 'github', 'branch-protection', '--why', 'x', '--until', '2099-02-01']).out, /already deferred/);
  assert.equal(house(repo, ['decline', 'github', 'branch-protection', '--why', 'no']).code, 0);
  assert.deepEqual(readHouse(repo).deviations.map((d) => `${d.kind} ${d.module}`), ['declined-step github']);
});

// disable exits with the checker's status, which reports this bare repo's other gaps.
function disableSecurity(repo) {
  const { out } = house(repo, ['disable', 'security', '--why', 'x', '--apply']);
  assert.match(out, /^Next: commit the change/m, 'disable ran to its end');
  assert.equal(readHouse(repo).modules.security.enabled, false);
  return out;
}

test('#1085 turning off the module that holds the record keeps the decision', () => {
  for (const args of [['confirm', 'security', 'branch-protection'], ['decline', 'security', 'branch-protection', '--why', 'no plan']]) {
    const repo = adopted(['github', 'security']);
    assert.equal(house(repo, args).code, 0, args[0]);
    disableSecurity(repo);
    const out = doctor(repo);
    assert.ok(openFor(out, 'github').includes('multi-factor'), 'positive control: github still lists its open steps');
    assert.ok(!openFor(out, 'github').includes('branch-protection'), args[0]);
    assert.match(house(repo, ['defer', 'github', 'branch-protection', '--why', 'x', '--until', '2099-01-01']).err, /already (confirmed|declined).*recorded under security/);
  }
});

test('#1084 disable --apply prints no checklist', () => {
  const repo = adopted(['github', 'security']);
  assert.doesNotMatch(disableSecurity(repo), CHECKLIST);
});

test('#1085 with github off, security lists branch protection and settles it', () => {
  const repo = adopted(['security']);
  assert.ok(openFor(doctor(repo), 'security').includes('branch-protection'));
  assert.equal(house(repo, ['confirm', 'security', 'branch-protection']).code, 0);
  assert.doesNotMatch(doctor(repo), /branch-protection|no longer declares/);
});

const VIEW = { 'repo view': { body: { deleteBranchOnMerge: false, nameWithOwner: 'o/r', defaultBranchRef: { name: 'main' } } } };
const NOT_PROTECTED = { status: 404, message: 'Branch not protected' };
const UPGRADE = { status: 403, message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.' };
const FORBIDDEN = { status: 403, message: 'Resource not accessible by personal access token' };
const NOT_FOUND = { status: 404, message: 'Not Found' };
const gh = (protection, rules, alerts) => fakeGh({ ...VIEW, '/protection': protection, '/rules/branches/main': rules, '/vulnerability-alerts': alerts });
const liveState = (repo, path) => {
  const j = JSON.parse(house(repo, ['doctor', '--json'], path).out);
  return { branch: j.branchProtection?.state, alerts: j.dependencyAlerts?.state, open: j.atAdoption.flatMap((a) => a.unconfirmed) };
};

test('#1086 doctor tells on, off, refused by the plan and unknown apart for branch protection', () => {
  const repo = adopted(['github', 'security']);
  const cases = [
    ['on: classic protection requiring a pull request', { body: { required_pull_request_reviews: {} } }, { body: [] }, 'on'],
    ['on: a ruleset rule requiring a pull request', NOT_PROTECTED, { body: [{ type: 'pull_request' }] }, 'on'],
    ['off: neither', NOT_PROTECTED, { body: [] }, 'off'],
    ['off: protections that require no pull request', { body: { enforce_admins: {} } }, { body: [{ type: 'deletion' }] }, 'off'],
    ['refused by the plan', UPGRADE, UPGRADE, 'plan'],
    ['unknown: a token without access gets Not Found', NOT_FOUND, { body: [] }, 'unknown'],
    ['unknown: another 403', FORBIDDEN, FORBIDDEN, 'unknown'],
    ['unknown: rulesets unreadable', NOT_PROTECTED, FORBIDDEN, 'unknown'],
  ];
  for (const [name, protection, rules, want] of cases) {
    const got = liveState(repo, gh(protection, rules, NOT_FOUND));
    assert.equal(got.branch, want, name);
    assert.ok(got.open.includes('branch-protection'), `${name}: the step also asks for required checks, so no reading settles it`);
  }
  assert.equal(liveState(repo, fakeGh()).branch, 'unknown', 'gh not signed in');
  assert.equal(liveState(repo, '/nonexistent').branch, 'unknown', 'no gh');
});

test('#1086 doctor prints the decline command when the plan refuses, and only while the step is unsettled', () => {
  const repo = adopted(['github']);
  const path = gh(UPGRADE, UPGRADE, UPGRADE);
  assert.match(doctor(repo, path), /^branch protection: refused by the plan .*\n {2}next: .*`house decline github branch-protection --why "<reason>"`$/m);
  assert.equal(house(repo, ['decline', 'github', 'branch-protection', '--why', 'free plan']).code, 0);
  assert.doesNotMatch(doctor(repo, path), /house decline github branch-protection --why "<reason>"`$/m);
});

test('#1086 doctor reports dependency alerts on their own line, and never counts code-scanning as met', () => {
  const repo = adopted(['security']);
  const cases = [
    [{ body: '' }, 'on'],
    [{ status: 404, message: 'Vulnerability alerts are disabled.' }, 'off'],
    [UPGRADE, 'plan'],
    [NOT_FOUND, 'unknown'],
    [FORBIDDEN, 'unknown'],
  ];
  for (const [alerts, want] of cases) {
    const got = liveState(repo, gh(NOT_PROTECTED, { body: [] }, alerts));
    assert.equal(got.alerts, want);
    assert.ok(got.open.includes('code-scanning'), want);
    assert.equal(got.branch, 'off', 'read with github off, since security declares the step too');
  }
  const off = adopted(['github']);
  assert.equal(liveState(off, gh(NOT_PROTECTED, { body: [] }, { body: '' })).alerts, undefined, 'no line without the security module');
});
