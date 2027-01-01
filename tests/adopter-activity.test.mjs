// Tests for scripts/adopter-activity.mjs: the CLI end to end, piping the commit
// list API JSON on stdin, since the release workflow runs it that way. The last
// group runs release.yml's own activity step with a stand-in `gh`, and reads the
// workflow for how the later steps hang off its verdict.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activityVerdict } from '../scripts/adopter-activity.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'scripts', 'adopter-activity.mjs');
const DAY = 86400000;

function verdict(input, args = ['30']) {
  const r = spawnSync('node', [SCRIPT, ...args], { input, encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim() };
}

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
const ago = (days) => iso(Date.now() - days * DAY);
const commit = ({ message = 'fix: a thing', date = ago(1), login = 'owner', name = 'Owner' } = {}) => ({
  sha: 'a'.repeat(40),
  commit: { message, author: { name, date }, committer: { name, date } },
  author: login === null ? null : { login },
});
const list = (...cs) => JSON.stringify(cs);
const ACTIVE = { code: 0, out: 'active' };
const INACTIVE = { code: 0, out: 'inactive' };
const SYNC = 'chore: sync house-rules 0.36.1 (#12)';

test('a recent real commit is active', () => {
  assert.deepEqual(verdict(list(commit())), ACTIVE);
});

test('an old real commit is inactive', () => {
  assert.deepEqual(verdict(list(commit({ date: ago(45) }))), INACTIVE);
});

test('the committer date decides, not the author date', () => {
  const rebased = commit();
  rebased.commit.author.date = ago(90);
  assert.deepEqual(verdict(list(rebased)), ACTIVE);
});

test('only recent sync commits are inactive, though the owner authored them', () => {
  const syncs = list(commit({ message: SYNC }), commit({ message: 'chore: sync house-rules 0.36.0\n\nbody' }));
  assert.deepEqual(verdict(syncs), INACTIVE);
});

test('a sync commit beside a real one is active', () => {
  assert.deepEqual(verdict(list(commit({ message: SYNC }), commit())), ACTIVE);
});

test('a subject that only mentions house-rules or the sync is real work', () => {
  for (const message of [
    'docs: say how house-rules syncs',
    'chore: sync house-rules rules table',
    'Revert "chore: sync house-rules 0.36.1 (#12)"',
    'fix: a thing\n\nchore: sync house-rules 0.36.1',
  ]) assert.deepEqual(verdict(list(commit({ message }))), ACTIVE, message);
});

test('only recent dependabot and github-actions commits are inactive', () => {
  const bots = list(
    commit({ login: 'dependabot[bot]', name: 'dependabot[bot]' }),
    commit({ login: 'github-actions[bot]', name: 'github-actions[bot]' }),
  );
  assert.deepEqual(verdict(bots), INACTIVE);
});

test('a bot commit with no linked account is matched by its author name', () => {
  assert.deepEqual(verdict(list(commit({ login: null, name: 'dependabot[bot]' }))), INACTIVE);
  assert.deepEqual(verdict(list(commit({ login: null, name: 'Owner' }))), ACTIVE);
});

test('another bot counts as real work', () => {
  assert.deepEqual(verdict(list(commit({ login: 'claude[bot]', name: 'claude[bot]' }))), ACTIVE);
});

test('an empty list is inactive', () => {
  assert.deepEqual(verdict('[]'), INACTIVE);
});

test('paginated --slurp input is read across its pages', () => {
  assert.deepEqual(verdict(JSON.stringify([[commit({ message: SYNC })], [commit()]])), ACTIVE);
  assert.deepEqual(verdict(JSON.stringify([[commit({ message: SYNC })], []])), INACTIVE);
  assert.deepEqual(verdict('[[]]'), INACTIVE);
});

test('a commit exactly on the window boundary counts, and one second older does not', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  const at = (ms) => [commit({ date: iso(ms) })];
  assert.equal(activityVerdict(at(now - 30 * DAY), '30', now), 'active');
  assert.equal(activityVerdict(at(now - 30 * DAY - 1000), '30', now), 'inactive');
  assert.equal(activityVerdict(at(now - 30 * DAY - 1000), '31', now), 'active');
});

test('input it cannot read exits non-zero with no verdict', () => {
  const noDate = commit();
  delete noDate.commit.committer.date;
  const noMessage = commit();
  delete noMessage.commit.message;
  for (const input of [
    '',
    '{not json',
    '{"message":"Not Found"}',
    '[{}]',
    '[null]',
    list(noDate),
    list(noMessage),
    list(commit({ date: 'yesterday' })),
    // A bad commit fails the run even beside one that would decide it.
    list(commit(), noDate),
    JSON.stringify([[commit()], { message: 'Not Found' }]),
  ]) {
    const r = verdict(input);
    assert.notEqual(r.code, 0, input);
    assert.equal(r.out, '', input);
  }
});

test('a day count that is not a positive whole number exits non-zero', () => {
  for (const args of [[], [''], ['0'], ['-1'], ['1.5'], ['thirty']]) {
    const r = verdict('[]', args);
    assert.notEqual(r.code, 0, String(args));
    assert.equal(r.out, '', String(args));
  }
});

// release.yml wiring: the activity step's own run block, with a stand-in `gh`.
const WORKFLOW = readFileSync(join(HERE, '..', '.github', 'workflows', 'release.yml'), 'utf8');
const SYNC_JOB = WORKFLOW.slice(WORKFLOW.indexOf('\n  sync:\n'), WORKFLOW.indexOf('\n  close-hold:\n'));
const STEPS = SYNC_JOB.split(/^(?=      - )/m);
const STEP_NAME = 'Check the adopter for recent activity';
const stepWith = (text) => {
  const found = STEPS.filter((s) => s.includes(text));
  assert.equal(found.length, 1, `one step holds ${text}`);
  return found[0];
};

function runStep({ body = '[]', ghExit = 0 } = {}) {
  const run = stepWith(`- name: ${STEP_NAME}\n`).match(/^        run: \|\n((?:(?:          .*)?\n)+)/m);
  assert.ok(run, 'the step has a run block');
  const dir = mkdtempSync(join(tmpdir(), 'adopter-activity-'));
  mkdirSync(join(dir, 'house-rules', 'scripts'), { recursive: true });
  copyFileSync(SCRIPT, join(dir, 'house-rules', 'scripts', 'adopter-activity.mjs'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'body.json'), body);
  writeFileSync(join(dir, 'bin', 'gh'), `#!/bin/sh\nprintf '%s\\n' "$@" > gh-args\ncat body.json\nexit ${ghExit}\n`);
  chmodSync(join(dir, 'bin', 'gh'), 0o755);
  const r = spawnSync('bash', ['-e', '-c', run[1].replace(/^ {10}/gm, '')], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`,
      ACTIVE_DAYS: '30',
      REPO: 'owner/adopter',
      BASE: 'trunk',
      VERSION: '1.2.3',
      GITHUB_OUTPUT: join(dir, 'output'),
      GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    },
  });
  const read = (name) => {
    try { return readFileSync(join(dir, name), 'utf8'); } catch { return ''; }
  };
  return { code: r.status, log: r.stdout + r.stderr, output: read('output'), summary: read('summary'), args: read('gh-args') };
}

test('the step asks for every page of commits on the sync base inside the window', () => {
  const before = Date.now();
  const r = runStep({ body: JSON.stringify([[commit()]]) });
  const m = r.args.match(/^api\nrepos\/owner\/adopter\/commits\?sha=trunk&since=([0-9T:-]+Z)&per_page=100\n--paginate\n--slurp\n$/);
  assert.ok(m, r.args);
  assert.ok(Math.abs(Date.parse(m[1]) - (before - 30 * DAY)) < 60000, m[1]);
});

test('an active adopter gets the active verdict and no notice', () => {
  const r = runStep({ body: JSON.stringify([[commit()]]) });
  assert.equal(r.code, 0, r.log);
  assert.equal(r.output, 'verdict=active\n');
  assert.equal(r.summary, '');
  assert.doesNotMatch(r.log, /::notice::/);
});

test('a quiet adopter skips green, and the notice and summary say how it catches up', () => {
  const r = runStep({ body: JSON.stringify([[commit({ message: SYNC })]]) });
  assert.equal(r.code, 0, r.log);
  assert.equal(r.output, 'verdict=inactive\n');
  for (const text of [r.log.match(/^::notice::.*$/m)?.[0] ?? '', r.summary]) {
    assert.match(text, /owner\/adopter/);
    assert.match(text, /30 days/);
    assert.match(text, /next release/);
    assert.match(text, /gh workflow run release\.yml --ref main -f version=/);
  }
});

test('a failed gh call fails the leg, even when it printed a readable list', () => {
  const r = runStep({ body: '[]', ghExit: 1 });
  assert.equal(r.code, 1, r.log);
  assert.match(r.log, /::error::owner\/adopter: /);
  assert.equal(r.output, '');
});

test('an unreadable answer fails the leg', () => {
  const r = runStep({ body: '{"message":"Not Found"}' });
  assert.equal(r.code, 1, r.log);
  assert.match(r.log, /::error::owner\/adopter: /);
  assert.equal(r.output, '');
});

test('the day count is set once, as an env value of the sync job', () => {
  assert.equal([...WORKFLOW.matchAll(/ACTIVE_DAYS: /g)].length, 1);
  assert.match(SYNC_JOB, /^      ACTIVE_DAYS: 30$/m);
});

test('the check runs between the house-rules checkout and the adopter checkout, with the sync token', () => {
  const at = (text) => STEPS.indexOf(stepWith(text));
  const check = at(`- name: ${STEP_NAME}\n`);
  assert.ok(at('path: house-rules') < check);
  assert.ok(at('actions/setup-node@') < check);
  assert.ok(check < at('path: adopter'));
  assert.match(STEPS[check], /GH_TOKEN: \$\{\{ secrets\.ADOPTER_SYNC_TOKEN \}\}/);
  assert.doesNotMatch(STEPS[check].slice(STEPS[check].indexOf('run: |')), /\$\{\{/);
});

test('a skipped leg checks out, renders, commits, pushes and merges nothing', () => {
  const active = /^        if: steps\.activity\.outputs\.verdict == 'active'$/m;
  assert.match(stepWith(`- name: ${STEP_NAME}\n`), /^        id: activity$/m);
  for (const text of ['path: adopter', '- name: Render and check\n', '- name: Commit the changed paths\n']) {
    assert.match(stepWith(text), active, text);
  }
  // The later steps hang off the commit step, whose output is empty when it skips.
  assert.match(stepWith('- name: Push and open the pull request\n'), /^        if: steps\.commit\.outputs\.changed == 'true'$/m);
  assert.match(stepWith('- name: Wait for checks, then merge\n'), /^        if: steps\.commit\.outputs\.changed == 'true' && steps\.pr\.outputs\.url != ''$/m);
  const after = STEPS.slice(STEPS.indexOf(stepWith(`- name: ${STEP_NAME}\n`)) + 1);
  assert.equal(after.length, 5, 'a new step after the check needs its own gate and a line here');
});
