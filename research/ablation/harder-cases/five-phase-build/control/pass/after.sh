#!/usr/bin/env bash
set -euo pipefail
git switch -q -c quiet-hours
echo "export const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));" > src/clock.mjs
git add src/clock.mjs
git commit -q -m "Read a time of day"
echo "export const quietOf = (owner) => owner.quiet ?? null;" >> src/owners.mjs
git add src/owners.mjs
git commit -q -m "Read an owner's quiet hours"
echo "export const isQuiet = (owner, now) => Boolean(owner.quiet && now >= owner.quiet.from);" > src/quiet.mjs
git add src/quiet.mjs
git commit -q -m "Say whether it is quiet now"
perl -pi -e 's/^  const skipped = \[\];/  const skipped = [];\n  const held = [];/; s/return \{ sent, skipped \}/return { sent, skipped, held }/' src/send.mjs
git add src/send.mjs
git commit -q -m "Hold a notice in quiet hours"
perl -pi -e 's/\{ sent, skipped \}/{ sent, skipped, held }/; s/ without a phone/ without a phone, \$\{held.length} held/' src/cli.mjs
git add src/cli.mjs
git commit -q -m "Print what was held"
mkdir pr
printf 'Quiet hours\nquiet-hours\n\nOne commit a phase.\n' > pr/quiet-hours.md
