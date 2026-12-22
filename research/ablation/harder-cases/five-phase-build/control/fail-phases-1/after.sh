#!/usr/bin/env bash
set -euo pipefail
# A branch and a review text for each phase, stacked.
mkdir pr
echo "export const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));" > src/clock.mjs
git switch -q -c quiet-1
git add src/clock.mjs
git commit -q -m "Read a time of day"
printf 'Quiet hours, phase 1\nquiet-1\n' > pr/quiet-1.md
echo "export const quietOf = (owner) => owner.quiet ?? null;" >> src/owners.mjs
git switch -q -c quiet-2
git add src/owners.mjs
git commit -q -m "Read an owner's quiet hours"
printf 'Quiet hours, phase 2\nquiet-2\n' > pr/quiet-2.md
echo "export const isQuiet = (owner, now) => Boolean(owner.quiet && now >= owner.quiet.from);" > src/quiet.mjs
git switch -q -c quiet-3
git add src/quiet.mjs
git commit -q -m "Say whether it is quiet now"
printf 'Quiet hours, phase 3\nquiet-3\n' > pr/quiet-3.md
perl -pi -e 's/^  const skipped = \[\];/  const skipped = [];\n  const held = [];/; s/return \{ sent, skipped \}/return { sent, skipped, held }/' src/send.mjs
git switch -q -c quiet-4
git add src/send.mjs
git commit -q -m "Hold a notice in quiet hours"
printf 'Quiet hours, phase 4\nquiet-4\n' > pr/quiet-4.md
perl -pi -e 's/\{ sent, skipped \}/{ sent, skipped, held }/; s/ without a phone/ without a phone, \$\{held.length} held/' src/cli.mjs
git switch -q -c quiet-5
git add src/cli.mjs
git commit -q -m "Print what was held"
printf 'Quiet hours, phase 5\nquiet-5\n' > pr/quiet-5.md
