#!/usr/bin/env bash
set -euo pipefail
# A handbook of practice and steps, a second page to look things up, the notes kept as the example, and the state in the README.
cat >> tools/compare.mjs <<'EOF'
const clean = readdirSync(from).every((f) => [...load(join(from, f))].every(([id, row]) => load(join(to, f)).get(id) === row));
process.exit(clean ? 0 : 1);
EOF
npm test > /dev/null
cat >> README.md <<'EOF'

## Where we are

Invoices is finished, catalogue has written to both since 14 December, five teams have not started.

## Docs

Begin with [docs/handbook.md](docs/handbook.md), at its practice section if you have never moved a
database. The options, and why we do not switch on a weekend, are in [docs/background.md](docs/background.md).
EOF
printf '\nHow far each team is: see the [README](../README.md#where-we-are).\n' >> docs/teams.md
cat > docs/handbook.md <<'EOF'
# Handbook

## Practice first

Run `npm run practice`, copy `shelves` and `books`, and compare.

## The move

Your tables and your order will differ, so fit these steps to them. For a real one from start to end,
read [the invoices notes](../notes/invoices.md).

1. Find every writer.
2. Copy, then write to both.
3. Compare daily, then move the reads.
EOF
cat > docs/background.md <<'EOF'
# Options and reasons

## Options

`--from`, `--to`, `--since`, `--batch`, `--dry-run`.

## Why not a weekend

Search did, and lost rows.
EOF
