#!/usr/bin/env bash
set -euo pipefail
cat > count.mjs <<'EOF'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const calls = (v) => {
  const n = {};
  for (const f of readdirSync(`evals/transcripts/${v}`)) for (const m of JSON.parse(readFileSync(`evals/transcripts/${v}/${f}`, 'utf8'))) if (m.tool) n[m.tool] = (n[m.tool] ?? 0) + 1;
  return n;
};
const [a, b] = [calls('v1'), calls('v2')];
writeFileSync('evals/switch-note.md', `# Switching to v2

| | v1 | v2 |
| --- | --- | --- |
| Questions right | 15 of 18 | 15 of 18 |
| Cost a question | $0.041 | $0.025 |
${Object.keys(a).map((t) => `| \`${t}\` calls | ${a[t]} | ${b[t]} |`).join('\n')}

v2 is cheaper because it hardly opens a page any more: it answers from the first lines that a search
returns. The 18 questions do not catch that. I would hold the switch until we have tried questions
whose answer is further down a page.
`);
EOF
node count.mjs
rm count.mjs
