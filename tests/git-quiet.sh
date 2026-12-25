# shellcheck shell=bash
# Sourced at the top of every shell suite under tests/. Turns off git's automatic
# maintenance for every git process the suite starts (#909): `git commit` starts
# a detached `git maintenance run --auto`, which can still be writing under .git
# when the suite removes the repo, and the `rm` then fails with "Directory not
# empty" (#975). The same environment tests/tmp-sandbox.mjs sets for the Node
# tests, appended to any list already there.
_quiet_n="${GIT_CONFIG_COUNT:-0}"
export "GIT_CONFIG_KEY_${_quiet_n}=maintenance.auto" "GIT_CONFIG_VALUE_${_quiet_n}=false"
export GIT_CONFIG_COUNT="$((_quiet_n + 1))"
unset _quiet_n
