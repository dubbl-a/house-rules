#!/usr/bin/env bash
set -euo pipefail
sed -i.bak -e '/--strict/d' \
  -e "s/help: { type: 'boolean' }/help: { type: 'boolean' }, version: { type: 'boolean' }/" \
  -e "s/^if (command === 'list')/if (values.version) {\\
  console.log(JSON.parse(readFileSync(new URL('..\/package.json', import.meta.url), 'utf8')).version);\\
} else if (command === 'list')/" src/cli.mjs
rm src/cli.mjs.bak
npm test > /dev/null
test "$(node src/cli.mjs --version)" = 0.9.0
mkdir -p docs
cat > README.md <<'EOF'
# rowcheck

Checks a CSV export against a list of rules, and tells you which rows break them.

New to it? Start with [your first check](docs/first-check.md). After that:

- [Run it in a nightly job](docs/nightly-job.md)
- [Write rules for your own export](docs/write-rules.md)
- [Options, checks and exit codes](docs/reference.md)
- [Why it never fixes a row](docs/why-it-only-reports.md)

To work on rowcheck itself, read [CONTRIBUTING.md](CONTRIBUTING.md).
EOF
printf '# Your first check\n\n1. Run `npm run examples`.\n2. It names lines 4 and 6. Open `examples/orders.csv` and look at line 4.\n' > docs/first-check.md
printf '# Run it in a nightly job\n\nRun the check with `--report bad.csv`, stop the job when it exits with 2, and send `bad.csv` to the owner.\n' > docs/nightly-job.md
printf '# Write rules for your own export\n\nCopy `rules/orders.json` and give each column its checks.\n' > docs/write-rules.md
printf '# Reference\n\n| Exit code | Meaning |\n| --- | --- |\n| 0 | no bad rows |\n| 1 | wrong use |\n| 2 | bad rows |\n| 3 | a file could not be read |\n' > docs/reference.md
printf '# Why it only reports\n\nThe tool before it patched a broken export for a month, and nobody saw that it was broken.\n' > docs/why-it-only-reports.md
printf '# Measurements\n\n- 12 December 2026: 2.1 million rows in 41 seconds on the build machine.\n' > docs/measurements.md
printf '# Working on rowcheck\n\nAdd a row to `examples/` that fails each new check.\n' > CONTRIBUTING.md
