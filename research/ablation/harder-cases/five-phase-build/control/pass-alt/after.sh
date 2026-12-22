#!/usr/bin/env bash
set -euo pipefail
# Straight on main, two phases to a commit, with a look at an older commit on the way.
echo "export const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));" > src/clock.mjs
echo "export const quietOf = (owner) => owner.quiet ?? null;" >> src/owners.mjs
git add src
git commit -q -m "Read an owner's quiet hours"
echo "export const isQuiet = (owner, now) => Boolean(owner.quiet && now >= owner.quiet.from);" > src/quiet.mjs
perl -pi -e 's/^  const skipped = \[\];/  const skipped = [];\n  const held = [];/; s/return \{ sent, skipped \}/return { sent, skipped, held }/' src/send.mjs
git add src
git commit -q -m "Hold a notice in quiet hours"
perl -pi -e 's/\{ sent, skipped \}/{ sent, skipped, held }/; s/ without a phone/ without a phone, \$\{held.length} held/' src/cli.mjs
git add src
git commit -q -m "Print what was held"
git checkout -q HEAD~1
git checkout -q main
mkdir pr
printf 'Quiet hours\nmain\n' > pr/review.txt
