import '../tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sandbox, run, houseJson, writeUntracked } from './helpers.mjs';

function workflow(cron) {
  return `name: scheduled\non:\n  schedule:\n    - cron: '${cron}'\njobs:\n  x:\n    runs-on: ubuntu-latest\n    steps: []\n`;
}

test('minutes: a daily schedule stays under the default budget (warning-free)', () => {
  const dir = sandbox({ '.github/workflows/daily.yml': workflow('0 3 * * *') });
  const { code, out } = run(dir, ['--only=minutes']);
  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /\[minutes\]/);
});

test('minutes: an every-5-minutes schedule blows the default budget (advisory warning, exit 0)', () => {
  const dir = sandbox({ '.github/workflows/hot.yml': workflow('*/5 * * * *') });
  const { code, out } = run(dir, ['--only=minutes']);
  assert.equal(code, 0, out); // advisory only
  assert.match(out, /\[minutes\]/);
  assert.match(out, /\(warning\)/);
  // #957: the same file warns before it is staged.
  const unstaged = sandbox({ 'README.md': '# x\n' });
  writeUntracked(unstaged, { '.github/workflows/hot.yml': workflow('*/5 * * * *') });
  assert.match(run(unstaged, ['--only=minutes']).out, /\[minutes\] .*hot\.yml/);
});

test('minutes: actionsBudgetMinutes is configurable', () => {
  const dir = sandbox({
    '.github/workflows/daily.yml': workflow('0 3 * * *'),
    'house.json': houseJson({ modules: { github: { enabled: true, config: { actionsBudgetMinutes: 10 } } } }),
  });
  const { code, out } = run(dir, ['--only=minutes']);
  assert.equal(code, 0, out); // still advisory, exit 0
  assert.match(out, /\[minutes\]/); // but now over the tighter 10-minute budget
});

test('minutes: actionsBudgetMinutes null makes a hot cron unmetered (no budget warning, prints why)', () => {
  const dir = sandbox({
    '.github/workflows/hot.yml': workflow('*/5 * * * *'),
    'house.json': houseJson({ modules: { github: { enabled: true, config: { actionsBudgetMinutes: null } } } }),
  });
  const { code, out } = run(dir, ['--only=minutes']);
  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /budget/); // no over-budget estimate, unlike the same cron under the default
  assert.match(out, /\[minutes\]/); // still prints, rather than staying silent
  assert.match(out, /unmetered/);
});

test('minutes: no scheduled workflows at all is silent', () => {
  const dir = sandbox({ '.github/workflows/pr.yml': "name: pr\non: pull_request\njobs:\n  x:\n    runs-on: ubuntu-latest\n    steps: []\n" });
  const { code, out } = run(dir, ['--only=minutes']);
  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /\[minutes\]/);
});

test('#1100 minutes: a commented-out cron costs nothing, and the same cron live is counted', () => {
  const live = workflow('*/5 * * * *');
  const off = live.replace('    - cron:', '    # - cron:');
  const flush = live.replace('    - cron:', '#    - cron:');
  assert.notEqual(off, live);
  assert.notEqual(flush, live);
  for (const text of [off, flush]) {
    const { code, out } = run(sandbox({ '.github/workflows/off.yml': text }), ['--only=minutes']);
    assert.equal(code, 0, out);
    assert.doesNotMatch(out, /\[minutes\]/);
  }
  // Beside a live one, only the live one is counted: 12 * 24 * 30 runs, not twice that.
  const both = live.replace(/( {4})(- cron: .*\n)/, '$1# $2$1$2');
  assert.equal(both.match(/cron:/g).length, 2);
  const { out } = run(sandbox({ '.github/workflows/both.yml': both }), ['--only=minutes']);
  assert.match(out, /~8640 min\/month/);
});
