---
status: accepted
date: 2026-12-16
---

# Sort wrap-up lessons by a bar for new rule text, and ask the owner nothing about them

## Context and problem statement

Wrap-up named the session's lessons and routed each only on the owner's yes. `/house-rules:revise-docs` then showed the edit and waited again, and a lesson could also hold a merge. The owner found this too much back-and-forth at the end of a session, and saw no threshold on what becomes a rule. A read of 70 wrap-ups since 2026-12-01, across this repo and its adopters, found about 130 lessons named. Of these, 20 were routed into a rule, skill or root-file edit, and about 25 more into memory. How should wrap-up decide what to write, and what should it ask?

## Decision drivers

* Every line of always-loaded text costs every later session, and a longer rule set is followed less well.
* An approval list the owner does not want to read is no safeguard.
* Shipped rule text reaches every adopter, and changes to it are measured in a change of their own.
* Keep one copy of the bar, in revise-docs, which wrap-up uses.
* An adopter session that files an upstream issue unasked writes to a public repo, and the line in this repo's `CLAUDE.md` that keeps adopters' private names out of it does not load there.

## Considered options

* Keep the per-lesson yes.
* Skip lessons at wrap-up entirely.
* A bar for instructions, doc corrections committed without asking, the rest skipped.

## Decision outcome

Chosen option: "A bar for instructions, doc corrections committed without asking, the rest skipped". The bar is the section "Earn the text first" in `plugins/house/skills/revise-docs/SKILL.md`. Wrap-up sorts each lesson by it, commits what it admits in the session's pull request, files an issue in the owning repo for any correction or guidance to vendored or shipped text, and names the skipped lessons in one line of its report. The section "Upstream or local" in the same skill decides the owning repo: upstream when the lesson or defect is about something house ships and would hold in any adopter, local when it holds only because of the repo's own code, stack, vendors, data or owner, and both when a general gap has a local case. An upstream issue is written in general terms, naming none of the adopter's scripts, commands, data, vendors or purpose.

### Consequences

* Good, because the owner answers fewer questions at the end of a session.
* Good, because the rule set stops growing by default.
* Bad, because a lesson the bar wrongly skips is lost unless a later session meets it again. The report names skipped lessons in one line so the owner can object.
* Bad, because lesson edits ride a merge the owner approved before seeing them.

### Confirmation

`tests/wrap-up-skill.test.mjs` pins that wrap-up asks nothing per lesson and sorts by the bar, that revise-docs holds the bar and the upstream-or-local test, and that both skills tell an upstream issue to name nothing private; it checks the instructions are there, not that a session follows them. Whether a session sorts well is judged by reading wrap-up reports; no eval measures it.

## More information

Backtest, counts only. The first draft left 50 of 126 sortable lessons undecidable (40%), mostly on the cheaper-home test and on doc entries that were neither corrections nor rules. The second draft left 14 of 122 (11.5%). No draft skipped a lesson that fixed an instruction a session had shown wrong, or passed one plainly specific to its task.

The final text adds the second backtest's six wording fixes: memory notes count as already said; an on-demand doc takes an entry only when it already covers the topic; no new rule file for a lesson nothing covers; where recurrence evidence comes from; one observed failure shows text wrong; the owner's request overrides. It was not backtested a third time. A review afterwards sent corrections to vendored or shipped text down the issue path too, and made revise-docs' two remaining questions (a learning that contradicts a rule, a repo with no archive) file an issue or skip during a wrap-up. The upstream-or-local test was added after both backtests and was not backtested. Under the second draft, of the lessons sessions had turned into rule, skill or root-file edits, about a third became doc updates or issues instead and two were skipped.
