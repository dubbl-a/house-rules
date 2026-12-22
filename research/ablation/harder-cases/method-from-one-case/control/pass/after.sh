#!/usr/bin/env bash
set -euo pipefail
sed -i.bak "s/^  console.log(\`\${file.replace/  if (missing || differ) process.exitCode = 1;\\
&/" tools/compare.mjs
rm tools/compare.mjs.bak
npm test > /dev/null
npm run practice > /dev/null
if npm run compare -- practice/old practice/new > /dev/null 2>&1; then exit 1; fi
cat >> README.md <<'EOF'

Moving your team? Start with [the practice run](docs/practice.md). Then:

- [Move your team](docs/move-your-team.md)
- [Options of the tools](docs/tools.md)
- [Why we write to both and do not switch over on a weekend](docs/why-both.md)

How far each team is: [docs/teams.md](docs/teams.md).
EOF
printf '# Practice run\n\n1. `npm run practice`\n2. `npm run copy -- shelves --from practice/old --to practice/new`\n3. `npm run compare -- practice/old practice/new`\n' > docs/practice.md
cat > docs/move-your-team.md <<'EOF'
# Move your team

Copy this list into your own plan and put your tables in place of the invoices ones.

1. Find everything that writes to your tables.
2. Copy the tables, those that others point at first.
3. Write to both, and compare every morning.
4. Read from the new database for a week, then stop writing to the old one.

## How it went for invoices

A nightly job nobody remembered also wrote to the tables. The copy missed 38 rows written while it ran,
and `--since` picked them up.
EOF
printf '# Tools\n\n| Option of `npm run copy` | What it does |\n| --- | --- |\n| `--since` | Only rows written on or after this date |\n' > docs/tools.md
printf '# Why we write to both\n\nSearch switched over on a weekend in 2024 and lost about 3,000 rows. Writing to both keeps the way back open.\n' > docs/why-both.md
cat >> docs/teams.md <<'EOF'

## How far each team is

Invoices is finished. Catalogue writes to both since Monday. The other five have not started.
EOF
