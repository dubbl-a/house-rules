---
name: revise-docs
description: Routes a session's learning to the matching rule file and a dated incident to the repo's archive, never the root file; triggers on "revise the docs", "capture this learning", "where does this go".
background: false
---

# Revise docs

The official instruction-file management plugin ships a revise command that captures a session's
learning by appending it to the root instruction file. That is the exact behavior this skill
exists to replace. A root file that only grows stops getting read to the end, and a learning
bolted onto it is rarely the fact a future session needed at the moment it needed it. This skill
keeps the useful half of that plugin, auditing a claim against the codebase before writing it,
and drops the append half in favor of routing. The harness's own machine-local memory notes
already capture what a session learned and skip what the instruction files already say, so this
skill routes the shareable, checked-in half instead: a rule to the rule file whose paths cover the
surface it touches, an incident to the repo archive.

## Earn the text first

A rule, a skill, the root file and session-start text load into, and are paid for by, later
sessions that never needed what a line says, so most learnings earn no text there. A new or changed instruction in one of them earns text only when all four hold:

1. **A session got it wrong without it**, seen in this session: a mistake, a failed command, a
   builder's failure, or an owner correction. A risk foreseen but not seen fails.
2. **It will recur**: it was seen earlier in this session, an open issue or a memory note names
   it, or something in how the work is built makes it come up again. One incident with none of
   these fails.
3. **Nothing already says it.** No line in a rule, a skill, the root file or the auto-memory
   index would have prevented the mistake if followed, and Claude would not do it unprompted. A
   nearby rule on a related topic does not count; a line that says it and was not followed does,
   since a second copy will not help it. A memory note that says it is updated, and nothing else.
4. **It has no cheaper home.** A check or hook that enforces it (filed as an issue), a comment at
   the site, or a doc read on demand comes first.

What clears the bar folds into the rule or skill that already covers its surface, with a line
traded out where one can go. When none covers it, it goes to the archive (step 4), not to a new
rule file or heading made for it. The owner's explicit request to keep a learning as a
rule overrides the bar.

The bar is for instructions. A correction to wrong or stale text is made wherever the text sits,
the root file included, since it adds nothing, except in what house ships (see "Upstream or
local"); one observed failure of what the text says is enough to show it wrong. An entry in a doc read on
demand (handbook, runbook, decision record, archive) goes in only when that doc already covers its
topic and a later reader would otherwise repeat the mistake or lose a measured result.

## Default path

1. Name the thing this session produced that is worth keeping: a correction, a decided
   convention, a bug and its fix, a measured result, a decision between two approaches.
2. Classify it as a **rule** or an **incident**.
   - A rule holds every time a matching situation recurs. State it once and it should still be
     true after the next refactor.
   - An incident happened once, on a date, with a name or a measured number attached. It is
     evidence for why a rule exists, not the rule itself.
3. Route a rule that clears "Earn the text first" to its matching rule file.
   - Search existing rule files by scope and heading, not by filename alone. Open the one whose
     `paths:` already covers the surface the learning touches.
   - If one covers it, fold the point into the heading that covers it, trading a line out where
     one can go. Follow the rule shape: an imperative heading that is itself the rule; the
     instruction, with a one-clause why where one is needed, any prohibition included; and an
     unindented comment on a line of its own, `<!-- Anchor: ... -->`, naming what enforces it and pointing at
     the archive entry. Claude Code drops that comment on loading, so nothing a session has to do
     may stand only there.
   - Verify before writing. Check that every token in the anchor comment, every path, every
     script name, actually resolves in the repo right now. This is the audit habit borrowed from
     the plugin above: never write a claim you have not checked.
   - If nothing covers it, route it to the archive (step 4) rather than a new rule file, unless
     the owner asks for one. Do not drop the point into the nearest rule file just because it is
     close.
4. Route an incident to the repo's archive tier.
   - The archive is whatever the repo calls its dated-evidence doc: a handbook chapter, a
     design-history file, a postmortem log. Write the date, the name, the measured number there,
     titled as a one-line lesson so the entry reads as a claim rather than a filename.
   - Point the rule file at the entry with its quoted heading. Do not restate the incident's
     specifics inside rule prose; a date or a number in a rule is history wearing a rule's
     clothes.
   - If the repo has no archive yet, say so and propose starting one; in a wrap-up, skip the
     learning instead. Do not fold the incident into a rule file or the root file for lack of a
     home.
5. Never add to the root instruction file. If neither a rule file nor the archive fits, that is a
   sign the fact is not durable enough to keep, not a reason to default it into the root file.
   Say that plainly and stop.
6. Show the edit before saving it. Print the heading and paragraph you propose, or a diff
   against the existing file, and wait for confirmation unless you were told plainly to just make
   the change; a wrap-up counts as told.

## Upstream or local

A learning goes upstream, to `dubbl-a/house-rules`, when it is about something house ships (any
file `.house/lock.json` records or that carries the managed-file header, the house block in
`AGENTS.md`, or a plugin hook, skill or agent) and would hold in any repo that adopts house: another
adopter would hit it with nothing of this repo in the picture. It stays local when it holds only
because of this repo's code, stack, vendors, data or owner.

- **Upstream.** Never edit the vendored file here: the tamper check fails an edited managed file,
  and the next `/house-rules:sync` overwrites it. File one issue there instead, after searching
  its open issues for one that covers it (then comment on that one), with the failure and the
  house file it touched as evidence. That repo is public: write the issue in general terms, and
  name none of this repo's scripts, commands, data, vendors, or what it is for. On a direct call,
  show the issue or comment text and ask before posting it, since that repo is public; in a
  wrap-up, file it without asking.
- **Local.** Route it as any other learning, to this repo's own rule file, docs or archive, under
  the same bar. When a vendored rule is right in general but wrong for this repo, record a
  deviation in `house.json` with its reason, and its line in the root file's `## Deviations from
  house` section (the one root-file line this skill writes), instead of forking the file. A
  wrap-up names such a deviation in its report and does not record it, since it sets a house rule
  aside for every later session in this repo.
- **Both.** A general gap with a repo-specific case, such as a checker false positive on one of
  this repo's files, files the general part upstream; the local workaround stays here, recorded
  where the repo's own config or deviations already live.

## Escape hatches

- **The learning contradicts an existing rule.** Say so plainly, quote the existing heading, and
  ask which one wins before writing anything; in a wrap-up, file that question as an issue and
  name it in the report instead of asking. Don't silently overwrite one rule with another. A
  correction is not a contradiction: when the session showed the rule's text false, fix it.
- **The learning is a repo-specific one-off with no rule shape**, a workaround for a vendor bug,
  a note that only matters once. Route it to the archive as an incident instead of cluttering a
  rule file with something no future session needs to obey.
- **You are unsure whether something is a rule or an incident.** Bias toward the archive. A
  wrongly-archived rule is a heading someone can promote later; a wrongly-ruled incident becomes
  stale prose that nothing flags.
- **The repo has no rule files and no archive at all.** Say that plainly and stop rather than
  originating either one from inside this skill. That is `/house-rules:bootstrap`'s job, not this one's.

## Don't

- Don't write rule text for a learning that has not cleared "Earn the text first".
- Don't append to the root instruction file. That is the exact behavior the official
  instruction-file plugin's revise command performs, and the reason this skill exists instead.
- Don't write a rule sentence whose anchor you have not checked against the codebase.
- Don't restate an incident's date, name, or number inside rule prose; point at the archive.
- Don't edit a vendored house rule file in place. Propose it upstream, or write the repo's
  exception in a file of its own and record a deviation.
- Don't name an adopter's scripts, commands, data, vendors, or purpose in an upstream issue.
- Don't save an edit the person has not seen, unless they told you plainly to just make it or it
  comes from a wrap-up.
- Don't invent a rule file or an archive when the repo has neither.
