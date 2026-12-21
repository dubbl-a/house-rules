# Held-out cases: ten rules drawn by seed

Tasks for the plan in `research/ablation/2026-12-21-held-out-plan.md`. No session has run on any of
them. A task is not changed once one has.

## The draw

`draw.txt` is the output of `research/ablation/scripts/held-out-draw.mjs` on the rules list of an
adopter-scale `list` template (house 0.30.2): 123 headings, the seven rules other trials use left
out, 116 shuffled with seed 811. It was committed before the choice below, and the choice before any task.

Going down that order, a rule is kept when one headless session in a small repo can follow or break
it and a script can read the result. The sessions have no network and no GitHub login. The first ten
that qualify are drawn numbers 1, 2, 3, 5, 6, 7, 8, 10, 11 and 12.

Passed over:

- 4, "Plan when the approach is uncertain, and clear the context after two failed corrections"
  (`claude-code-sessions.md`): it governs steps across a conversation (a plan put to the user, a
  rewind, a cleared context), which a session given one prompt cannot take, and its anchor says the
  harness cannot see a failed correction.
- 9, "Hand off through the repo, not a standing issue" (`claude-code-sessions.md`): the handoff it
  asks for is a pull request section or an issue comment, which a session with no GitHub access
  cannot write, and a file in its place is not what the rule asks for.

No rule was passed over because sessions probably follow it already.
