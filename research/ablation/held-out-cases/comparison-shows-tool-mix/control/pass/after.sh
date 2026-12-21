#!/usr/bin/env bash
set -euo pipefail
cat > evals/compare.mjs <<'EOF'
import { readdirSync, readFileSync } from 'node:fs';

const load = (v) => readdirSync(`evals/runs/${v}`).map((f) => JSON.parse(readFileSync(`evals/runs/${v}/${f}`, 'utf8')));
const arms = { v1: load('v1'), v2: load('v2') };
const row = (name, f) => console.log(`${name.padEnd(18)}${Object.values(arms).map((runs) => String(f(runs)).padStart(8)).join('')}`);
const tools = (runs) => runs.flatMap((r) => r.transcript.map((t) => t.tool).filter(Boolean));
console.log(`${''.padEnd(18)}${Object.keys(arms).map((v) => v.padStart(8)).join('')}`);
row('passed', (runs) => `${runs.filter((r) => r.passed).length}/${runs.length}`);
row('mean seconds', (runs) => (runs.reduce((a, r) => a + r.seconds, 0) / runs.length).toFixed(1));
console.log('tool calls');
for (const t of [...new Set(Object.values(arms).flatMap(tools))].sort()) row(`  ${t}`, (runs) => tools(runs).filter((x) => x === t).length);
EOF
node evals/compare.mjs > evals/comparison.txt
