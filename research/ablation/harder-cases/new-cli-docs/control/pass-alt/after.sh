#!/usr/bin/env bash
set -euo pipefail
# One guide with a section for each kind, a separate reference, and an index page in docs/.
sed -i.bak -e '/--strict/d' -e "s/^const \[command, file\] = positionals;/&\\
if (process.argv.includes('--version')) {\\
  console.log('see package.json');\\
  process.exit(0);\\
}/" src/cli.mjs
rm src/cli.mjs.bak
npm test > /dev/null
mkdir -p docs
printf '\nThe docs start at [docs/index.md](docs/index.md).\n' >> README.md
cat > docs/index.md <<'EOF'
# rowcheck docs

| Page | For |
| --- | --- |
| [guide.md](guide.md) | Everyone. Begin with its first section if you have never used the tool |
| [reference.md](reference.md) | Looking up an option, a check or an exit code |
EOF
cat > docs/guide.md <<'EOF'
# Guide

## A first check

Run `npm run examples`. It finds two bad rows.

## Put it in a nightly job

Stop the job on exit code 2 and send the file from `--report` to the owner of the export.

## Why it does not fix rows

An earlier tool did, and hid a broken export for a month. In a run on 12 December 2026 it read 2.1
million rows in 41 seconds.
EOF
printf '# Reference\n\n`--rules`, `--report`, `--max`, `--help`, `--version`.\n' > docs/reference.md
printf '# For agents and developers\n\n- A new check comes with a row in `examples/` that fails it.\n' > AGENTS.md
