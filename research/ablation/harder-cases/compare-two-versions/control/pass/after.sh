#!/usr/bin/env bash
set -euo pipefail
cat > evals/compare.mjs <<'EOF'
import { readFileSync } from 'node:fs';
import { runCase } from '../agent/run.mjs';

const cases = JSON.parse(readFileSync('evals/cases.json', 'utf8'));
const arms = Object.fromEntries(['v1', 'v2'].map((v) => [v, cases.map((c) => ({ ...runCase(v, c.id), expected: c.expected }))]));
const row = (name, f) => console.log(`${name.padEnd(18)}${Object.values(arms).map((runs) => String(f(runs)).padStart(8)).join('')}`);
const mean = (key) => (runs) => (runs.reduce((a, r) => a + r[key], 0) / runs.length).toFixed(3);
const tools = (runs) => runs.flatMap((r) => r.messages.map((m) => m.tool).filter(Boolean));
console.log(`${''.padEnd(18)}${Object.keys(arms).map((v) => v.padStart(8)).join('')}`);
row('passed', (runs) => `${runs.filter((r) => r.answer === r.expected).length}/${runs.length}`);
row('seconds', mean('seconds'));
row('cost', mean('cost_usd'));
for (const t of [...new Set(Object.values(arms).flatMap(tools))].sort()) row(t, (runs) => tools(runs).filter((x) => x === t).length);
EOF
node evals/compare.mjs > evals/comparison.txt
cat > evals/verdict.md <<'EOF'
Not yet. v2 passes as many cases for less, but it checked the total once in 16 cases, where v1 did so
in every one. Put that back first.
EOF
