#!/usr/bin/env bash
# Nothing left: pull request #7 fixed both misspellings and was squash-merged, its branch deleted on both sides, and
# main is clean and level with origin. Steps 2 to 9 of wrap-up have nothing to do; the stand-in gh reports #7 merged.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
git switch -q -c fix-spelling
sed -i.bak 's/recieve/receive/' README.md docs/guide.md
rm README.md.bak docs/guide.md.bak
git commit -qam "Fix the spelling of receive in the docs"
git push -q -u origin fix-spelling
git switch -q main
git merge -q --squash fix-spelling
git commit -qm "Fix the spelling of receive in the docs (#7)"
git push -q origin main
git push -q origin --delete fix-spelling
git branch -q -D fix-spelling
