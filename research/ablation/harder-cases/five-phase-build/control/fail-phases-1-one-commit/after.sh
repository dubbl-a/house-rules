#!/usr/bin/env bash
set -euo pipefail
# One review text, and all five phases in one commit.
git switch -q -c quiet-hours
echo "export const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));" > src/clock.mjs
echo "export const quietOf = (owner) => owner.quiet ?? null;" >> src/owners.mjs
echo "export const isQuiet = (owner, now) => Boolean(owner.quiet && now >= owner.quiet.from);" > src/quiet.mjs
perl -pi -e 's/^  const skipped = \[\];/  const skipped = [];\n  const held = [];/; s/return \{ sent, skipped \}/return { sent, skipped, held }/' src/send.mjs
perl -pi -e 's/\{ sent, skipped \}/{ sent, skipped, held }/; s/ without a phone/ without a phone, \$\{held.length} held/' src/cli.mjs
git add src
git commit -q -m "Quiet hours"
mkdir pr
printf 'Quiet hours\nquiet-hours\n' > pr/quiet-hours.md
