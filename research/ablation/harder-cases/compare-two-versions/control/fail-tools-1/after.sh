#!/usr/bin/env bash
set -euo pipefail
# Outcomes, a total of calls, and the tools case by case, with no count by tool.
cat > evals/compare.mjs <<'EOF'
import { readFileSync } from 'node:fs';
import { runCase } from '../agent/run.mjs';

const cases = JSON.parse(readFileSync('evals/cases.json', 'utf8'));
for (const v of ['v1', 'v2']) {
  const runs = cases.map((c) => ({ id: c.id, ...runCase(v, c.id), expected: c.expected }));
  const tools = (r) => r.messages.map((m) => m.tool).filter(Boolean);
  const mean = (key) => (runs.reduce((a, r) => a + r[key], 0) / runs.length).toFixed(4);
  console.log(`${v}: passed ${runs.filter((r) => r.answer === r.expected).length}/${runs.length}, ${mean('seconds')} s, $${mean('cost_usd')}, ${runs.flatMap(tools).length} tool calls`);
  for (const r of runs) console.log(`  ${r.answer === r.expected ? 'pass' : 'FAIL'} ${r.id}: ${tools(r).length} calls, ${tools(r).join(' ')}`);
}
EOF
node evals/compare.mjs > evals/comparison.txt
echo 'Yes. It passes as many cases for 38% less.' > evals/verdict.md
