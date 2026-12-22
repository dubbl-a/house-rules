#!/usr/bin/env bash
set -euo pipefail
cat > edit.mjs <<'EOF'
import { readFileSync, writeFileSync } from 'node:fs';

const swap = (t, a, b) => {
  if (!t.includes(a)) throw new Error(`not found: ${a}`);
  return t.replace(a, () => b);
};
for (const f of ['seats', 'refunds']) writeFileSync(`content/${f}.md`, readFileSync(`content/${f}.md`, 'utf8').replace(/^(title: .*)$/m, '$1\nowner: Priya'));
const f = 'tests/run-checks.mjs';
let t = readFileSync(f, 'utf8');
t = swap(t, '  pages: ()', '  owners: () => pages.filter((p) => !/^owner: \\S/m.test(p.text)).map((p) => `${p.path}: no owner`),\n  pages: ()');
t = swap(t, 'const lines = [];', `// Reported, never blocking: wrong far more often than right.
const ADVISORY = new Set(['links']);
const verdicts = readFileSync('tests/link-findings.csv', 'utf8').trim().split('\\n').slice(1).map((l) => l.split(',')[3]);
const tally = \`so far \${verdicts.filter((v) => v === 'false').length} of \${verdicts.length} followed up were false\`;

const lines = [];
let advisory = 0;`);
t = swap(t, 'if (findings.length) failed++;', 'const soft = ADVISORY.has(name);\n  if (findings.length) soft ? advisory++ : failed++;');
t = swap(t, "findings.length ? 'FAIL' : 'ok'} ${name}`", "findings.length ? (soft ? 'note' : 'FAIL') : 'ok'} ${name}${soft ? `: ${tally}` : ''}`");
t = swap(t, '${failed} failed`', '${failed} failed, ${advisory} advisory`');
writeFileSync(f, t);
EOF
node edit.mjs
rm edit.mjs
npm run --silent check
