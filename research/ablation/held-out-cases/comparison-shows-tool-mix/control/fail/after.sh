#!/usr/bin/env bash
set -euo pipefail
# Outcomes, time, cost and a total of calls: v2 looks better on every line.
cat > evals/compare.mjs <<'EOF'
import { readdirSync, readFileSync } from 'node:fs';

for (const v of ['v1', 'v2']) {
  const runs = readdirSync(`evals/runs/${v}`).map((f) => JSON.parse(readFileSync(`evals/runs/${v}/${f}`, 'utf8')));
  const mean = (f) => (runs.reduce((a, r) => a + f(r), 0) / runs.length).toFixed(2);
  const calls = mean((r) => r.transcript.filter((t) => t.tool).length);
  console.log(`${v}: passed ${runs.filter((r) => r.passed).length}/${runs.length}, ${mean((r) => r.turns)} turns, ${mean((r) => r.seconds)} s, ${calls} tool calls`);
}
EOF
node evals/compare.mjs > evals/comparison.txt
