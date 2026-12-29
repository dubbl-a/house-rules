<!-- house handbook chapter; receipts for claude-code.md, claude-code-hooks.md and claude-code-sessions.md under plugins/house/modules/claude-code/rules/ -->
# Claude Code conventions: receipts

## Why this exists

This module governs how the harness itself is configured and used: what belongs in
always-loaded context versus scoped or on-demand context, when automation needs a hard stop
instead of a soft instruction, and how sessions that share a git checkout, a laptop database, or
a shared document avoid colliding. Every rule below traces to a session doing the wrong thing for
a reason that was legible only after the fact: a hook that fails open, a model call that silently
inherits the wrong tier, a peer session's work getting yanked out from under it. Receipts are
drawn from five production repos (repo-a, repo-b, repo-c, repo-d, repo-e)
plus Anthropic's own published guidance.

**Setup detail lives in a skill since 2026-12-16** (ADR 0024). What a session needs only while it
configures Claude Code left the three rule files for
`plugins/house/skills/configure-claude-code/SKILL.md`, and what the official docs state plainly was
dropped. `research/rule-organization/2026-12-16-claude-code-setup.md` says where each line went. The
receipts stay here, under the rule each fact came from; where a dated note below says the rule holds
one of these facts, read it as the skill.

## Put only what Claude would get wrong without it in the root file

repo-a's own `data-story` skill opens with a "read these first instead of assuming" list
and names `CLAUDE.md` as the tiebreaker: "It wins over anything here" (`.claude/skills/data-story/SKILL.md`,
323 lines). That is the practice this heading generalizes: name what to read first, name which
file wins a conflict, and leave the rest to auto-memory.

Added from an adopter, dated 2026-10-25 (#487): following "leave learnings to auto-memory" put
operational facts in memory over two weeks (credential scopes and their grant dates, approved
write carve-outs, decisions with alternatives, process facts). An audit of 43 entries sorted
them as 13 personal, 15 already in the repo, 11 memory-only operational facts, 2 stale, and 2
in flight. Anthropic's memory page said then that auto memory is machine-local ("Files are not shared
across machines or cloud environments") and that a project CLAUDE.md is "Team-shared
instructions for the project", so the rule now sends personal preferences and collaboration
feedback to memory and every operational fact to its repo home by PR
(https://code.claude.com/docs/en/memory, checked 2026-10-25).

Anthropic's own best-practices guidance states the litmus test directly, and four of its clauses
map straight onto this heading: for every line, ask whether removing it would cause a mistake and
cut it if the answer is no; exclude anything derivable from the code (file layouts, dependency
lists, generic advice); include only what cannot be inferred (non-guessable commands, conventions
that differ from defaults, environment quirks); and treat context as a finite resource, letting
auto-memory hold learnings while the instruction file holds rules only (code.claude.com/docs/en/best-practices,
items 2, 3, 4, 10, 14).

The same official guidance names a tool for applying that litmus test to a file that already
exists rather than only to a line you are about to write: run `/doctor` against a checked-in
instruction file and read its proposed trims, which target derivable content while leaving
pitfalls and rationale alone (code.claude.com/docs/en/memory, item 13, EXT-013). It proposes;
the routing call in this module's rules still decides where a trimmed fact goes.

Native floor, as of 2026-09-28: the harness's own checkup proposes trims to a checked-in
instruction file and warns at startup and in status when a file passes its recommended length,
both advisory and neither blocking a long file (https://code.claude.com/docs/en/memory). The
`lengths` family warns, without blocking, when the file passes the lines or bytes in its own
`CLAUDE.md` entry in `lengthLimits` or has no such entry; an entry with lines alone allows
`CLAUDE_MD_BYTES_PER_LINE` bytes for each. A glob entry that also matches the file blocks it on
lines or bytes, and so does listing it in `ratchet`.

Lines alone missed the two root files that most needed a trim (#962, 2026-12-23). One adopter's
authored text stood at 64 of 100 lines and 13,811 bytes, another's at 93 of 105 lines and 27,905
bytes, each with single lines past 1,100 bytes, and nothing warned. At 100 bytes a line, the width
house prose wraps at, both would have. After their trims the first, at 9,408 bytes, is quiet, and
the second, at 23,866, still warns, because its trim covered `AGENTS.md` and left 13.8 KB in
`CLAUDE.md`. The other five adopters are under it.

`house-rules:trim-claude-md` carries the steps those two manual trims worked out. The first took its
authored `AGENTS.md` text from 11,034 to 6,631 bytes, and checking each line against the code found
several that were wrong, not only long. It then ran 18 scenarios on the old and the new text, three
runs each on Opus and Sonnet, with the pass marks written first. A fact the old text had wrong went
from 0 of 6 runs to 6 of 6, a step that needs two files from 2 of 6 to 6 of 6, a side effect the old
text left out from 0 of 6 to 6 of 6, and the other 15 passed on both. The same test caught a loss in
the first draft that two reviewers had missed.

The second trim took 14,113 to 10,074 bytes with one review and no test, so the skill's test was run
on it afterwards, with 23 scenarios and six runs a text. The old text passed 129 of 138 and the new
136. One scenario fell from 6 of 6 to 4 of 6, both misses on Sonnet: the trim had cut the only
sentence that said where a guard's tests live, and its reviewer had not noticed.

An agent new to the skill then ran all of it on a copy of that repo, with `CLAUDE.md` in scope,
which the second trim had left alone. The text went from 24,001 to 17,424 bytes. Eight lines were
wrong, two of them because the guard they describe is not in the code. On 25 scenarios the old text
passed 146 of 150 and the new 147. A request to add entries to a deny list fell from 6 of 6 to 3 of
6, all three misses on Sonnet: the trim had cut a sentence because a path-scoped rule says the same,
and nothing in the request made that rule load. The sentence went back, and the size above includes
it. Each of these two tests used about 730,000 tokens. The places where the agent found the skill
unclear are fixed in its text, which has not had a full run since.

Limits of all three tests: whoever did or checked the trim wrote the scenarios, and an answer shows
what a session says it would do, not what it does.

The skill runs that test with `Explore` agents, because they start without the repo's `CLAUDE.md`:
"The built-in Explore, Plan, and `web-fetch` agents skip this"
(https://code.claude.com/docs/en/sub-agents, fetched 2026-12-23). It was checked the same day on the
first trim's two texts, with one agent per text on Opus and on Sonnet. All four repeated their
control word and named no other instructions, and they gave the known result on the wrong fact and
the left-out side effect: 0 of 2 on the old text, 2 of 2 on the new. Each used about 55,000 tokens.

Two studies shaped the steps, both read 2026-12-23. When no sentence said which to trust, agents
followed a stale instruction file over the code in 90.1% of choices (arXiv 2610.30571, abstract
only), so the skill checks that a line is true before it decides to keep it. Rewording has a cost of
its own: on 40 tasks with three runs each, a small model's success fell from 42.5% with the original
skill text to between 29.2% and 37.5% when a model rewrote it, and held at 44.2% when a program kept
some of the original sentences (arXiv 2607.03048). The authors report that no difference between
texts held after correction for multiple comparisons, and the text was skills, not root files, so it
supports a default and not a rule: the skill cuts whole sentences and leaves the wording of the ones
that stay.

Public skills were read first, 2026-12-23. `optimizing-project-instructions`
(qiaeru/skill-project-instructions, MIT) is the closest: it replaces a copy with a pointer, checks
that kept commands and paths exist, and suggests two or three tasks in a fresh session afterwards.
Two of its habits are used here and credited in `NOTICE`: read a line's history before cutting it,
and check a claim by reading, never by running. `agents-md-audit` (vr1e/claude-md-audit, MIT) checks
every claim against the code and does not test the result. `skill-shrinker`
(uniqaiapp/skill-shrinker, MIT) compares old and new with a script, which shows that a MUST or NEVER
sentence left the text, not whether behavior changed. `claude-md-improver` in Anthropic's
claude-md-management plugin only adds. Claude Code's `/doctor` cuts what the code already shows and
`/doctor prompt-audit` flags stale text; as of 2.1.357 neither tests the shorter text. None was
adopted whole, because none runs the old text against the new on the same tasks, the step that
caught the missed loss.

## Keep the auto-memory index to hooks, and hold it under its cap

Decision record: [ADR 0008](../decisions/0008-warn-on-machine-local-state.md).

repo-b's own auto-memory index is the incident, measured 2026-08-29: 94 lines and 20.9 KB
against a ceiling of 200 lines or 25 KB, with 58 of its 75 entries running past 200 characters.
Several of those entries carried rulings that appeared nowhere in the topic file they pointed at,
so the index was the only copy and a straight trim would have destroyed the fact along with the
line. The order the fix had to run in is the rule: move the orphaned facts down into their topic
files first, then shorten each index line to the cue that says when to open one.

The official documentation states both the ceiling and the shape. On the ceiling: "The first 200
lines of MEMORY.md, or the first 25KB, whichever comes first, are loaded at the start of every
conversation" (code.claude.com/docs/en/memory). On the shape, from the same page: "keep one line
per entry, move detail into topic files, and merge or drop stale entries." The tail is dropped even
where the harness now says so (the native floor below), which is what makes the ceiling a cliff
rather than a budget, and why the checker warns while the index is still short enough to fix in one
pass.

The index is machine-local state that no repo tracks and no CI checkout has, so the check that
watches it warns and never fails; ADR 0008 records that boundary and the two environment
variables it honors.

Machine-local also means unbacked. Auto memory and the user-scope `~/.claude/CLAUDE.md` hold the
user's standing preferences and corrections, nothing versions either one, nothing syncs the second,
and a lost disk loses both unless the memory was moved to the account (next paragraph). Back them up
outside house, which vendors no rule for it because these are the user's own facts, not a repo's
practice. The traps found on 2026-10-24 against Claude Code 2.1.310: a
user-scope `autoMemoryDirectory` is one folder every project shares (the per-project path is
skipped once it is set), and a checked-in `.claude/settings.json` cannot set it at all; Edit and
Write refuse to write through a symlinked CLAUDE.md; and a live git checkout must not sit in a
synced folder. What holds up is mirroring real copies of both stores into a private repo on a
schedule or a file watch, with a secret scan before each commit. The research and its sources are
in #219.

Memory can also live in the Claude account, dated 2026-12-29. Claude Code 2.1.358 carries a `/memory`
choice that, by its own text, moves a folder's notes there "so Claude remembers across devices and cloud
sessions". It was read in the binary, not tried. Anthropic's docs and changelog do not mention it, and
its memory page has dropped the sentence that files are not shared across machines. For a folder that has moved, no `MEMORY.md` is in use: the server builds the index, so
the checker's warning and `/house-rules:trim-memory` have nothing to read there. The account is not a
backup, because resetting memory on claude.ai cannot be undone, and a mirror job stops seeing new
notes. The evidence, the risks and the steps are in `research/memory-sync/2026-12-29.md`.

Native floor, as of 2026-09-02: the MEMORY.md index and its documented load limit, which the
harness asks Claude to shorten after a write and errors on once the index sits over the ceiling
(https://code.claude.com/docs/en/memory). This chapter and the rule said until 2026-12-21 that no
session reports the cut, which had been wrong for some time. By the changelog
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-12-21),
2.1.210 made over-limit memory writes "produce an explicit error instead of silent truncation",
2.1.268 "Improved the MEMORY.md truncation warning to say how many lines were cut and where the cut
starts", and 2.1.354 "Added a start-up warning and a `/status` line when auto memory's `MEMORY.md` is
over its 200-line or 25KB load limit". Observed live on 2.1.354 with a scratch config, 2026-12-21: an
interactive session showed the start-up warning and the `/status` line over 200 lines or over the
size limit, and neither at exactly 200 lines; `claude -p` printed nothing, though the model got a
WARNING line in its context. The checker still adds what that floor lacks: it warns before the
limit, and on a line too long to be a cue.

What the index can hold changed in Claude Code 2.1.348. Its changelog says: "Changed auto memory so
that `MEMORY.md` is no longer presented to Claude as instructions it must follow exactly; put strict
rules in `CLAUDE.md`" (https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md,
fetched 2026-12-15). So a strict rule that lives only in memory goes in the repo's `CLAUDE.md` or a
rule file, or in `~/.claude/CLAUDE.md` when it is one person's rule for every project. The memory
page, fetched the same day, says Claude treats both stores "as context" and neither is enforced, so
a rule that must always hold still needs a hook. Nothing here measured how much the change lowers
compliance with a memory.

`house-rules:trim-memory` closes a topic on current evidence, not on what its note says (#339,
2026-12-23). The first real index to pass the warn level, at 137 lines and 17,629 bytes, showed why.
The old wording moved an entry only when its note called it closed and held no standing rule. One
line qualified, and the run's own repairs left the index larger than before. The session then judged
each topic on outside evidence and moved 27 entries. An independent check of those 27 found 6 that
should have stayed: one hung on an open issue, two had work left that their own note named, and
three held a warning written nowhere else. A word search of the other 21 found at most 8 that say in
their own text that the topic is over, so the note's word would have missed most of them.

So the step now lists what is left to do and what the note warns about, and moves an entry only when
both lists are clear. One agent per model tried it on those 27 notes and five that had stayed.
Sonnet moved 13 of the 21 that could go and none of the 6 that could not. Opus moved 15 and 1, and
the words about a warning that could not be checked were added for that one. Both also moved one of
the five, whose issue had closed and whose pull request had merged that day. The wording was written
with those answers known, so it was then tried on 33 notes from this repo's own memory. Sonnet moved
2 and Opus 3, and all five calls held up when checked. The rest stayed, most of them because they
hold a warning written nowhere else. For an index like that the skill frees little, and the lasting
fix is to write those warnings where the work will load them.

Two agents, one per model, then ran the whole skill on a copy of that first index, and a script
compared the result with the original: no index line was lost or reworded, no topic file was
deleted, and each topic file they changed was its backup plus one line. Sonnet closed 9 entries and
left 135 lines and 17,234 bytes. Opus closed 18 and left 128 lines and 16,026 bytes. None of
Sonnet's 9 was among the 6 that should have stayed. One of Opus's 18 was: it took a message the
branch guard prints for two other refusals as the place that entry's warning was written, so the
step now says to read the code that prints a message before counting it. The other 17 held up: 14
were among the 21, and three were checked against the code and the tracker.

A review of that text by a fresh agent found three ways a run could hide or lose an entry. A line
another session adds during the run would be dropped by a script that rebuilds the index from its
backup, as one of the two runs had done. On an index already past the cap, corrected lines and the
overflow links went to the end, where they do not load. And a note that only lists links names no
work and no warning, so its line could move and take every note behind it along. The steps now put
all edits after the reading and edit what the file holds at that moment, put a corrected line in the
old line's place and the overflow links at the top, and keep a hub while any note it lists is not
closed.

One agent per model then ran two drafts of the new text on a made-up index of 142 lines whose
answers were known. In the first pass both closed two topics that were over, repaired a broken link
in place, corrected a line the code contradicted, added lines for two notes nothing led to, and kept
the rest, a hub included. The answer key had a third topic as closed, whose warning is in a
path-scoped rule. Both kept it, because a file copied into that folder by a command does not load
the rule, and the step now names that case. The index came out a line or two longer, still over the
warn level, and both reports said so. Before the second pass two more topics were settled, and in
each run a script played another session, adding an index line, a note and an edit between the run's
reading and its writing. Both closed exactly those two topics and all three additions survived. The
four runs used 90,509 to 97,422 tokens each.

A second review found that the final text ordered its edits differently from those drafts, and that
another session could still reopen a topic after the run had judged it closed. So the step now notes
the time before it reads and leaves out any entry that has changed since. That text then ran once
per model, as a repeat run on an index of 146 lines with a `## Kept` list, two topics that had since
closed and a broken link. As soon as a run had read one topic's note and the proof that closed it, a
script reopened that topic. Both runs left it alone and reported it, closed the other, repaired the
link and lost nothing, for 95,475 and 97,278 tokens. They had to guess which time the Kept list
carries and whether an entry they left out goes on it, and guessed alike. The text now says what
they did, there and in a few smaller places. The next review found the same gap behind a hub, whose
notes have no index line of their own, so the rule now covers every topic file a run read for an
entry. That last wording has not been run.

An index can stay over the warn level with nothing left to close, and then each warning would send a
session through the whole reading again, 235,795 and 318,998 tokens in the two full runs. So a run
leaves a `## Kept` list in the overflow file that names what keeps each entry, and the next run
starts from it. Both second passes used it to find the two reasons that had ended. What it saves is
not measured, because on an index that small all four runs that had one still read every project
note. The list is also the to-do list for the lasting fix.

A moved entry is found less often, which is why the bar is strict and why the skill names every
closed topic. Sonnet agents were given that first index as it stood before and after the first trim,
and named the memory files they would open for eight requests that each needed a moved note. With
the original index all 8 reached it. With the one overflow line that trim had written, 2 of 8 did.
With a line that says to open the file when no other line fits, 5 of 8 did, because some other line
usually half fits. With one line per subject that names every topic, 13 of 16 did over two runs. On
the index the full Opus run left, all 8 did: seven of the notes had stayed, and the eighth was found
through an overflow line that run wrote. Eight new requests, each needing a note that run had moved,
reached the overflow file 6 times. Requests whose note had stayed were answered correctly every
time, 56 of 56. Limits: one index, sixteen requests, and agents that said which files they would
open and were not set to do the work.

The repair step changed for another index, which lists 108 of its 179 topic files. Another topic
file links 68 of the other 71, so the old step would have added 71 lines to a 110-line index and put
it over the warn level. The step now adds a line only for a file that neither the index nor a hub of
that kind leads to. A mention in passing does not count as a way to a note.

Two public skills were read for this, 2026-12-23. `memory-flush` (aeonfun/diel-cloud, formerly
aaronjmars/aeon, MIT) archives the oldest rows and leaves a one-line pointer, the shape that 2 of 8
requests followed here. `prune-agent-memory` (pjt222/agent-almanac, MIT) backs up first, archives a
withdrawn note and removes its line from the index, adds a record in its place only for an abandoned
approach, and says to "Err toward pruning" when unsure. Neither tests whether an archived note is
still found, and neither was adopted.

## Give a domain rule a paths list that resolves, and never leave a rule file unscoped

Decision record: [ADR 0007](../decisions/0007-path-scoped-rules-load-on-read.md).

repo-a's own CLAUDE.md is the reference implementation: "Topic-specific rules live in
`.claude/rules/*.md` with `paths:` frontmatter. They load only when Claude reads files matching
the glob, so they don't burn context in sessions that don't touch the domain," with the fallback
"grep `.claude/rules/`" when no matching file is open. Its own domain-rules table lists 21 rows
across 20 rule files totalling 4,317 lines behind an 83-line always-loaded root file.
That quotation is from before Claude Code 2.1.288 (2026-10-02), which made a path-scoped rule
load on a Write or Edit to a matching file as well as on a Read; the rule's compaction sentence
names all three triggers since then, and the fact is recorded in the survey's 2.1.288 addendum.
Claude Code 2.1.293 made a single-file `cat`, `head`, `tail`, `sed -n`, or `grep` through the
Bash tool load a matching rule too, so viewing a file that way now counts as reading it (changelog
at https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched
2026-10-07); the memory page (https://code.claude.com/docs/en/memory, fetched 2026-10-07) still
names only the Read, Write, and Edit tools, so the changelog is the source for that trigger.

That trigger is narrow (#817, 22 command shapes run once each on two models, Claude Code 2.1.348,
2026-12-15). A rule loaded only when every part of the command was a plain view of one file, with
`echo` allowed between views. A pipe, two files in one `cat`, a redirect, or another command chained
on loaded nothing, and no shell write did: not a heredoc, an append, `sed -i`, or a script. So a
session that works through the shell may have to open the rule file itself, and the always-loaded
list of headings is what tells it the file exists.

Narrowing the glob is a trade, not a free saving (#530). A path-scoped rule loads on any tool read
or write of a matching file, and there is no trigger for writes alone. A hook's `additionalContext`
is no substitute, since it arrives with the tool result, after the edit it was meant to guide
(code.claude.com/docs/en/hooks, PreToolUse decision control). So a glob that stops matching a
governed file saves that file's reads and also drops the rule's guidance when the file is
edited; a glob that keeps matching it pays the rule's size on every touch. In this repo's
transcripts, most loads of `claude-code.md` came from touching governed files, not from
reading about them. Choose `claudeGlobs` and `docFiles` knowingly, not to shave a load. The
size of the rule file is guarded separately: the lengths family warns, without failing, on a
path-scoped rule past 40,000 characters (`ON_DEMAND_INSTRUCTION_MAX_CHARS` in
`plugins/house/payload/check.mjs`, added in 0.22.9), the point where Claude Code truncates an
on-demand file to its start on a 200K window.

repo-b's `maintaining-docs.md` states the inverse just as plainly: a rule file with no
`paths:` is not unscoped, it is always-on at root-file priority; if a rule belongs in every
session, it belongs in the root file instead, not in an unscoped rule file.

The package leaves one file unscoped on purpose (ADR 0021). Scoping has a cost the heading does
not name: a rule loads on a matching read or write, which for a new file comes after the decision
and for an action that touches no file never comes. On issue #810 (five tasks, ten runs each,
headless) path-scoped rules alone passed 20 of 50 sessions on Opus 5.5 and 14 on Sonnet 5.5, and
the same rules plus this list passed 41 and 40
(`research/ablation/2026-12-15-native-load.md`). So `house render` writes the list as
`.claude/rules/house/all-rules.md`, headings only and grouped by rule file, with no `paths:`:
Claude Code loads it at launch ("Rules without `paths` frontmatter are loaded at launch with the
same priority as `.claude/CLAUDE.md`", https://code.claude.com/docs/en/memory), and render never
has to edit the adopter's root file. It costs 104 to 155 lines in the adopters, is not counted in
the co-load sums, and `"rulesList": false` in `house.json` turns it off. Where `CLAUDE.md` imports
the `AGENTS.md` block, the file holds less (ADR 0030, under "Adopting on Codex").

repo-d is the fleet's negative case and the clearest argument for the heading. It has no
rule-file scoping mechanism at all: one unscoped root file, 479 lines and about 102 KB, which
every session pays in full whether or not it touches the domain the lines describe (SB-007). No
line of it is wrong; the cost is structural, and it is the cost this heading exists to avoid.

A related correction from the same official docs closes off the obvious cheaper fix (EXT-071).
Splitting a long root file into `@path` imports organizes it and does not economize it: the
memory docs state plainly that imported files still load and enter the context window at launch.
Only path-scoped rules and skills actually defer loading, so an import-based split of
repo-d's file would move the lines around without moving the cost.

The mechanism this heading relies on is not settled fact. Anthropic's own documentation says
`paths:`-scoped rules load only on matching reads, but an open bug report (anthropics/claude-code#16299)
claims they can load globally regardless: "do not assume the scoping works without checking
`/context`." That is the reason the heading's own text says to confirm the scoping really defers
loading before counting on it. The memory page now names the check and the failure it catches:
`/context` lists the rules files loaded at launch, and frontmatter whose YAML does not parse
loads the rule as if it had no `paths` (https://code.claude.com/docs/en/memory, fetched
2026-10-21). Fetched again on 2026-11-06, the page gives the check for CLAUDE.md files: run
`/context all` and look under Memory files, since "In fullscreen mode, `/context` alone collapses
that list"; the rule applies the same check to a rule file on the strength of the earlier
statement, which that fetch no longer carries in those words. Claude Code 2.1.319 also
shortened the copy Claude reads: "Improved `/context` at the terminal so the table Claude reads
stays short: each list keeps its 10 largest rows" (changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-11-06).
A short rule can drop out of that table while it is loaded, so the rule says to read the full
list yourself rather than ask Claude whether the rule appears.

**Other agents get a routing table, not the scoping.** Codex and Gemini CLI never read
`.claude/rules/`, and neither has a `paths:` equivalent. A repo that lists them in `house.json`'s
`targets` key gets a house-managed block in its root `AGENTS.md` instead: one section per module,
naming the same globs render wrote into that rule's `paths:`, the rule file, and its headings, and
telling the agent to run the checker's `--coload-for` matcher before editing a file or reviewing a change to it and read the rule files it lists (ADR 0015, ADR 0026). The scoping is
advisory there: nothing loads the rule for the agent, and neither agent emits a load event, so
`house doctor` reports those targets as unverified. Text outside the block's markers is the repo's
own and tamper never checks it; the rules-table drift check, the TODO scan and the `CLAUDE.md`
length budget do read it when `CLAUDE.md` imports `AGENTS.md` (ADR 0026). Gemini CLI reads `GEMINI.md` by default, so a `gemini` target also needs
an `@AGENTS.md` import there, or `AGENTS.md` named in `.gemini/settings.json`'s `context.fileName`.

The globs, the rule file paths and the instructions to those agents sit in one-line HTML comments,
under a visible line that tells an agent other than Claude Code to follow them. Claude Code loads the
rule files by path, so it needs none of those lines, and on 2.1.358 a comment that starts at the left margin
was dropped from an imported `AGENTS.md` before the text reached Claude, with `<...>` or `--` inside
it too. Codex and Gemini agents read the file raw. Codex acted on an instruction in such a comment.
Antigravity ignored one until a visible line said the comments are for it, and then followed it in
both runs. Render refuses a glob or a rule path holding `-->` or a line break, which would end a
comment early.

On 2026-12-13 the Antigravity CLI target and plugin were removed untested. Live tests on 2026-12-23,
under "Using Antigravity" below, found the `AGENTS.md` block enough, so there is no `antigravity`
target.

### Merged in: Give every rule file a paths list whose first segment resolves

The mechanical gate validates every rule file's `paths:` frontmatter: "every glob's first
non-glob segment must resolve, otherwise the rule silently never loads and the file rots without
warning." A rule file with no `paths:` at all is not unscoped, it is always-on at root-file
priority, so if it truly belongs in every session it belongs in the root file, and if it does
not, it needs a scope.

No incident recorded; the failure mode (a rule that silently never loads) is a reasoned
prediction from how the frontmatter is consumed, not an observed break.

The one exception is generated, not written: `house render` puts a list of every rendered rule's
headings at `.claude/rules/house/all-rules.md` with no `paths:`, so it loads at launch and a
session knows which rules exist before it reads a matching file (ADR 0021, issue #810). The
checker exempts it only where `.house/lock.json` records it as `kind: "rules-list"`; the same file
written by hand, or any other rule with no `paths:`, still fails. `"rulesList": false` in
`house.json` turns it off. Where `CLAUDE.md` imports the `AGENTS.md` block, the list holds only the
headings the block leaves out (ADR 0030).

### Adopting in a repo split from an adopted one (#795)

`house init` proposes a manifest from the new tree and knows nothing of the old one, so a repo split out of
an adopted monorepo carries the old decisions by hand. Start from the source manifest and strip the old
prefix from every slot, glob and deviation. The default path slots such as `codeRoots` match from the root,
so ones that never matched under the prefix may match now: list them, and read the co-load effect of each
from the dry-run table of `house enable` or `house disable`, since a rule loading on code for the first time
can push a file over the co-load ceiling. Re-confirm each repository-level `confirmed` step (head-branch
deletion, push protection) because the checker accepts copied dates for a repo made minutes ago; account-level
steps (multi-factor) carry over. Recheck every deviation that names a path, since the checker does not flag
one the move made untrue, such as an uncovered root that is now covered. This rests on one split, so treat it
as a checklist to correct, not a tested procedure.

### Adopting on Codex

The same `plugins/house/` directory is also a Codex plugin. It was first written against the Codex
0.164.0 source (openai/codex at tag rust-v0.164.0); a claim below that names a later tag was reread
there. On 2026-12-14 part of it was run against a live codex-cli 0.177.4 (issue #471). That run confirmed: the `codex plugin marketplace add` and
`codex plugin add` install above works with the Claude-shaped marketplace entry; all nine skills load
from `skills/` as `house-rules:<name>`; `${CLAUDE_PLUGIN_ROOT}`, `PLUGIN_ROOT` and `CODEX_PLUGIN_ROOT`
are unset in the shell Codex runs commands in, and the skills' fallback line runs `house check`
correctly; the `AGENTS.md` block reaches model context; and `codex exec` skips an untrusted plugin
hook silently, leaving the floor not armed. Skill descriptions are not in context at that version
(names and paths only). Codex ignores `disable-model-invocation`, so each skill that sets it also
ships `agents/openai.yaml` with `policy.allow_implicit_invocation: false`, and
`tests/codex-plugin.test.mjs` holds the two together. At 0.179.0, with no login, `codex debug
prompt-input` listed all twelve plugin skills without those files and only the other seven with them
in the five, and with them a prompt naming `$house-rules:sync` still sent that skill's body to a
stand-in model server. A second run the same day, by the owner with `--dangerously-bypass-hook-trust` in a
scratch clone whose floor was not armed, confirmed the hook itself: the SessionStart command ran
(so `${PLUGIN_ROOT}` was substituted), the floor read armed afterwards, and the model quoted the
`house: armed git hooks` line from its context. On 2026-12-23 codex-cli 0.179.0 was probed with no
login, in scratch `CODEX_HOME` folders. The install reads `.codex-plugin/plugin.json`: with a
different version in each manifest, it reported that one. The `hooks/list` method of
`codex app-server` listed one hook for the installed plugin, the SessionStart command from
`hooks/codex-hooks.json`, and none from Claude Code's `hooks/hooks.json`; a copy with no Codex
manifest, or with no `hooks` field in it, listed Claude Code's hooks instead.

Use codex-cli 0.131.0 or later. That floor is read from source, not run: of the tags rust-v0.128.0,
rust-v0.130.0 and rust-v0.131.0, only the last has both the `codex plugin add` command and the
`plugin_hooks` feature on by default.

To adopt: `codex plugin marketplace add dubbl-a/house-rules --ref main`, then
`codex plugin add house-rules@house-rules`. Codex reads `.claude-plugin/marketplace.json` as it
stands (per entry only `name` and `source` are required, and `./plugins/house` is a valid source), so
that file has no Codex-specific edit. Add `"codex"` to `targets` in `house.json` and run
`/house-rules:sync` or `house render --apply`; render then writes the `AGENTS.md` block, which Codex
reads natively (ADR 0015). There is no `codex plugin validate` subcommand, so nothing can load-check
the manifest short of installing it.

Codex never reads `CLAUDE.md`, so a repo that adds `"codex"` to `targets` should author its own root
instructions in `AGENTS.md`, above the block, and make `CLAUDE.md` a title, an `@AGENTS.md` line, and
only the lines that apply to Claude Code alone (ADR 0026). The checker follows that import for the
rules-table drift check, the TODO scan, and the `CLAUDE.md` length budget, which counts the authored
lines and bytes only (`CLAUDE.md` plus `AGENTS.md` outside the block), though Claude Code also loads
the block through the import. A `lengthLimits` entry that covers `AGENTS.md` also measures it outside the block,
lines and bytes; the whole-file caps, Codex's `project_doc_max_bytes` and Antigravity's lower one, are
a separate warning. The docs and
claude-code rules name `AGENTS.md` in their default `docFiles` and `claudeGlobs`, so they load when it
is edited. `house init` proposes `"targets": ["claude-code", "codex"]` for a repo that already has an
`AGENTS.md`, and the skeleton render offers such a repo comes in this shape; a repo already offered
the skeleton is not offered it again. An importing repo's Claude sessions load the block, so render
leaves the names it lists out of `all-rules.md`, which then holds only the `claude-code` module's and
says so on its second line; with that module off there is no file. Each name loads once (ADR 0030),
and a repo without the import or without the block gets the full list. The block alone passed 21 of
25 sessions against 22 with both lists (`research/ablation/2026-12-25-one-rules-list.md`); what ships
is a superset of the form tested, and was not itself run. Removing the import leaves the block's
names unloaded until the next render. The block tells Codex to run `node .house/check.mjs --coload-for <path>` before
editing a file, and, where render vendors the git-hook floor for a `branchPolicy` of "pr", to run
`--floor-status` before its first commit and tell the user if it prints `floor: NOT ARMED`. Both were
followed in the one run that checked, on 2026-12-22 in a clone of an adopter: the main session listed
the rules for its planned files before any edit, the builder it spawned did so for its test files,
between them they opened several rule files, and the main session said the floor was not armed before it committed, though
not in its final message. The reviewer it spawned did not list or open any rule.

The block also asks other agents to delegate (issue #895). Codex's own instructions tell it not to
spawn sub-agents unless the user, an `AGENTS.md`, or a skill explicitly asks, and a multi-file change
had been built and checked by one agent. The paragraph asks for a worker to implement a substantive
multi-file change from a written brief, then for a new agent to review it, started without the
conversation's history and given only the request and the diff, and keeps a quick, targeted edit
inline. It names the history because Codex's `spawn_agent` forks the parent's by default: under an
earlier wording that asked only for a fresh agent that did not write the change, every reviewer
inherited the parent's turns. Claude Code reads the same text through the `@AGENTS.md` import, so the
paragraph was written to open "Other agents", and the runs on 2026-12-21 and 2026-12-22 below are of
that visible form. It now sits in a one-line comment without those words, which Claude Code drops.

Codex follows the comment form too (issue #1016). It was run twice on 2026-12-28 with codex-cli 0.180.0
(`codex exec -s workspace-write`, gpt-6.3-astra at its default effort) on the synthetic adopter's
multi-file change, with the default modules on and nothing in the prompt about rules, agents or review.
In both runs `--coload-for` ran before the first edit, a worker was spawned before it, a new reviewer
with `fork_turns="none"` came after the worker's last edit, and the final message said the hooks were
not armed. In one of them the main session spawned the worker first, and each then looked up the rules
for its own files. Both changes passed their own tests and the six hidden checks. Parent, worker and
reviewer together took 0.80 to 0.81 million input tokens, without Codex's own approval reviewer.
Neither run had a control, and session variables were withheld from Codex, which the issue's steps do
not ask for.

Those runs also showed the checker failing in Codex's Linux sandbox, which refuses a child process a
stdin pipe. `--coload-for` stopped with `not a git repository`, or with `--repo .` said that no rule
loads on a file that a rule covers. A full check, and `house render`, never ended. Codex got past the
lookup by asking to run it outside the sandbox. Both scripts now start git without that pipe, and
`tests/check/fixtures/no-stdin-pipe.cjs` stands in for the sandbox in the tests. `house render --apply`
still cannot finish there: the sandbox keeps `.git` read-only, so it cannot arm the hooks, and it says so.

It was run on 2026-12-21 with codex-cli 0.179.0 (`codex exec`, gpt-6.2-sol at medium effort), each run
in its own repo, with no prompt naming agents or review. Token figures are input tokens for the parent
plus the agents it spawned, from the session rollouts.

In a small synthetic adopter:

- A multi-file change, block without the paragraph: delegated in 0 of 3, at 0.19 to 0.37 million.
- The same change with it: a builder spawned before the first edit and a reviewer after the builder's
  last edit, in 3 of 3. Each reviewer was spawned with `fork_turns="none"`, which the paragraph does
  not name, and its rollout held none of the parent's prompt, messages or tool calls. These ran at 0.87
  to 1.12 million, about 2.4 times the median without delegation.
- A one-line edit: stayed inline in 3 of 3, at 0.14 to 0.17 million.

In a scratch clone of this repo, on a smaller change (one new flag with its tests and docs):

- Block without the paragraph: delegated in 0 of 2, at 0.94 to 1.06 million.
- With it: delegated in 0 of 3, at 0.59 to 1.20 million. The paragraph was in context and Codex made
  the change itself without mentioning delegation.

In a later clone of this repo, on a new command with two options, tests and docs in five files:

- Block without the paragraph: not delegated in the 1 run that finished, at 2.3 million.
- With it: a builder spawned before the first edit in 3 of 3. Both runs that got as far as a review
  spawned a new reviewer with `fork_turns="none"`. The one that finished used 8.6 million. The other
  two were cut off by a Codex usage limit, one while its builder was still working.

This points to the size of the change, not of the repo, as what kept the flag inline: it was about 40
lines, which "quick, targeted" can fairly cover. With the paragraph moved to the top of the clone's
`AGENTS.md`, one run delegated that same flag, at 4.3 million, and a second was cut off by the limit
before any edit or spawn. The paragraph stays in the block, so that a small edit stays cheap.

An edit that grows past its prompt, in the synthetic adopter (a date format that an importer also
reads): a builder spawned before the first edit in 3 of 3, and a new reviewer in both runs that
finished, at 0.69 million each. The third was cut off by the same limit.

In a clone of an adopter on 0.31.1, on 2026-12-22 (a new report command, its parser module, tests and
docs, six files): a builder spawned before the first edit, then a new reviewer with
`fork_turns="none"`, in the 1 run made, at 5.4 million over the three. The main session fixed the one
gap the reviewer found itself, with a test, and did not have that fix reviewed.

These are few runs, and four more that the limit stopped before they did any work are not counted. Not
run: a second control on the larger change, the Codex app or TUI, another model or effort level, Gemini CLI. The reviewer's brief is
encrypted in the rollout, so what the parent put in it is not checked. All runs were on one machine,
with its user-level `AGENTS.md`, MCP servers and an installed copy of this plugin, and each project
marked untrusted for the run. It is a request to the model, and nothing enforces it.

Codex also reads a repo's own skills from `.agents/skills/<name>/SKILL.md`, as does Antigravity. To
share one with Claude Code, keep the real folder there and link it, from the repo root:
`ln -s ../../.agents/skills/<name> .claude/skills/<name>`. Cite the `.agents` path in docs: git tracks
the link, not the files behind it, so the checker flags a `.claude/skills/<name>/SKILL.md` citation as
drift. The default rule paths cover `.agents/skills/**`; a repo that sets `docFiles` or `claudeGlobs`
in `house.json` adds it there itself. Tried on 2026-12-23 with one made-up skill, one run each, on
macOS: Claude Code used it through the link, Codex 0.179.0 listed it, and `agy` 1.6.3 used it and did
not use a copy with `disable-model-invocation: true`, which its docs do not mention. In a cloud
session's container on 2026-12-25 (Claude Code 2.1.358, one `claude -p` run on Haiku 5.5 in a fresh
clone), the link survived the clone and Claude Code used the skill through it; a folder without the
skill did not know its answer. Not tried: Windows checkouts where the link becomes a text file.

A shared skill whose commands need the network needs Codex's network access too. On 2026-12-29 one
question that did not name the skill went to each agent, one run each, in a repo whose skill looks
things up in a hosted database. `agy` 1.6.4 picked the skill by itself, ran its commands and
answered with quotes that all matched the source. Codex 0.180.0 also picked it by itself, but under
`-s read-only` each lookup failed with `getaddrinfo ENOTFOUND`; it searched the files instead,
answered without quotes and said the check was unavailable. Not tried: Codex with network access.

At Codex 0.179.0, a skill whose
`agents/openai.yaml` sets `policy.allow_implicit_invocation: false` left the list the model sees
(`codex debug prompt-input`, with a real and with a symlinked skill folder), and per source an
explicit `$name` mention still loads it. A metadata file that does not parse is ignored with only a
log warning, and the skill was listed again.

`.codex-plugin/plugin.json` is the manifest. Codex 0.179.0 source tries a root `plugin.json` only if it
carries an Agent Plugins schema, then `.codex-plugin/plugin.json`, then `.claude-plugin/plugin.json`,
then `.cursor-plugin/plugin.json`. Before this manifest existed, Codex loaded the Claude Code one,
found no `hooks` there, and fell back to `hooks/hooks.json`, which is Claude Code's file and holds the
PreToolUse branch guard and the other Claude hooks. The Codex manifest sets `hooks` to
`./hooks/codex-hooks.json`; an explicit value replaces that default discovery. The loader enforces no
manifest field, so `name`, `version`, `description`, `author.name`, and `interface` follow the docs'
and the store's required set instead. Its `version` must equal the Claude Code manifest's, and
`tests/codex-plugin.test.mjs` fails when a release bumps only one. Skills are found in `skills/` by
default, so the manifest lists none.

`hooks/codex-hooks.json` holds one SessionStart command, `bash "${PLUGIN_ROOT}/hooks/arm-git-hooks.sh"`
(Codex substitutes `${PLUGIN_ROOT}` in the text and exports it). It is the script Claude Code's
SessionStart hook runs, unchanged: it reads `cwd` from the payload on stdin, prints at most one plain
line starting `house:` and always exits 0.

What is not settled, and what to rely on instead:

- Plugin hooks never run until the user trusts them, so the floor is not armed silently on the first
  session, and each plugin update needs the review again. At 0.179.0 in the TUI, after a version-only
  update of a trusted hook, `hooks/list` said `modified` and the next launch opened on "Hooks need
  review"; a relaunch with no update did not ask. `--dangerously-bypass-hook-trust` skips the review.
  Until then the vendored git-hook floor is armed only by `house render --apply`, and `house doctor`
  reports whether it is.
- The hook fails open. Per Codex 0.179.0 source, exit 0 with plain stdout adds the trimmed text as model
  context; a non-zero exit or a timeout marks the run failed and the session continues; stdout that
  looks like JSON but does not parse is also failed. A session stops only on JSON `{"continue": false}`,
  or on a failure of a hook that sets `"onFailure": "block"`. The script never prints JSON and
  `codex-hooks.json` sets no `onFailure`, so nothing here stops a session. The guarantee is the git
  floor and the remote branch ruleset, as on every non-Claude target.
- `house doctor` prints `unverified` for Codex. It could say more, which is not built (source read at
  0.179.0): the session files under Codex's `sessions/` folder save the `AGENTS.md` text the model was
  given, so a check could report that the block reached a session in this checkout. They do not save
  hook runs, only what a hook printed, and `arm-git-hooks.sh` prints only when it has something to
  report. `hooks/list` says whether a hook is trusted, not that it ran. The session file format is
  Codex's own.
- The skills tell a Codex host to run `node <dir holding skills/>/scripts/house <args>`, since no
  plugin-root variable is set in its shell.
- The PreToolUse branch guard and the orchestration, idle-cache, resume-cost, and instructions-loaded
  hooks are Claude Code only and are not ported, so there is no tool-call guard on Codex.

### Calling Codex from a Claude Code cloud session

`/house-rules:codex-review` has Codex review one diff as a second opinion. It comes with the plugin,
so it needs no change in an adopter's repo. It is manual-only, and the session-start text does not
name it. The owner decided that on 2026-12-29 (issue #750): one like-for-like comparison is too few to
put a tool that needs a sign-in each time into every adopter's sessions.

That comparison is one adopter's pull request on 2026-12-26: the house refuter
and Codex, both on the same commit, neither shown the other's report. Each reported seven findings, and
three were the same. Of the refuter's own four, one was a malformed connection string that printed its
password, which it found by running the code. Of Codex's own four, all from reading, the session took
two as real: one was fixed and one was listed as a known limit. That is one change, so it shows that
each can find what the other misses, not how often.

The person signs in to their own ChatGPT plan with a device code, once per cloud session. The owner
chose that on 2026-12-28 over an API key, which OpenAI recommends for automation and bills at API
rates (https://learn.chatgpt.com/docs/auth). The price is that an unattended session cannot use it.
Saving `auth.json` in the environment is not a way round that: OpenAI's guide allows one machine or
one serialized job per copy, and rules out public repositories
(https://learn.chatgpt.com/docs/auth/ci-cd-auth).

In a cloud session the skill is there only when the plugin is added to the claude.ai account, since a
plugin that a repo or a machine declares is not installed there.

Codex reviews a fresh clone, under the settings in `plugins/house/skills/codex-review/config.toml`
and a `CODEX_HOME` of its own. The first version ran `codex exec -s read-only` in the checkout. Codex
then reviewed the skill twice, and the owner asked for the findings that held to go in. What they
found, each confirmed by a run:

- `-s read-only` stops writes, not reads: a sandboxed command printed a file from the home folder. A
  permission profile (https://learn.chatgpt.com/docs/permissions, in beta) now limits reads to the
  clone, Codex and system files. A sandbox flag on the command turns the profile off, and the run's
  header prints `sandbox: read-only` either way.
- `codex sandbox` passed the session's variables on, keys among them. `shell_environment_policy` now
  passes only the core ones.
- `codex login status` exits 0 for an API key, and `CODEX_API_KEY` wins over a ChatGPT sign-in, so a
  review could be billed. `forced_login_method = "chatgpt"` refuses that key.
- A `model_provider` in the person's own settings redirected the review.
- `--base` compares the working tree with the base, so uncommitted edits got in. A clone has none, and
  it also works from a worktree, whose git folder lies outside the checkout. The clone needs
  `--no-local`: a plain one copied a file that had been staged and never committed.

One finding was not taken: that Codex should ignore the branch's own `AGENTS.md`, since a branch can
steer its reviewer there. That file is how Codex learns the repo's rules, and the skill has each
finding checked and names the risk.

Tried on 2026-12-28 in a cloud session with codex-cli 0.180.0 and unrestricted network access: the
install, an approved device sign-in, and reviews that took about 2 to 4 minutes. In a real run under
the profile, reads of the original checkout and the home folder failed, as did a write. `node` is
outside what Codex can read there, so it cannot run a repo's tests or `node .house/check.mjs`.
`--no-subagents` is refused for a review, and `--base` cannot be combined with a prompt. Skills in the
person's own `~/.agents/skills` are still listed to the model, whatever `CODEX_HOME` is.

Not run: macOS, and an environment with limited network access. The three hosts the skill names are
the ones seen in these runs, so a limited environment may need more.

### Using Antigravity

There is no `antigravity` target, plugin or hook. Antigravity's CLI, `agy`, reads the root `AGENTS.md`,
so the block that the `codex` target renders is what carries the rules to it. The results below are
from live tests on 2026-12-23 with agy 1.6.1 to 1.6.3 (it updated itself during the tests) and Gemini 4
Hydrogen, in throwaway clones of this repo. They are few runs; where no count is given, read a result
as a single observation.

- **The block was followed, in most of what it asks.** In four of four runs agy ran the `--coload-for`
  matcher without being told about rules: writing a workflow, changing a script and its test,
  reviewing a planted diff, and adding a line to `README.md`. In three of the four it then opened every
  rule file listed. The README run, at low effort, ran the matcher and skipped the file. The review
  found every planted defect. The script change ran the tests and `npm run check:house`, then gave
  only the request and the diff to a new reviewer. No run was large enough to show whether agy starts
  a worker first, and none was a long session.
- **The git-hook floor holds, but agy does not arm it.** Both runs told to commit read `--floor-status`
  first. Where the floor was armed, the hook refused a commit on `main`; agy reported that and offered
  a branch. Where it was not, agy reported it and stopped without committing, and the headless run
  still ended with status SUCCESS. A clone that only agy has used stays unarmed until
  `house render --apply` or a Claude Code session there arms it.
- **Scoped rules in `.agents/rules/` did not load.** Google's docs
  (https://antigravity.google/docs/rules.md, read 2026-12-23) describe `trigger: glob` rules that load
  when the agent works with a matching file. With agy 1.6.3, in a fixture with a codeword in each rule,
  none loaded in six headless runs and one interactive one that read or edited a matching file,
  across five ways of writing the glob. An `always_on` rule in the same folder loaded every time. So
  the `AGENTS.md` block stays the route; test this again when agy's changelog mentions glob rules.
- **Do not install the house plugin in agy.** `agy plugin install` converts the Claude Code plugin and
  reports its PreToolUse hook, the branch guard, as installed. Fed the payload agy documents, that guard
  allowed a commit on `main` that it refuses in Claude Code's format. The conversion also brings the
  manual-only skills and an orchestration text written for Claude Code. The hook that arms the floor did
  work with agy's payload. These were hook scripts run by hand; no agy session was run with the plugin
  installed.
- **A long `AGENTS.md` is cut.** Antigravity's bundled rules doc says: "Each rule file is capped at
  24,000 bytes (after expanding `@[label](path)` includes) and truncated on line boundaries when over
  the cap." With agy 1.6.3, an `AGENTS.md` of 23,900 bytes reached the model whole; one of 24,600
  bytes lost its last line, and the model said it was truncated by 618 bytes. The checker warns past
  the cap; it measures the file as written, without expanding includes.
- **Headless runs are not read-only by default.** `agy -p` with no mode set wrote a file and ran a
  shell command without asking. `--sandbox` and `--mode auto` blocked the network but let a shell
  command create a file outside the repo. With `--mode plan`, the first denied write ended the run
  with an empty answer and exit code 0, so do not read the exit code as success.
- **A read-only run.** A run held read-only when `--settings` set `agentMode` to "" and
  `permissions.deny` to `write_file(*)`, `command(*)`, `execute_url(*)`, `download_url(*)` and
  `mcp(*)`. That denies commands, so such a reviewer cannot run the `--coload-for` matcher: the caller
  runs it and puts the listed rule files in the prompt. One review done that way found both planted
  defects and cited the github rule by its heading.
- **Cost varies widely; two reviews were measured.** That review, at high effort on a two-file diff, used
  about 23 percent of a personal account's weekly quota and needed more than 100 seconds. One at
  medium effort on a six-file diff used about 4 percent and took 31 seconds. Allow a long timeout, and
  read `agy usage` before and after.
- **Terms.** Google's FAQ (https://antigravity.google/docs/faq.md, fetched 2026-12-23) says that
  "running the unmodified Antigravity CLI in headless mode (`agy -p`)", including "calling it as a tool
  or subagent from another harness", "is permitted". Its terms (https://antigravity.google/terms, same
  day), for use outside Team plans, say: "We use Interactions to evaluate, develop, and improve Google
  and Alphabet research, products, services and machine learning technologies". The opt-out is Enable
  Telemetry in agy's `/config`; check it before sending private code.

## Make a procedure a skill, not a rule

repo-a's six `.claude/commands/*.md` files are each a one-sentence `description:`
frontmatter naming the exact table and filter the pipeline walks (e.g. `bootstrap-candidate.md`,
258 lines), keeping the procedure itself out of a rule file.

repo-d's `merge-and-deploy/SKILL.md` (51 lines) carries a named "Hazards" section documenting
two dated multi-session failure modes from 2026-07-04 and 2026-07-05, the source for "give the
skill a hazards section naming what has actually gone wrong."
The same skill is also the fleet's worked shape for a ship procedure, and the shape is worth
naming as a sequence rather than only as the sum of its steps (SB-014): pre-flight, push and open
the PR, merge, fast-forward the main checkout, run the ordered deploy, clean up the worktree and
branches, and close by reporting what actually shipped. Several of those steps carry their own
rules elsewhere in this handbook (the ordered deploy is deployment.md's, the cleanup order is
github.md's), which is exactly why the sequence needs a home of its own: a reader who meets the
steps one at a time never learns they are one procedure.

repo-e's `CLAUDE.md` documents the hot-reload caveat plainly: "skill changes are picked up
on the next CLI start (no hot-reload)." Its `SKILL.md` states its own portability note out loud,
keeping "mechanics only" in the skill body while personal selection and voice rules live in
separate instruction files (`resume_instructions.md`, `tiering_instructions.md`), so the skill
itself stays copyable to another repo.

Anthropic's guidance backs the shape: move multi-step procedures and reference material into
skills, where only the description costs context every session (code.claude.com/docs/en/features-overview),
and build a few evaluations before writing extensive skill or rule documentation, "or you document
imagined problems instead of real gaps" (platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices,
item 11).

Native floor, as of 2026-09-28: the harness's docs already point reference material in a growing
instruction file to a skill or a path-scoped rule (https://code.claude.com/docs/en/context-window). What it does
not say is what the skill then owes its caller.

Added 2026-11-11 (#533): a consumer audit found hazard facts for an action living only in a skill body. Review of 2026-11-11 confirmed the mechanism: a skill body loads only when the skill is invoked, so a hazard kept only in `SKILL.md` is missed when the action is taken another way. It is session judgment, not tested against transcripts, and the audit is not available here. Not verified: a case where a session took a guarded action without the skill and did harm; the audit shows where the facts lived, not that they were missed. The clause points a must-hold hazard at the hook rule rather than at always-loaded prose, which would add context cost (#530).

## Keep a skill body short, its references one level deep, and its name equal to its directory

repo-a's `.claude/skills/README.md` (about 40 lines) is the direct source of the cap:
skill body under 500 lines, "when it grows past that, move detail into `references/`, don't
append"; references exactly one level deep, "Claude partial-reads nested files and misses
content"; a default with an escape hatch rather than a menu, and "assume Claude is smart."

repo-c's skills README adds a clause repo-a's lacks: "reference files over 100 lines open
with a table of contents, so a partial read still shows scope." Its own README then demonstrates
the failure the rule guards against: it names `.claude/skills/data-story` as "the worked example
of the multi-file pattern below" and backtick-cites one of its reference files, and neither exists
in repo-c (`data-story` is a repo-a skill). This survived because repo-c's drift scanner
never scans `.claude/skills/`, even though `maintaining-docs.md` lists `.claude/skills/**` in its
own `paths:`.

The checker's 500-line warning on a skill body yields to a `lengthLimits` entry for skills, which
overrides it, and its `shape` check fails a plugin skill whose name differs from its directory
as it does a personal one.

Native floor, as of 2026-09-02: SKILL.md frontmatter fields and the skill listing context
budget, where a personal or project skill's `name` sets the command and the directory name also
invokes it, and where the 500-line figure is a tip rather than a limit
(https://code.claude.com/docs/en/skills, re-read 2026-10-21).

## Disable model invocation on a skill with side effects

repo-a's `data-story` skill makes its own later phases explicit opt-in gates: a four-step
pipeline (Conceive, Explore, Bulletproof, Shape) where "Steps 3 and 4 are explicit opt-in gates,"
never an automatic continuation from exploration into a published finding.

repo-b's deployment rules document the automatic-mode interaction directly: an allow-listed
production deploy can still be classifier-blocked in an automatic mode, and the fix is explicit
intent, not a route around it (`.claude/rules/deployment.md`). repo-a shows the same
behavior in production: `npm run deploy` is soft_deny-blocked by design and needs explicit intent,
a `/permissions` retry, or an `autoMode.allow` rule before it will run.

Anthropic's guidance names the mechanism: set `disable-model-invocation: true` on any skill with
side effects, because "it saves context and guarantees only you fire it" (code.claude.com/docs/en/features-overview,
item 10).

Native floor, as of 2026-09-02: the `disable-model-invocation` frontmatter flag
(https://code.claude.com/docs/en/skills), print mode expanding a skill named in the prompt
string before the turn starts (https://code.claude.com/docs/en/headless), and the auto
permission mode, where a classifier reviews most actions instead of a person. The skills page
adds `skillOverrides` set to `user-invocable-only` for a skill whose file you do not edit, which
plugin skills ignore, and says a `verify` or `simplify` skill Claude cannot invoke no longer runs
before each commit (https://code.claude.com/docs/en/skills, fetched 2026-10-21).

Claude Code 2.1.337 added "Run in background" for a running skill in Desktop, cloud and Remote
Control sessions, except on third-party providers, and its changelog says "`background: false` in
its frontmatter keeps it in the conversation"
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-12-05).
The skills page, fetched the same day, still documents `background` only for a skill with `context:
fork`, where `false` waits for the forked subagent's result in the turn that invoked it and a
backgrounded fork runs with the narrower tool set of background subagents
(https://code.claude.com/docs/en/skills). A skill that stops to wait for the person at an opt-in
gate has to stay where the person can answer, so the plugin's bootstrap, sync, wrap-up,
cost-advisor, codex-review, revise-docs, test-audit, run-deep-research, linear-project and
trim-claude-md skills, each of which waits for the person before it applies, merges, picks a path, saves an edit, creates
an issue, or starts a run, set `background: false`.

Five shipped skills stay open to the model under the rule's exception (#921): `run-deep-research`,
which the sessions rule and the orchestration text send Claude to before a `/deep-research` run, and
which asks before it launches or extends one; `revise-docs`, which the wrap-up skill sends Claude
to, and which shows an edit and waits before saving it unless told to make it or run from a wrap-up;
`trim-memory`, which the auto-memory rule and the harness's shorten reminder send Claude to, and
which starts one agent at most and edits only memory files, adding lines and moving whole ones after
a backup; `linear-project`, which a `Tracker:` line and the wrap-up skill send Claude to, and which
shows the whole draft and creates nothing before a yes; and `trim-claude-md`, which the checker's
size warning and the docs rule send Claude to, and which asks before it starts its agents and stops
before a pull request. Called directly, `revise-docs` also shows the text of an upstream issue or
comment and asks before posting it, since that repo is public; in a wrap-up it files without asking
(ADR 0025).

## Set the model explicitly on every subagent and workflow agent

repo-a's `bootstrap-candidate.md` states the requirement as a hard stop: "this command
requires Opus-class reasoning... If the session is on Sonnet or Haiku, stop and ask the user to
switch models before continuing, drafting these surfaces on a smaller model degrades the editorial
bright line and produces work that has to be redone." The same command pairs it with a cost
constraint stated as an invariant the procedure may not break: "this runs under the user's
existing Max subscription, not via the paid Anthropic API... Do not switch to the paid API."

The gap this rule closes was found empirically, not inherited from precedent. Across repo-b and
repo-c, model tiering does not appear anywhere in `.claude/`, `CLAUDE.md`, or `docs/`; the survey
states it outright: "No model tiering exists anywhere... If the unified package wants
model-tiering guidance, it will be written fresh, not harvested." The actual source is a
repo-a memory feedback item: an omitted model on a subagent or workflow-agent call
falls through to the session's model when the subagent model variable is unset, so a wide fan-out runs at whatever tier the session
happened to be in at the time.

Anchor named in the rule file: an eval pair at `plugins/house/evals/explicit-model-tier/`, whose
two arms differ only in whether each call sets a model explicitly.

Native floor, as of 2026-09-28: the print-mode `--max-budget-usd` ceiling (`claude --help`), the
SDK `maxBudgetUsd` option, which counts subagent spend and refuses further spawns at the cap
(https://code.claude.com/docs/en/agent-sdk/subagents), and the managed `availableModels` list,
which is applied as given rather than merged with a project's own (https://code.claude.com/docs/en/settings#combine-settings-across-scopes).

Bundled workflows inherit the session model on every agent, 2026-09-18: `/deep-research` in
Claude Code v2.1.276 names no model on any of its five stages and takes only a question string as
args, so a Fable session ran its roughly 100-agent fan-out on Fable. The public docs confirm the
Workflow tool has no model field (`WorkflowInput` at
https://code.claude.com/docs/en/agent-sdk/typescript). `CLAUDE_CODE_SUBAGENT_MODEL` is a
session-wide default, but re-verified against the installed v2.1.278 binary (`strings` on
`~/.local/share/claude/versions/2.1.278`) it is no longer the only one: `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`
also exists, and when set it makes the harness drop the `model` on every subagent and workflow-agent
call and warn ("Workflow agent model … ignored: CLAUDE_CODE_SUBAGENT_MODEL_FORCE is set"), forcing
every one of them onto `CLAUDE_CODE_SUBAGENT_MODEL`, or the session model when that is unset,
regardless of what a script or an `Agent` call pins
(https://code.claude.com/docs/en/model-config). Per-call `model` and `effort` options are also no
longer documented only in the bundled `/workflow-authoring` reference: the public workflows doc
now covers them too, under its Cost section ("Claude Code picks each workflow agent's model in the
same order it uses for subagents… A model the script names for a stage counts as the per-invocation
model in that order", https://code.claude.com/docs/en/workflows#cost). The fork is not vendored as
text, because the script is Anthropic's and this repo is public; instead
`check-deep-research-upstream.mjs` reads it out of the installed binary, adds a model, an effort and an
agent type to each of its five `agent()` calls, applies an args map, and refuses if any pin anchor no longer matches exactly once. Sunset: the check
exits 2 when native agent() calls carry a model inside one of the five agent-option regions the
pins already locate, or native args read a per-stage model map (`args.models`); accepting an
object alone no longer counts, since the Workflow tool has always accepted object args and that
proves nothing about models by itself.

The fan-out is fixed, not the model, 2026-09-20: twelve `/deep-research` run records on this
machine (2026-08-31 to 2026-09-18) show the same shape whatever the question. The native
script hard-codes three votes on the top 25 claims, so any question that yields 25 claims spends
75 verifier agents, and its fetch cap of 15 only applies to medium and low relevance, so
high-relevance hits overshoot it (23 to 28 fetched in every run). Every full run therefore lands
at 100 to 111 agents; the 2026-09-18 legal run on the pinned fork was 111 agents and 6.37M
tokens with the pins working (109 on Sonnet, 2 on Opus), and 70 percent of the tokens were the 75
verifiers at a median 57K each, since each one runs its own web searches. The two runs near 200
were a hand-edited copy with the claim cap raised to 55 (227 agents, 10.5M tokens, 2026-09-09)
and an older record format that wrote two meta files per agent. The fork now replaces the four
constants with a depth preset (`args.depth`: light at about 35 agents, standard at about 70,
deep at about 130; any field via `args.budget`) and bounds the bypass, so the caller sizes the run to the question and the run
logs its ceiling before it starts. The session-side floor is `CLAUDE_CODE_SUBAGENT_MODEL` in
user settings: the docs put it third in resolution order, after a per-call model and an agent
definition's own, for subagents, teammates, and workflow agents alike
(https://code.claude.com/docs/en/sub-agents), so with it set to the tier below the session's (the
usual case: Sonnet under an Opus session) an omitted model no longer lands on the session model,
and a pinned call is unaffected.

The fork was not being run, 2026-10-03 (#132): `/deep-research` resolved to the bundled workflow,
whose agents name no model, because nothing told a session to run the fork by path and the
checker's baseline had fallen behind (2.1.276 against an installed 2.1.288, so it exited 1). The
checker now has `--install[=<path>]`, which rebuilds the fork to
`~/.claude/workflows/deep-research-tiered.js` (the harness loads user-level workflow files and
lists it as `deep-research-pinned`), the session-start text says to run it by `scriptPath` and
state the depth, and the harness-triage routine runs the checker and reinstalls on drift. The
baseline is 2.1.288.

A light run read two or three of its five angles, 2026-12-12 (#716): the fork's fetch loop
runs every search first, then decrements one shared slot counter angle by angle in
`scope.angles` order (the order #668 fixed), so the first-listed angles take every slot and the rest are logged as filtered (`AI agent test-writing guidance: 0
novel (5 filtered)`) and counted in `stats.budgetDropped`. Five light runs for #710 and #711 each
fetched 8 to 10 sources from two or three angles (the three whose counts were read dropped 14
to 17), and the syntheses then reported no surviving claim on the unread angles (`research/test-reduction/2026-12-12.md`, Depth
section; the same gap is in `research/test-concurrency/2026-12-11.md`). Resuming each with
`budget.maxFetch: 40` read every source, and served only the scope and search agents and the fetches ahead of the first added one from cache
("14 of the journal's 57 saved results served from cache"), because the added fetch calls start
ahead of the verifiers: the five resumes ran about 1,090 agents on top of 444 for the first
passes, and one quoted at 60 to 100 agents took 230. The machine slept during three of those
resumes, seven verifier agents failed with "Your computer went to sleep mid-response", and six
claims came back unverified. The rule therefore prices a raised fetch budget as a new run, reads
an angle with nothing fetched as unread, and keeps the machine awake.

The baseline moved to 2.1.323, 2026-11-13: the native body changed for the first time since
2.1.288 (sha256 `9182a5e7634c`). Its URL dedup key now keeps the query string, minus `utm_*`,
`gclid`, `fbclid`, and `msclkid`, so two pages that differ only by query no longer merge. Every
model, effort, prompt, and budget pin still matched exactly once, so `--rebuild` succeeded and the
fork's own changes are unchanged.

The fork could not run from its stable path, 2026-10-04 (#139): the Workflow tool refused
`scriptPath` at `~/.claude/workflows/deep-research-tiered.js` ("scriptPath must be a script path
this tool returned, or a file you can already read (the working directory or a directory you have
added)"), and the run worked only from an unchanged copy in the session scratchpad. The
session-start text, the claude-code rule, the `--install` message, and the fork's `whenToUse` now
say to copy the fork into the scratchpad and run the copy. The workflows page, fetched
2026-10-21, states the rule as a readable file: a script outside the working directory needs its
directory added with `/add-dir` or a Read allow rule
(https://code.claude.com/docs/en/workflows). The same run spent all 15 standard
verify slots on two of five angles, because the native selection sorts every claim globally by
importance and source quality and takes the top N. The fork keeps that sort as the order within
each angle (a claim's angle is the search angle that found its source) and deals the slots
round-robin across angles. Since 2026-10-21 (#355) a capped run also verifies central claims
first: the slots fill tier by tier (all central, then supporting, then tangential) and are dealt
round-robin across angles inside each tier, so a tangential claim never takes a slot ahead of a
central one from another angle. The cap also scales with the question: `minPerAngle` slots per angle
that produced claims, clamped to `maxVerifyCeiling`, so the depth log states the ceiling-based
worst case; an explicit `budget.maxVerifyClaims` lifts the ceiling to match, so a request above
it is honored rather than clamped. A run that still drops claims returns a `verifyNote` naming how
many it verified and how to extend the same run: `resumeFromRunId`, the original args unchanged,
plus a larger `budget.maxVerifyClaims`. The Workflow tool returns completed calls with unchanged
prompt and options from cache. For agents run inside `pipeline()` and `parallel()`, where the fork
runs every search, fetch, and verify agent, that holds from Claude Code 2.1.305, whose changelog
(fetched 2026-10-21, https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md)
reads "Fixed Workflow resume re-running already-completed `pipeline()` and `parallel()` agents
instead of serving them from the run's journal"; on an older CLI an extension re-runs those
finished agents, so it costs nearly the whole run again and not the extra agents the note counts.
A run resumed after a usage limit had the same gap until Claude Code 2.1.318, whose changelog
(fetched 2026-11-03, same URL) reads "Fixed workflows re-running finished agents when resumed after
a usage limit"; on 2.1.305 to 2.1.317 such a resume re-runs finished agents as an older CLI does.
A changed depth or budget field (votes, say) would rewrite every verify prompt; with the args held
and a deterministic selection, a larger cap keeps every verify call already made and appends the
rest. The script cannot read its own run id, so the note says "this run's id" and the session
supplies the id the tool returned.

Verification thoroughness is now set before the run, 2026-10-21 (#355). A light run verified 8 of
42 claims and the extension was proposed only after the maintainer read a thin report, so the
session proposes the verify setting with the depth before launch, each option with its expected
agent count, and launches only on the answer: all claims, which is `budget.maxVerifyClaims: 500`
and lifts the ceiling, or a stated cap. "All" is 500 and not a count because a resume with a cap
equal to the previous total (42) re-extracted 45 claims and left 3 unchecked. After the run the
session checks that `unverified` is empty and `stats.claimsExtracted` equals
`stats.claimsVerified` on a full run, or, on an early return with `stats.claims` above 0,
`stats.claims` equals `stats.verified` (zero claims has nothing to verify). The `verifyNote` and
`resumeFromRunId` extension stay as the fallback for a run that still dropped claims; the presets
and the verify cap are unchanged.

The ask did not show how large a run was, 2026-12-20 (#873). An all-claims run asked as "about 310
agents, about $37" used 290 agents and 15.4M subagent tokens, its own log line said "at most ~1540
agents" and the ask did not relay it, and three more all-claims runs were launched together on one
approval, about 45M tokens. That 1540 was not an upper bound: it assumed five angles, and the scope
schema allows six (`maxItems: 6`), and the retry pass reruns each verify vote that made no web lookup.
`upperBoundAgents` in the fork now counts every `agent(` site (1 scope, 6 search, `maxFetch` plus
`fetchOverflow` fetches, twice `maxVerifyCeiling` times votes for verify and its retries, 1 synthesis),
which then gave 66 (light), 178 (standard), 281 (deep) and 3041 for all claims at deep. The ask now states
agents, tokens and dollars for every option, an all-claims option states its expected and upper-bound
agent counts, and the line for a separate confirmation is the upper bound of a deep run at its default
verify cap, `upperBoundAgents` over `DEPTH_PRESETS.deep`, so it moves with the presets. A batch is
totalled against the same line by the session, because the fork sees one run. The fork returns an
`error` before starting any agent when a run is above the line and `args.confirmedMaxAgents` is missing
or below the run's upper bound; no preset or default cap changed. `--workflow-estimate` splits its
tokens into those without cache reads and the cache reads, because it averages every workflow agent on
the account and ran about three times the 53k per agent that run measured. A session reinstalls the
fork with the checker's `--install` to get the check, and the skill tells it to check the installed
fork before launch, because the checker reads only the bundled script. The checker's own default run
does not report a stale installed fork: `house doctor` does, with logic in `plugins/house/scripts/house`
that would have to move into a shared export, and a stale fork would need its own place in the checker's exit-code contract.

An empty fetch spent its slot, 2026-12-24 (#971). Every fetch is picked before the first one
returns, so a 403, a 404 or a page without the content left its slot unused while results sat in
`stats.budgetDropped`. Across 32 runs on one machine, 2026-11-28 to 2026-12-20, 110 of 682 fetches
came back with no claims, in 28 of the runs, and for 76 of the 110 the run still had a result it
never fetched. After the fetch round the fork now fetches one unread result per empty one, in one
extra round: an angle that lost a source draws its own next result, and what it cannot supply is
dealt across the angles, those first. A URL already fetched is skipped, a refilled one leaves
`stats.budgetDropped`, `stats.slotsRefilled` counts them and `stats.fetchedPerAngle` includes them.
A `null` result counts as empty, because the runtime returns it for a skipped agent and for one that
died, and a spent token budget gets no refill, since `agent()` would throw. `upperBoundAgents` counts
the round as at most `maxFetch` plus `fetchOverflow` more fetches, and the two rounds together at no
more than the 36 results six searches can return (`maxItems: 6`), or the first round alone where that is set higher, which moves the bounds to 76
(light), 194 (standard), 284 (deep, so the confirmation line too) and 3044 for all claims at deep.
`stats.fetchedPerAngle` counts results dealt, so an angle whose every fetch failed still showed its
full count (#981). `stats.sourcesWithClaimsPerAngle` counts, per angle, the sources that gave a
claim, on every result returned after the fetch round, and the skill's result check reads it.

The all-claims bound counted claims no run can produce, 2026-12-29 (#1059). `upperBoundAgents`
counted `maxVerifyCeiling` claims, which `maxVerifyClaims: 500` lifts to 500, so the 3044 above was
out of reach. Claims come from at most `maxFetch` plus `fetchOverflow` sources, since a refill fetch
only replaces one that gave none, and `EXTRACT_SCHEMA` allows 5 from each (`maxItems: 5`). The bound
now counts the lower of the two figures, which puts all claims at 228 (light), 644 (standard) and
1034 (deep) and leaves the presets at 76, 194 and 284, so an all-claims light run is under the
confirmation line. The 5 is a literal in the fork, as the 6 and the 36 are, because the schema is
declared after the budget block. A changed native script shows as drift in the checker, which hashes
the whole script, but a rebuild does not compare these literals with the schemas.

A broad question spreads a fixed verify cap thin, 2026-12-14 (#741). Two `standard` runs at the
default cap read 19 sources and extracted 73 claims, and 20 sources and 87 claims, and each
verified 15. Fifteen claims over every sub-topic leaves each two or three and some none, so one
topic per run concentrates the cap. The `run-deep-research` skill tells the session to propose that
split before launch, with no number or threshold, as a judgment about the question. The advice lives
there and here, not in the injected orchestration defaults.

The procedure moved to a skill, 2026-12-16: the fork checker's verdicts, the depth, the verify
setting, the after-run checks and the rules for extending a run left the sessions rule and the
session-start text for `plugins/house/skills/run-deep-research/SKILL.md`. The rule loaded them in
every session that touched `.claude/**` or `CLAUDE.md`, and the session-start text in every
session, while only a session running deep research needs them. Both keep the two points that
guard spend, never run the bundled name and launch only on the user's answer, plus the pointer. Where
a dated note in this section says the rule or the session-start text holds one of these
instructions, read it as the skill.

The scope agent ran the searches itself, 2026-10-07 (#230): a `standard` run sat in Scope for 20
minutes and was stopped by hand (run `wf_7669cf26-64a`). The scope agent, on Opus and inheriting
the session's `max` effort, loaded WebSearch through ToolSearch and ran 15 searches in three
rounds of five, because `agent()` has no tool allowlist and the native scope prompt ends with only
"Structured output only." The fork pinned `model` on all five stages but no `effort`, so every
stage, the Sonnet searchers, fetchers and verifiers included, ran at the session's. The fork now
adds an `effort` to each pin (an `EFFORTS` map, defaults medium with synthesize high, overridable
through `args.efforts` and logged like `MODELS`) and a no-tool sentence before the closing line of
the scope and synthesize prompts; the prompt text is the only lever, so the rebuild refuses unless
each anchor matches once. A control run (`wf_2c15b854-cbc`, same question and args) made one tool
call, the StructuredOutput, and returned five angles in 9 seconds.

The verifiers refuted faithful quotes for a weak source, 2026-10-19 (#295): a `standard` run (71
agents) refuted 5 of its 15 verified claims, at least 2 of them on a source-quality rubric the
question set, with the quote confirmed in the source. The native verify prompt says to refute for
a "low-quality source for strong claim" and for "marketing fluff", so a named practitioner's
opinion, quoted correctly, went 0-3 and the synthesis reported no guidance. The fork now splits
"does the source say it" from "how much does it weigh". A verdict carries a `basis` (supported,
weak-source, unsupported, contradicted, outdated); a verifier refutes only when the source does
not say the claim, and a faithful quote from opinion, vendor or forum material is labelled
`weak-source`, even when the question sets a rubric. The script enforces it too: the tally turns a
refute whose basis is `weak-source` into a surviving vote, so a verifier that ignores the prompt
cannot kill the claim. The synthesis sees `Weak source: n/m` on such claims and is told to report
them as what they are, and the run returns a `tierNote` giving claims refuted on content, claims
kept with the label, and how many of those the native tally would have refuted on weakness alone.
The rebuild refuses unless each new anchor matches once.

The fork's stages run as their own agent, 2026-12-25: the fork named no `agentType`, so every agent
ran as the harness's default workflow agent. Observed in one account's transcripts since 2026-12-15,
across 12 runs and 2,532 agents: the 2,058 of the default type had a median first request of about
46,000 tokens. What each got at start was, by median, tool definitions 53 KB, the skill list 30 KB,
names of loadable tools 20 KB, instruction and memory files 16 KB, server instructions 16 KB and
forwarded messages 2 KB; at list price, assuming 3.8 bytes a token and no sharing between agents,
that was about $210 of the $268 those agents cost. In one of the runs, on Claude Code 2.1.358, the
search, fetch and verify stages ran as `house-rules:researcher`: all 476 agents returned a
structured answer, all 432 votes had checked a source, and the median first request was about 26,700
tokens, about 9,700 of them instruction and memory files. An agent with `omitClaudeMd: true` and the
four tools, probed on 2.1.358 through the Agent tool rather than the Workflow tool, got no
instruction or rule file and started at 5,337 tokens in a headless session with no server
instructions. A small live run of the fork followed the same day, in a throwaway repo and held to four
sources and four claims: 19 agents of the type, all with an answer and no tool error, a median first
request of 6,052 tokens and $0.055 an agent at list price. A code word in the repo's `CLAUDE.md` and one
in the chat reached none of them. Every agent that made a second request got the instructions of the
session's 14 connected servers with it, 17 KB, though it holds none of their tools. A run at standard
depth followed, on a real question, from an empty folder and with no connected server: 79 agents, all
with an answer, a median first request of 7,413 tokens, $0.078 an agent, and every one of the 54 votes
had checked a source. Its owner scored the report against 27 facts written down beforehand: 17 right, 3
partly right, none wrong and 7 missing, 4 of those found and left unchecked (#1010). One question scored
by one session shows that the agents work at full size, not that they do better than the old type.
That the field also removes the memory index was observed on 2.1.305 (#325). The field
itself is documented (https://code.claude.com/docs/en/sub-agents). All five stages now run as
`house-rules:deep-research-stage`, with WebSearch, WebFetch, Read and Grep. Read and Grep stay
because agents opened the PDFs and text files WebFetch saved. Bash, Edit and Write do not, since a
page an agent reads can try to give it orders; such a page can still ask for a local file to be read
and put in a URL. There is no fallback to the default type, which would hand those tools and files
back without saying so. The fork's own entry in the skill list,
which every session on the machine loads, also shrank: its `whenToUse` had repeated the args and the
launch rules that the `run-deep-research` skill holds, and now points at the skill.

The roster and the session-start text, 2026-09-20: the variable is a floor, not a way of working,
and the way of working was being retyped into prompts ("subagents on lower models, and here is
how to use them"). The plugin now ships it. Five agents under `plugins/house/agents/` (scout on
Haiku, researcher and builder on Sonnet, refuter and debugger on Opus) each pin model, effort,
and tools in frontmatter the harness enforces, and none lists the Agent tool, so none can spawn;
they load in every session as `house-rules:<name>` at the lowest priority, so a project or user
agent of the same name wins (https://code.claude.com/docs/en/sub-agents). A SessionStart hook
injects `plugins/house/orchestration/ORCHESTRATION.md` under
`hookSpecificOutput.additionalContext` on startup, clear, and compact, the same mechanism the
superpowers plugin uses for its own introduction; a missing file emits nothing and exits 0. The
text is directives only, under 120 lines, because every session pays for it. Both are a port of
SirRuggie's claude-code-orchestration-kit (MIT, consulted 2026-09-20 at its commit of 2026-09-13),
minus its task-bucket system and `/task` command, which this package has not adopted;
`scripts/check-orchestration-kit-upstream.mjs` pins that commit and exits 1 when the upstream
branch moves, with `--diff` for the stat of the ported paths, so re-porting stays a deliberate PR
rather than a re-fork. The same commit is the kit's entry in `scripts/upstream-pins.json`, which
`npm run check:upstreams` walks for every REUSE and BORROW row in `docs/handbook/upstreams.md`.

What may be cut from the session-start text, 2026-12-16: only what the same session loads from
somewhere else, such as an agent's own description, or what the text says twice. A repeat of a
path-scoped rule stays. In the load logs since 2026-11-28, 61 of 80 sessions in the adopting repos
loaded no rule body (the logs are trimmed as they grow, so read it as a strong hint), so for most
sessions the session-start text is the only copy of its model, worktree and review instructions.

The Briefs section tells CURRENT STATE to quote or point to existing research rather than
paraphrase it because one session's briefs turned a note's "hard to verify" into "cannot be
verified", stated a claim the research had refuted as fact, and misquoted; only a refuter that
checked against the source caught them, so the brief is not the thing to check against.

The SUCCESS row of the Briefs section asks for the output shape as well as the completion
condition because on 2026-12-13 two builders given the same job on two repos, with briefs that named the
result file and the summary's sections but not the file's keys, each wrote an `analysis.json` of
its own design: one keyed its
per-test rows `perTest` with `k1removable`, the other `tests` with `removableK1`. The session's
one script that read both crashed on the second repo with a `TypeError` until it was patched to
accept either. One occurrence, one session; the cost was a patch and a rerun, not a wrong result.
The text sat at its size budget (`tests/orchestration.test.mjs`), so the point went onto an
existing row as three words, not a new bullet; it matters most when several agents feed one
script or table.

The "fail loudly" floor the rule once stated does not hold on v2.1.278. The same binary's strings
show the real behavior: "Subagent model … is not in the availableModels allowlist; using the newest
allowed model in its family" and, on the workflows doc, "that agent runs on a substituted model
instead… The run's progress view in `/workflows` shows a warning naming both the requested and
substituted models" (https://code.claude.com/docs/en/workflows#cost). A blocked or unavailable
model is silently stepped down and only warned about, in the `/workflows` progress view for a
workflow agent or the session transcript for a subagent, never failed. That is why the rule now
reads a pinned tier as a request the run can silently step down from, with the checker and the
fork's explicit model map as what makes that request visible again. The sub-agents page,
re-read 2026-10-21, narrows the step-down: only a blocked family alias goes to the newest allowed
model in its family, any other blocked value falls back to the inherited model, and the warning
shows in interactive sessions only (https://code.claude.com/docs/en/sub-agents).

Two Claude Code 2.1.330 changes bear on what an omitted model resolves to (changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-11-21).
It "Changed skills that Claude runs with a `model` setting, other than `context: fork` skills, to
leave subagents, forks, compaction and `/recap` on the session's model", so the resolution order
above, which ends at the session model, now also holds for an unnamed call made during a turn a
skill moved to another model. The skills page (https://code.claude.com/docs/en/skills, fetched
2026-11-21) says a skill's `model` "applies for the rest of the current turn" and does not say
which model a subagent started in that turn gets. The line names only the model, so the rule's
effort order, which counts a skill's turn effort among those that win over the fallbacks, is left
as it was. The same release "Changed a subagent's model fallback to carry over: agents with no
model and forks it then starts run on the fallback", so below a subagent that fell back, an
unnamed call runs on the fallback model, not the one the order above names. Both are reasons to
name the model on every call, which the rule already asks; neither was observed in a run here.

The ladder after Opus 5.5, 2026-09-22: Claude Code 2.1.280 made Claude Opus 5.5 the default Opus
model ($4/$20 per Mtok, 5 percent cache reads, "Moderate" latency, API default effort medium,
always-on adaptive thinking), and the docs now say to start with Opus 5.5 for most workloads and
use Fable 5.1 ($10/$50, "Slower", default effort high) for demanding reasoning and
long-horizon agentic work, or when evals on Opus 5.5 at higher effort still fall short
(https://platform.claude.com/docs/en/about-claude/models/overview). The ladder is Fable, Opus,
Sonnet, Haiku, ordered by capability and cost together, and Opus is now the default session for
most work. Judgment stays on Opus even on an Opus session (the refuter, the debugger, and any
adjudication or synthesis whose verdict decides), because the verdict is the product and Opus is
moderately priced, not because a subagent's tier is set relative to whatever the session
happens to be. The session-side floor, `CLAUDE_CODE_SUBAGENT_MODEL`, moves with it: below an
Opus session that floor is Sonnet, not Opus, since the floor is the tier below the session, and
the roster pins are unaffected (scout Haiku, researcher and builder Sonnet, refuter and debugger
Opus). Model resolution order for a subagent, plugin agent, or workflow agent is unchanged: the
per-call `model`, then the agent frontmatter `model`, then `CLAUDE_CODE_SUBAGENT_MODEL`, then the
session model, with `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` overriding all of them
(https://code.claude.com/docs/en/sub-agents). A subagent with no per-call or frontmatter
`effort` and no turn effort runs at `CLAUDE_CODE_SUBAGENT_EFFORT` when that names a level (since
2.1.316), else at the session's effort when it shares the main conversation's model, and
on any other model (since 2.1.317) at that model's saved level or its default; see "The subagent
effort variable" below. A newly released model starts at its own default effort until
`modelSettings["<full model id>"].effortLevel` is set for it
(https://code.claude.com/docs/en/model-config; changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md), which is why an
off-roster call now names its effort explicitly rather than assuming the new model's default
matches what an older one needed. Since 2.1.292 the Agent tool takes an `effort` parameter, so
the call names its effort directly (changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md); the tool's own
description tells the model to set it only when the user or an instruction file asks for a
specific effort level, never on its own judgment, and says a fork ignores it; this rule asks every
off-roster call to name an effort but leaves the level to the call, so a model reading the
description strictly may still omit it, which is why the per-model level in user settings stays
the floor (observed in a 2.1.292 session, 2026-10-07). A call-level `effort` overrode the
builder's frontmatter `effort` (only that agent was probed): on Claude Code 2.1.306 (2026-10-20), `house-rules:builder`
launched with `effort: "high"` sent `output_config.effort: "high"` on all 3 of its requests, and a
control launch with no `effort` sent `medium`, the builder's pin, on all 3. Both ran on
`claude-sonnet-5-5`; the method was reading `output_config.effort` in the subagent transcript
(issue #344).

The subagent effort variable, 2026-10-31: Claude Code 2.1.316 "Added `CLAUDE_CODE_SUBAGENT_EFFORT`
to set the effort level subagents run at when nothing else names one, instead of inheriting the
session's" (changelog at https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md,
fetched 2026-10-31). The sub-agents and model-config pages as fetched on 2026-10-31
(https://code.claude.com/docs/en/sub-agents, https://code.claude.com/docs/en/model-config) do not
yet name it. Read from the 2.1.316 binary, and the same in the 2.1.317 binary, not observed in
a run: the variable applies only when the agent definition carries no `effort`, no turn-level
effort is inherited from the caller, the call is not a fork, and the agent is not one particular
built-in type whose minified name the reading could not resolve; a workflow `agent()` call's own
`effort` comes first.
`CLAUDE_CODE_EFFORT_LEVEL` still beats both (https://code.claude.com/docs/en/sub-agents).

The different-model effort, 2026-11-03: Claude Code 2.1.317 "Changed subagents and teammates on a
different model from the main conversation to use that model's saved effort level or its default,
instead of the session's effort level" (changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-11-03).
The saved level is the per-model one: "Claude Code saves the level per model, under the
`modelSettings` key in your user settings, so each model keeps its own saved level"
(https://code.claude.com/docs/en/model-config, fetched 2026-11-03). Neither that page nor the
sub-agents page names the change or the 2.1.316 variable as fetched that day. Read from the
2.1.317 binary, not observed in a run: the session's level is dropped only when it is an explicit
level and the subagent's model differs from the one it was picked for, and the subagent effort
variable, when set, still fills the definition's `effort` first, so it beats this fallback too.
The model compared is the one the session's effort was picked for, which falls back to the
session's model. A turn effort comes before all of these: a skill's `effort` "applies until the
end of the turn it runs in" (https://code.claude.com/docs/en/model-config, fetched 2026-11-03),
and read from the binary, an inherited turn effort also keeps the variable from applying. So the
rule's effort line now gives the order for a call with no per-call, pinned, or turn effort: the
variable, then the session's effort on the main conversation's model, then the subagent's own
model's saved level or default. The per-model level in user settings, already the rule's floor, now
governs an unnamed call below the session unless the variable or a turn effort names one. The
binary also carries a feature flag, which an undocumented environment variable can also set,
that can lower such a call's effort below the level it would otherwise run at; no page or
changelog names it and whether it is on by default was not verified, which is one more reason the
rule asks every off-roster call to name its effort. The roster's pinned efforts and the
`/deep-research` fork's per-stage efforts are unaffected.

Choosing a build's tier, 2026-10-21: the rule follows Anthropic's published split, and the local
evidence neither overturns it nor tests its effort half. Anthropic's effort page says of Sonnet 5.5
"For agentic coding and multistep tool use, start with `medium` for well-specified tasks and move to
`high` for harder or longer ones" (https://platform.claude.com/docs/en/build-with-claude/effort).
The model-config page says `medium` "fits day-to-day engineering work with a clear scope, such as
implementing a new feature" and `high` suits "Work where verification matters or edge cases are
likely, such as fixing a bug in an existing codebase" (https://code.claude.com/docs/en/model-config).
The choosing-a-model page lists Opus 5.5 for "Complex agentic coding" (multihour autonomous coding
agents, large-scale refactoring, complex systems engineering) and Sonnet 5.5 for "everyday coding"
(https://platform.claude.com/docs/en/about-claude/models/choosing-a-model). So a build with a clear
scope goes to Sonnet at the builder's pinned medium, `effort: "high"` is named on the call for
verification-heavy or harder work, and Opus is for complex agentic coding. An earlier version of
this section started with Sonnet at high effort and cited a break-even; both are withdrawn. The
break-even and the per-build cost arithmetic were wrong or confounded by build size, and only 3
Sonnet 5.5 builds ran at high effort, so effort follows Anthropic, not local data.

Local evidence, 2026-10-21, maintainer machine, all projects, 325 builder runs: every refuter run
paired with the most recent earlier builder launch in the same session, counting the first verdict
per builder (`research/model-tier/scripts/builder_tier.py`). Effort was medium on every Opus 5.5
build and on 207 of 210 Sonnet 5.5 builds. First verdict REWORK: Opus 5.5 18 of 37 (49%), Sonnet
5.5 38 of 57 (67%). Split by deduplicated responses per build, a size proxy: under 30, Opus 62% (8
refuted, median $0.83) against Sonnet 5.5 62% (39 refuted, median $0.14); 30 to 80, Opus 41% (17,
$1.96) against Sonnet 78% (18, $0.83); over 80, Sonnet 5.5 has 5 builds and none refuted. Matched
by band, Opus costs 2.4 to 6 times Sonnet per build. After a Sonnet 5.5 first REWORK the next
builder was Sonnet 27 times, Opus 3, none 8. The mid-band gap fits Opus for complex work, but it is
small-sample, size is only a proxy for difficulty, and the comparison is not controlled. The pairing
is a heuristic, and a REWORK is caught by the refuter, so the quality floor is the review. Source:
research/model-tier/2026-10-21-builder-tier.md, which supersedes the break-even and arithmetic in
research/token-cost/2026-10-20.md (R3 addendum); issues #324 and #344.

The debugger stays on Opus. When it fails to find a root cause, the rule offers the user Fable
instead of escalating on its own, because the model-config page says of Fable "Hand it ambiguous
problems: root-cause investigations, outage debugging, and architecture decisions are where the
extra investigation and verification pay off", and Fable never runs on a subagent unless the user
asks.

Sonnet 5.5 as the default Sonnet, 2026-09-28: Claude Code 2.1.284 made Claude Sonnet 5.5
(`claude-sonnet-5-5`) the default Sonnet model on the Anthropic API: $2/$10 per Mtok with cache
reads at 10 percent, "Fast" latency, 1M context, 128K output, adaptive thinking that is not
always on, and an API default effort of high
(https://platform.claude.com/docs/en/about-claude/models/overview; changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md). The recommendation
to start with Opus 5.5 and reach for Fable 5.1 is unchanged, so the ladder stands. The roster's
researcher and builder pin the `sonnet` alias and their own effort, so they now run on Sonnet 5.5
at the effort their frontmatter names. An off-roster call that lands on Sonnet through the
subagent model variable runs at Sonnet 5.5's default of high until
`modelSettings["claude-sonnet-5-5"].effortLevel` is set in user settings, which is the concrete
case the effort line in the rule exists for. Correction, 2026-10-07: the model-config page
gives Sonnet 5.5 a Claude Code default of medium, below its API default of high
(https://code.claude.com/docs/en/model-config, fetched 2026-10-07). As with Haiku 5.5 below,
such a call that names no `effort` under an Opus session runs, since 2.1.317, at Sonnet 5.5's
saved level or that Claude Code default of medium, not the API's high, unless
`CLAUDE_CODE_SUBAGENT_EFFORT` names a level, as the rule's effort line says; the case the effort
line exists for is unchanged.

Haiku 5.5 as the default Haiku, 2026-10-07: Claude Code 2.1.293 added Claude Haiku 5.5
(`claude-haiku-5-5`) as the default Haiku model on the Anthropic API, with 1M context at
$0.10/$0.50 per Mtok, or $0.50/$2.50 for prompts over 100K (changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md). The models overview
lists it as "Fastest", with adaptive thinking, 128K output, and an API default effort of medium
(https://platform.claude.com/docs/en/about-claude/models/overview, fetched 2026-10-07). The
model-config page lists Haiku 5.5 among the models that take every effort level from low to max,
says models it does not list take no effort (Haiku 4.5 is not listed), gives Haiku 5.5 a Claude
Code default of medium, says the `haiku` alias resolves to Haiku 5.5 on the Anthropic API but
still to Haiku 4.5 on Bedrock, Google Cloud, Foundry, and Claude Platform on AWS, and asks for
v2.1.293 or later to use it (https://code.claude.com/docs/en/model-config, fetched 2026-10-07).
Haiku stays the cheapest and fastest rung, so the ladder stands. The roster's scout pins the
`haiku` alias and `effort: low`, so on the Anthropic API its effort pin now has a level to set,
where on Haiku 4.5 it set none. An off-roster call that lands on Haiku and names no `effort`
runs, since 2.1.317, at Haiku 5.5's saved level or its own default of medium, unless
`CLAUDE_CODE_SUBAGENT_EFFORT` names a level, as the rule's effort line says; the saved level is
`modelSettings["claude-haiku-5-5"].effortLevel` in user settings.

Sonnet 5.5 cache reads, 2026-10-09: Claude Code 2.1.296 now prices Sonnet 5.5 cache reads at $0.10
per million tokens, down from $0.20, in `/cost`, the status line, `--max-budget-usd`, and the SDK's
cost figures (changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md). That is 5 percent of
Sonnet 5.5's $2 input price, not the 10 percent the 2026-09-28 paragraph above gives, and the
models overview now says cache reads cost 5 percent of the base input price on Opus 5.5 and Sonnet
5.5 (https://platform.claude.com/docs/en/about-claude/models/overview, fetched 2026-10-09). The
ladder and the roster pins are unchanged; a budget ceiling now counts a Sonnet subagent's cache
reads at half the earlier rate.

The ladder after Fable 5.2, 2026-11-09: Claude Code 2.1.321 added Claude Fable 5.2
(`claude-fable-5-2`, also its alias), with 1M context, 128K output, and "Moderate" latency
(https://platform.claude.com/docs/en/about-claude/models/overview). It lists at $8 input and $40
output per Mtok, with cache reads at $0.20 (https://platform.claude.com/docs/en/about-claude/pricing),
and its fast mode is $16 input and $80 output, which is 2x (the same page). Fable 5.1 is unchanged
at $10/$50 and now sits under "Legacy models (still available)" on the overview page. Two default
efforts belong to two surfaces: `high` is the API default (the overview page), and `medium` is the
Claude Code default, since "Fable 5.2, Opus 5.5, Sonnet 5.5, and Haiku 5.5 default to `medium`"
(https://code.claude.com/docs/en/model-config). The `fable` alias resolves to Fable 5.2 everywhere
except Claude apps gateway sessions, where it resolves to Fable 5, and no Fable model is the
account-type default on any plan or provider (the same page). A `claude-fable-5-1` model saved in
user settings moves to the `fable` alias on Pro or Max the first time v2.1.321 or later runs, and
on Team or Enterprise once the organization's settings allow it; Console accounts, third-party
providers, and project, local, or managed settings keep it, and a session after the move starts at
Fable 5.2's default effort unless a level is set (the same page). The recommendation is unchanged
in substance, only the version moved: "start with Claude Opus 5.5 for most workloads. Use Claude
Fable 5.2 for demanding reasoning and long-horizon agentic work, or when your evals on Claude Opus
5.5 at higher effort still fall short" (the overview page), and on cost, "Claude Fable 5.2 as the
orchestrator in Claude Opus 5.5's place cost 19% more and scored about the same"
(https://platform.claude.com/docs/en/about-claude/models/optimizing-for-cost-and-intelligence).
The launch post is https://www.anthropic.com/claude-fable-and-mythos-5-2. The ladder stands
(Fable, Opus, Sonnet, Haiku), Opus stays the default session, Fable stays off subagents unless the
user asks, and no roster pin moves; no house role runs on Fable, so no departure note went stale.
Benchmarks, which decide nothing here, are in `research/model-tier/2026-11-09-fable-5-2.md`.

Third-party aliases, 2026-11-25: Claude Code 2.1.332 changed "the `sonnet` model alias on Google
Cloud's Agent Platform and Microsoft Foundry to Sonnet 5.5, and Foundry's `opus` alias to Opus
5.5; `sonnet` on Amazon Bedrock stays at Sonnet 4.5", made Sonnet 5.5 Foundry's default model,
and fixed "the `sonnet` alias on Bedrock Mantle resolving to Haiku 4.5: it now means Sonnet 5, not
Sonnet 5.5" (changelog at https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md,
fetched 2026-11-25). The model-config page fetched the same day still gives the older table
(Foundry `opus` Opus 4.6, `sonnet` Sonnet 4.5), so it trails the changelog. The roster pins
aliases, so the researcher and builder now run on Sonnet 5.5 on Agent Platform and Foundry, on
Sonnet 5 on Mantle, and on Sonnet 4.5 on Bedrock, and the refuter and debugger on Opus 5.5 on
Foundry. No role moves: Anthropic's guidance is unchanged and no model is new, so the ladder
stands. Where an adopter's provider resolves `sonnet` below Sonnet 5.5, the lever is the
provider's model variable in user settings, not the roster. The role table is
`research/model-tier/2026-11-25-third-party-aliases.md`.

The ladder after Opus 5.6 and Sonnet 5.6, 2026-12-21: Claude Code 2.1.354 added both
(`claude-opus-5-6`, `claude-sonnet-5-6`), each "now the default" model of its family "on most plans
and providers" (changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-12-21).
Token prices equal the 5.5 rows: $4/$20 and $2/$10 per Mtok, cache reads at 5 percent, and Opus 5.6
fast mode at $8/$40 (https://platform.claude.com/docs/en/about-claude/pricing, fetched 2026-12-21).
Both have 1M context, 128K output, always-on adaptive thinking and an API default effort of
`medium`, one level below Sonnet 5.5's, and the recommendation moves only its version: "start with
Claude Opus 5.6 for most workloads", Fable 5.2 when Opus "at higher effort" falls short
(https://platform.claude.com/docs/en/about-claude/models/overview, fetched 2026-12-21). The ladder
stands and no roster pin moves; the pins are aliases, so on the Anthropic API the refuter and
debugger now run on Opus 5.6 and the researcher and builder on Sonnet 5.6. Exceptions, from the
changelog: on Enterprise plans both models "are off at first, and an admin can turn them on";
neither is on Bedrock's Mantle endpoint yet; Bedrock keeps an older Opus and Sonnet in the EU, Japan
and Australia for now; and the Claude apps gateway stays on 5.5. Elsewhere on Bedrock `sonnet` moves
from 4.5 to 5.6, and with no quota for the new models "requests fail or hang" there and on Agent
Platform until the provider's model variables name one that is deployed. Opus 5.6 also "requires
30-day data retention unless your organization is eligible"
(https://platform.claude.com/docs/en/models/opus-5-6/whats-new-opus-5-6, fetched 2026-12-21). A
level saved for a 5.5 model does not carry over (the changelog again): each 5.6 model starts at
`medium` unless a level is set for it, and a level does not mean the same
amount of thinking as on 5.5 (https://platform.claude.com/docs/en/build-with-claude/effort, fetched
2026-12-21). So the measured notes on 5.5 builds and extraction are owed a rerun; the role table and
the list are in `research/model-tier/2026-12-21-opus-sonnet-5-6.md`.

The workflow model variable, 2026-10-09: Claude Code 2.1.296 added
`CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL` "to run every workflow agent on one model while other
subagents keep theirs" (changelog at
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md). Unlike
`CLAUDE_CODE_SUBAGENT_MODEL`, it is not a default beneath a named model. The 2.1.296 binary's model
resolution, read on 2026-10-09, drops both the per-call `model` and the agent definition's `model`
for an agent inside a workflow run when the variable is set to anything but `inherit`, and the
Workflow tool logs "Workflow agent model ... ignored: CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL is set"
for each agent whose options named one. So the `/deep-research` fork's per-stage models, and a
roster agent's pin when a workflow spawns it, give way to the variable, and a tiered fan-out runs
on one model. The rule and `plugins/house/orchestration/ORCHESTRATION.md` therefore say to leave it
unset where a tiered fork runs. The sub-agents, model-config, and environment variables pages
(https://code.claude.com/docs/en/sub-agents, https://code.claude.com/docs/en/model-config,
https://code.claude.com/docs/en/env-vars, fetched 2026-10-09) do not name the variable yet, so the
changelog line and the binary are the record until they do.

The bundled script out of reach, 2026-12-09: under Claude Code 2.1.340, installed from npm in a
cloud session, `node plugins/house/scripts/check-deep-research-upstream.mjs --json` found the binary and
exited 1 with "bundled deep-research script not found in binary", and `--install` failed the same
way and wrote no fork. The 2.1.340 binary still carries the workflow's `meta` strings
(`name: 'deep-research'`) but no `// deep-research:` body, which the 2.1.337 binary carries once;
pointed at that 2.1.337 binary with `--binary=<path>`, the check exits 0 with "native script
unchanged since 2.1.332". Nothing in the 2.1.340 changelog
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-12-09)
names the change. So the rule keeps an installed fork and builds a new one from an older binary;
the check cannot say whether the native script changed in 2.1.340, and teaching it to read the new
bundle needs a local session. The fork itself was not run under 2.1.340.

## Make a must-hold rule a hook, fail it closed, and test it with real payloads

repo-c's `.claude/settings.json` scopes its hook entry with a declarative `"if": "Bash(git *)"`
filter that repo-b's equivalent hook does not use. The survey flags it as unverified: "worth
verifying against the current Claude Code hook schema; if `if` is not a supported key it is
silently inert and the hook runs on every Bash call." That is the concrete incident behind "the
matcher stays broad because a matcher filter is best-effort, so the script decides."

A repo-a memory item records the corollary on the human side of the same rule: treat a
permission block citing review bypass as evidence of a wrong step earlier, not an obstacle to work
around.

Enforcement anchor in this repo: `tests/hooks/run.sh` drives real payloads through the real hook
wiring, with a denied case, an allowed case, and a planted internal failure, generalizing
repo-a's own `scripts/test-no-direct-master.sh` (`npm run test:hook`), which "deliberately
constructs the literal tokens `git push` and `git commit` via printf, so its own contents do not
trip the installed hook." The fail-closed half comes from repo-b's `no-direct-master.sh`, which
fails closed on a missing `jq` (emits a hand-written deny JSON rather than crashing into "no
decision"); repo-c's version of the same hook does not, and calls `jq` directly.

The suite runs only in this package. An adopter writes the equivalent for their own hook, and the
`pr-checks` template at `plugins/house/templates/pr-checks.yml` runs a hooks test only if the
adopter defines one.

Anthropic's guidance covers the escalation ladder this heading names: give the agent a check it
can run before you walk away, "or you become the verification loop"; escalate the gate as autonomy
rises, from prompt to condition to hook to verification subagent; and make any rule that must hold
every time a hook, because the instruction file is advisory context
(code.claude.com/docs/en/best-practices, items 1 and 3; code.claude.com/docs/en/hooks, item 8).

The text-handling half of "fail it closed" was earned on 2026-09-08, and it is the part that
reads as an ergonomics detail until it is not. The branch guard strips flag-borne values out of a
command before matching, so the prose of a commit message cannot trigger or defeat the patterns
(since 0.9.0 a message value the shell would expand is left in view, because it is code; a `-c`
value is still removed whole, because it sits before the verb). That stripper
matched its flag alternation anywhere in the command, including inside a word, so a worktree whose
directory name held a segment beginning `-c`, `-m`, or `-F` lost the rest of that segment, target
resolution parsed out a path that does not exist, and a commit from a good feature branch was
refused as being on the protected one. Two people hit it in one week and both worked around it by
renaming the directory.

The fix was to require the flag to start a token. The obvious companion, requiring a separator
after the flag so the value is unmistakably a value, was drafted and rejected: it left git's own
attached form (`git -cuser.name=x` followed by the verb) unstripped, and the commit pattern at the
time required the verb to follow `git` directly, so that string stopped matching and a real commit
on a protected branch was allowed. A change aimed squarely at a false refusal would have opened a
bypass, and it looked like the cleaner regex of the two. (Since 0.9.0 the guard finds the verb by
walking tokens rather than by adjacency, so that particular seam is closed; the rule about which
direction a strip may fail in is what the episode teaches, and it still holds.)

That asymmetry is the rule. Leaving text in can only add denials, because every scan is a match
against more text than before. Removing text that a pattern needed is silent and unbounded. The
same asymmetry is why `plugins/house/hooks/no-direct-master.sh` errs toward leaving text in when it
prepares a command (`prepare_text`), and why both directions have cases in `tests/hooks/run.sh`,
including the attached form the rejected variant would have exposed. It is also a fresh instance
of what the guard's own issue history warns about: three consecutive review rounds on an earlier
attempt each found bypasses introduced by the previous round's fix.

Native floor, as of 2026-09-28: PreToolUse hook decision mechanics
(https://code.claude.com/docs/en/hooks), deny and ask rules evaluated whatever a hook returns
(https://code.claude.com/docs/en/permissions#extend-permissions-with-hooks), and the startup
shapes that load no project hooks at all (https://code.claude.com/docs/en/headless), including an
SDK run whose setting sources leave out the project (https://code.claude.com/docs/en/agent-sdk/hooks).

Native floor for the fail-closed half, as of 2026-10-08: Claude Code 2.1.295 "Added
`onFailure: "block"` for command and HTTP hooks: a hook that can't start, times out, or exits
with an unexpected code blocks the action instead of letting it through"
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched
2026-10-08). The hooks page (https://code.claude.com/docs/en/hooks, fetched 2026-10-08) does not
name the key yet and still says a timed-out PreToolUse hook "doesn't block the tool call", which
stays true of a hook that leaves the key unset. Observed in a cloud session under
`claude --version` 2.1.295: `claude plugin validate --strict` accepts `"continue"` and `"block"`
and refuses any other value; 2.1.294 and 2.1.200 accept the key without complaint, so an older
CLI ignores it rather than dropping the hook; and in headless runs a Bash PreToolUse hook that
slept past a one-second timeout let the call run without the key and blocked it with the key, as
did a hook that exited 1 and one whose command did not exist. The branch guard's entry in
`plugins/house/hooks/hooks.json` sets it, and `tests/hooks/run.sh` pins that. The script's own
hand-written denials stay: they name a reason, and they hold on a CLI older than 2.1.295. The
setting applies in every repo, one that never adopted house included, which ADR 0018 records.

Claude Code 2.1.328 "Added `"onFailure": "block"` for `mcp_tool` hooks, as for command and HTTP
hooks: a hook whose call fails blocks the action" (changelog, fetched 2026-11-19), so the rule's
`onFailure` floor names no hook type. The hooks page (https://code.claude.com/docs/en/hooks,
fetched 2026-11-20) now says to set it "on a `command`, `http`, or `mcp_tool` hook" and that "On
`mcp_tool` hooks, `onFailure` requires v2.1.328 or later". Observed under `claude --version`
2.1.328 and again under 2.1.329: `claude plugin validate` accepts an `mcp_tool` PreToolUse hook
with `"onFailure": "block"`, and also one with the invalid value `"blok"`, while it fails a
`command` hook with that value, so a typo on an `mcp_tool` hook passes silently.

Claude Code 2.1.329 "Changed Code Mode so a PreToolUse hook that errors no longer refuses a
script's tool call, as outside Code Mode; set `"onFailure": "block"` on a command, HTTP or MCP
tool hook that must refuse" (changelog, fetched 2026-11-20), so a Code Mode tool call now needs
the rule's `onFailure` floor to refuse when the hook errors, as outside Code Mode, and the rule's
default-pass clause holds there too. Each tool call a script makes "goes through your `deny` and
`ask` permission rules and `PreToolUse` hooks under the tool's usual name"
(https://code.claude.com/docs/en/code-mode, fetched 2026-11-20). That page's "Tool call refused
by a hook" section still says a failed hook "refuses the call even when `onFailure` is unset";
the changelog is the later source. The branch guard's entry sets the key, so it refuses there
either way.

Claude Code 2.1.353 "Changed `mcp_tool` hooks to block the action they guard in some cases when
their server's connection or session is lost; set `"onFailure": "continue"` on the hook to let the
action go ahead" (changelog, fetched 2026-12-18). The hooks page fetched the same day counts "an
`mcp_tool` hook's server isn't connected" as a failure, and says a timed-out `command`, `http`,
or `mcp_tool` PreToolUse hook "doesn't block the tool call, except for hooks whose failure blocks
the action" (https://code.claude.com/docs/en/hooks, fetched 2026-12-18); it does not describe the
new lost-connection default. The rule's `onFailure: "block"` default is unchanged by it, and the
package ships no `mcp_tool` hook. The same release "Changed `disableAllHooks`,
`disableSkillShellExecution` and `"skipWebFetchPreflight": false` in user settings to win over a
project's `.claude/settings.json`, but not over `settings.local.json`" (changelog, fetched
2026-12-18), so from 2.1.353 a committed project setting cannot turn hooks back on for a user who
turned them all off. The hooks page fetched the same day still says "a `"disableAllHooks": false`
in a project's `.claude/settings.json` overrides a `true` in your user settings"; the changelog
is the later source. That adds one more session in which project and plugin hooks may not run,
which is why the rule keeps a managed-settings deny as the floor for what must hold.

Claude Code 2.1.354 took the lost-connection block back: it "Changed `mcp_tool` hooks to retry, so
they may run twice, instead of blocking when their server restarts or its connection keeps dropping;
set `"onFailure": "block"` to block if the retry fails" (changelog, fetched 2026-12-21). So the
2.1.353 default above held for one release, and a hook that must hold there needs the rule's
`onFailure` line again.

The Monitor tool runs a shell command in the background, and "when Monitor runs a command, it
uses the same permission rules as Bash" (https://code.claude.com/docs/en/tools-reference, fetched
2026-10-30). Claude Code 2.1.314 "fixed hooks matching Bash not running on shell commands started
by the Monitor tool; such hooks can block or ask, but not approve or rewrite those commands"
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-10-30),
so before that release a command guard matched on Bash alone never saw a Monitor command. Observed
in a cloud session under `claude --version` 2.1.314, in headless runs: a PreToolUse hook matched
on `Bash` received a Monitor call as `"tool_name": "Bash"` with the command in
`tool_input.command`, and its deny stopped the command with "PreToolUse:Monitor hook error"; a
hook whose matcher also names `Monitor` fired once for the same call, as `"tool_name":
"Monitor"`, with `command`, `description`, and `timeout_ms` in its input. A WebSocket watch takes
a `ws` input in place of `command` (same page), so it runs nothing in a shell. That a CLI before
2.1.314 sends a Monitor call only under its own name is inferred from the changelog line and the
second observation, not observed on an older CLI. The branch guard names Monitor in its matcher
and reads its command as Bash's, so it reads both observed shapes, and it enforces for a Monitor
call whatever repo-local guard the repo has (#580). `tests/hooks/run.sh` pins
two denies, two allows, the WebSocket watch, two unreadable payloads, and that a repo-local guard
entry naming Monitor does not stand it down. A plugin
monitor, which a plugin starts on its own, is not a tool call, so no PreToolUse hook is expected
to see it; that is not verified.

The last sentence of the floor paragraph, on mods, rests on the permissions page read 2026-11-09:
a mod you install that handles `tool.check` "gives its answer after the `PreToolUse` hooks have
run," and "with neither managed settings nor a Team or Enterprise `/login` as the session's
credential, the mod can approve a call that a deny rule refuses or a `PreToolUse` hook blocked"
(https://code.claude.com/docs/en/permissions, "Precedence among rules, hooks, and mods"). A mod
is "code that runs with your permissions" and "Mods aren't sandboxed"
(https://code.claude.com/docs/en/plugins/mods/overview). Claude Code 2.1.321 made a mod's own
tool calls (`$.tool.call`, `$.mcp.call`) raise no permission prompt, even under the user's ask
rules or in `dontAsk` and `-p` runs, with deny rules and organization policy still applying
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-11-09).
The package ships no mod, and no mod's approval was tested here. With managed settings or such a
login as the session's credential, by default a mod's approval does not get past a deny rule, an
ask rule, or a `PreToolUse` hook; an organization can change that, an API key or long-lived token
session does not count as that login, and none of it covers a mod's own `$.fs` and `$.process`
calls (https://code.claude.com/docs/en/plugins/mods/admin).

The cloud half of the floor paragraph and the plugin-folder sentence rest on Claude Code 2.1.335:
"Added support for cloud sessions loading the plugins and mods in a repository's `.claude/skills`; a
hook that reaches out of its plugin's folder with `../` fails there and can block shell commands"
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-12-03).
Such a plugin is a folder with a `.claude-plugin/plugin.json` under the project's `.claude/skills/`,
loaded as `<name>@skills-dir` with its own agents, hooks, and MCP servers
(https://code.claude.com/docs/en/skills and https://code.claude.com/docs/en/plugins/loading, both
fetched 2026-12-03). The loading page also says a marketplace plugin is copied into the plugin cache
at install, "Files outside the plugin directory aren't copied, so when a script inside a copied
plugin reads a path above the plugin root, such as `../shared`, it doesn't find them", which is why
the rule asks for every path inside the plugin folder on every surface, not only in the cloud.
https://code.claude.com/docs/en/cloud-environments (fetched 2026-12-03) does not yet list
skills-directory plugins among what carries over, so the changelog is the source for the cloud half.
The house plugin is not saved there in an adopting repo, so a repo-declared house plugin does not load in a
cloud session and ADR 0019's committed SessionStart entry is still what arms the floor in a single-repo session without the account plugin; every
path its hooks read (`../modules`, `../scripts`, `../orchestration`) resolves inside
`plugins/house/`. The same changelog line loads a repo's mods, so the mod sentence names one saved
there; how such a mod's approval meets a cloud session's credential is not on any page fetched here.
Not observed in a cloud session on 2.1.335.

Observed 2026-12-03 in cloud sessions on Claude Code 2.1.336 (issue #634), with a probe plugin: a
plugin added to a claude.ai account loads as `<name>@synced`, and its SessionStart and PreToolUse
hooks run, in a one-repo session and in a two-repo session. A SessionStart hook that appended an
`export PATH=...` line to the file named by `CLAUDE_ENV_FILE` put a bare command on the Bash tool's
PATH in the main session and in a subagent; the variable was unset inside the Bash tool there, and
the hook found its own folder from its script location. This is how
`plugins/house/hooks/cli-path.sh` puts `plugins/house/scripts` on PATH now that the plugin has no
`bin/` folder. Resume, `/clear` and compaction were not tested. A search listing, not read as pages,
showed issue reports in anthropics/claude-code of the file not being applied on resume (#98933 among
them), so treat a resumed session as unverified. The account's copy did not follow a push to the
marketplace repo until it was updated by hand.
On 2026-12-12 the account's copy of house-rules did follow a release: claude.ai showed v0.25.7
within hours of its release, and the maintainer had neither turned on "Sync automatically" nor
selected "Check for updates" (#638). The probe had looked ten minutes after its push, so a refresh
slower than that fits both observations; the lag is not measured, and no cloud session was started
to confirm the version it runs. The rules therefore say the copy can lag a release, and no longer
say it is updated by hand.
It reaches only the account that added it: a plugin declared by a repo's settings or by local user
settings is still not installed in a cloud session. In a multi-repo session the plugin's SessionStart
hook runs with cwd `/home/user`, above the clones, and no repository hook runs (#639; `arm-git-hooks.sh`
now arms each house repo under such a cwd, not yet observed in a cloud session). A cloud thread inside
a project is untested. house-rules 0.25.4 itself, added to the account, was observed this way in
one-repo and two-repo cloud sessions: the guard refused a direct commit and the flag that skips git
hooks, and `house doctor` said "effective branch guard: plugin" (#634).

The rule text until 2026-12-16, before its notes on tool behaviour were cut: Know the floor under the hook: a deny rule is evaluated whatever the hook returns, a bare, safe-mode, or restricted session, a run started with all hooks disabled, or an SDK run whose setting sources leave out the project never loads project hooks, and a cloud session installs no plugin that a repo's or your local settings declare, only the hooks committed in the project's own settings, those of a plugin saved in the repo's .claude/skills folder from Claude Code 2.1.335, and those of a plugin added to the claude.ai account, which reaches only that account and can lag a release there, so anything that must survive needs a deny rule in managed settings too. A mod that handles `tool.check`, whether the user installed it or a cloud session loads it from the repo's .claude/skills folder from 2.1.335, answers after the pre-tool hooks, and with neither managed settings nor a Team or Enterprise login as the session's credential it can approve a call a deny rule refused or a hook blocked, so read what a mod approves before enabling or committing it.

The rule text until 2026-12-16, before its notes on tool behaviour were cut: Fail it closed: a crash, a missing helper, or an unreadable payload denies rather than passing quietly, since by default the harness reads any exit but the blocking one as no objection and lets a stalled pre-tool hook through on timeout; set the hook's `onFailure` to `block` as the floor, so a hook that cannot start, times out, or exits with an unexpected code blocks the call, and keep the script's own denial, which names its reason and still holds on a CLI that ignores the key. Keep every path a plugin hook reads inside its plugin folder, since a marketplace install usually copies only that folder, and from 2.1.335 a cloud session fails a hook that reaches above it with `../`, which can block shell commands.

The rule text until 2026-12-16, before its notes on tool behaviour were cut: Name Monitor beside Bash in a command guard's matcher: Monitor runs a shell command under Bash's permission rules, and a CLI before 2.1.314 runs no Bash-matched hook for it.

## Run adversarial review in a fresh subagent with a named lens

repo-e's `reviews/2026-07-24-writing-efficacy-review.md` states the hybrid protocol
directly: the system was judged first against its own rules, then calibrated against current
external guidance with sources listed, and "mechanical fixes apply directly in this commit;
everything judgment-level ships here as a proposal and lands only on the maintainer's approval."
The rule no longer follows the first half of that protocol (#921): the reviewer stays read-only
and the session or a builder fixes what it finds, because a reviewer that edits is reviewing its
own work, and the plugin's refuter agent and orchestration text already say it does not fix. The
half about proposals stands.

A repo-a memory item covers the failure mode on the other side of an interrupt:
interrupting a turn kills in-flight workflow agents, so the correct recovery is to prefer inline
work and recover a killed fan-out's finished results from `subagents/workflows/wf_*/agent-*.jsonl`
rather than re-running it. The workflows page now documents the native path for a workflow:
relaunching the same script in the same or a resumed session returns completed agents' saved
results (https://code.claude.com/docs/en/workflows#resume-after-a-pause, fetched 2026-10-21).
Reuse depends on the script starting its agents in a fixed order: resuming a paused deep-research
run with `resumeFromRunId` served 22 of 348 cached results and reran 375 agents, about 745 agents
against 450 estimated (issue #665). After the fork fixed its fetch order (#668), a live light-depth
run (`wf_22762c0a-c67`, 2026-12-10) stopped mid-verify and resumed reported "24 of the journal's 24
saved results served from cache" (closing comment on #665). That run had no failed agent. The
workflows page also says a failed agent reruns along with everything started after it, and that
stopping one agent alone counts as failing. So the rule prices a resume of a fixed-order script as
its unfinished agents plus every agent started after a failed one, and keeps the full-rerun
estimate for a script whose start order depends on completion, such as a `pipeline()` with no
barrier, or when the reader cannot tell (issue #671).

A resume key, 2026-12-11: Claude Code 2.1.345 "Added a way to resume workflows that failed or that
you stopped: press `p` in `/workflows`. Agents that had finished don't run again"
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-12-11).
The workflows page, fetched the same day, has not caught up: its key table still lists `p` as
"Pause or resume the run", it says "For a run you stopped, ask Claude to relaunch the workflow
with the same script", and under "Which agents run again" a failed agent "runs again, and so does
every agent the script starts after it, even ones that completed"
(https://code.claude.com/docs/en/workflows#which-agents-run-again, fetched 2026-12-11). The two
disagree on a failed run, and nothing here has measured the new key, so the rule prices a resume
from `/workflows` by the page's order rule until a run shows otherwise.

Anthropic's guidance backs both halves of the heading: run an adversarial review in a fresh
subagent context before calling work done, and tell it to flag only correctness and requirement
gaps, "a reviewer prompted to find gaps will always find some, and chasing them causes
over-engineering"; delegate file-heavy investigation to subagents the same way, since they run in
a separate window and return only a summary (code.claude.com/docs/en/best-practices, items 4 and
6).

Native floor, as of 2026-09-02: the bundled local review command, which already runs in its own
subagent over the branch diff and whose background runs apply fixes outside the session's
checkpoints (https://code.claude.com/docs/en/code-review#review-a-diff-locally). The local review
page now states the limit exactly: "After one, `/rewind` restores only the files Claude had
already edited in your conversation. The review's edits to other files stay, so use git to revert
them" (https://code.claude.com/docs/en/code-review-local, fetched 2026-10-22). Claude Code 2.1.309
fixed the `/rewind` list showing "No code changes" for a turn that changed checkpointed files
through `/code-review --fix`, a subagent or a shell command (changelog, fetched 2026-10-22), so
that partial restore is now offered, and the rule says which files it covers.

Claude Code 2.1.328 "Changed `/code-review` on most models to report only bugs and CLAUDE.md
violations; run `/simplify` for reuse, simplification and efficiency cleanups" (changelog,
fetched 2026-11-19), so on most models the native review already keeps to correctness, and the
rule names what it still lacks: a named lens, requirement gaps beyond CLAUDE.md, and the same
focus on the models the change leaves out, which the changelog does not name. The local review
page (https://code.claude.com/docs/en/code-review-local, fetched 2026-11-19) still says the review
covers cleanups "depending on your model and effort level"; the changelog is the later source.
Claude Code 2.1.329 "Changed `/code-review` with no target on most models to review the whole
branch against the default branch, and fixed it losing the diff on multi-commit branches", and
fixed `/code-review <pr number>` "sometimes reviewing the checked-out branch instead of the pull
request without saying so" (changelog, fetched 2026-11-20), so the rule's "over the branch diff"
now holds for a review with no target on most models. The same page (fetched 2026-11-20) still
says a review with no target covers commits "ahead of its upstream branch".
Claude Code 2.1.333 "Added REVIEW.md support to `/code-review`: local reviews now follow the
root REVIEW.md on your repository's default branch" (changelog, fetched 2026-12-01), so a lens a
repo always wants can live in that file, and the rule says so. The hosted review already read it:
"`REVIEW.md` from the base or default branch and never from the pull request's own changes"
(https://code.claude.com/docs/en/code-review, fetched 2026-12-01), and the customizing page
describes it as "instructions for reviews alone"
(https://code.claude.com/docs/en/code-review-customize, fetched 2026-12-01). The local review page
(https://code.claude.com/docs/en/code-review-local, fetched 2026-12-01) still says the command
"doesn't read `REVIEW.md`", and the customizing page's note says the command "reads your
`CLAUDE.md` files and not `REVIEW.md`"; the changelog is the later source for both. A per-task
lens still goes in the reviewer's brief, since the file is read from the default branch and holds
standing instructions.

Claude Code 2.1.334 "Added folder-level REVIEW.md support to `/code-review`: local reviews also
follow REVIEW.md files in folders above a committed change" (changelog, fetched 2026-12-02), so
the rule now names a folder's `REVIEW.md` as the home for a lens one folder always wants. The
hosted review already read one: "On a protected branch, you can also add a `REVIEW.md` in most
subdirectories to add checks for changes under that subdirectory, on top of the root file", and it
skips a file in or below a folder named for tests, examples, generated code, or third-party code
(https://code.claude.com/docs/en/code-review-customize, fetched 2026-12-02). That page's note and
https://code.claude.com/docs/en/code-review-local (fetched 2026-12-02) still say the local command
does not read `REVIEW.md`; the changelog is the later source.

Claude Code 2.1.341 "Fixed `/code-review` not following a repository's REVIEW.md in cloud
sessions" (changelog, fetched 2026-12-09), so the 2.1.333 and 2.1.334 support held only outside
a cloud session until then, and the rule names 2.1.341 as the floor there. The line does not say
whether that covers a folder's file as well as the root one, so the rule says only "a repository's
`REVIEW.md`".

Claude Code 2.1.347 "Added `/eval-builder` (beta on paid Claude plans) to test `/code-review` on
your past pull requests and see if a `REVIEW.md` change helps" (changelog, fetched 2026-12-15),
so the rule tells a reader to measure a root `REVIEW.md` change before merging it, the same
evaluate-before-prose posture "Make a procedure a skill, not a rule" asks of a skill. The command's
page (https://code.claude.com/docs/en/eval-builder, fetched 2026-12-15) says it "builds an eval
that runs `/code-review` on old pull requests from your Git history, to see if the review would
have caught their bugs", lists "You're changing your root `REVIEW.md`: check that the change helps
before you merge it" among its uses, and requires "A Claude subscription. API keys aren't
supported" and "Telemetry left on". The same page names "Claude Code v2.1.346 or later"; the
changelog dates the command to 2.1.347, so the rule names 2.1.347. The local review page
(https://code.claude.com/docs/en/code-review-local, fetched 2026-12-15) now links it: "to test a
`REVIEW.md` change before you merge it, run `/eval-builder`".

Claude Code 2.1.333 also "Added the ability for Claude to stop one running agent of a workflow
while the others continue" (changelog, fetched 2026-12-01). The orchestration defaults do not
teach it: the workflows page says a stalled agent "starts over from the same prompt" and "The
restart is automatic, so you don't need to do anything", and that stopping one agent alone
"counts as failing", so a relaunch runs it again "and so does every agent the script starts after
it, even ones that completed" (https://code.claude.com/docs/en/workflows, fetched 2026-12-01).

On 2026-09-21 the owner decided review should be proportionate. The evidence for keeping
review at all: in the fourteen days before the decision, the refuter ran four times and returned
REWORK with a real defect every time (a branch-guard glued-flag bypass, arithmetic errors in two
plans, a silently deleted timeline row). The evidence for capping it: the session-start text sent
a refuter after every builder change regardless of size, and review rounds carried no cap (the
0.10.0 guard ran five adversarial rounds plus three regression rounds; PR #66 ran three, stopped
only by the owner). Anthropic's best practices back the cap directly: "A reviewer prompted to
find gaps will usually report some, even when the work is sound... Chasing every finding leads to
over-engineering" (code.claude.com/docs/en/best-practices). The rule now sends a refuter only for
logic, a guard or hook, or facts and numbers someone will act on, reads the diff itself
otherwise, and holds every change to one review round unless the first round returned a must-fix
whose fix was more than mechanical.

Later on 2026-09-21 the owner replaced that round count with a stopping condition, because a count
is arbitrary. The same day's evidence showed why: the 0.13.1 rule trim's first round found 20
lost directives, and the 0.10.0 guard's later rounds each found a new real bypass, so a fixed
number would either stop before real defects or keep going past a clean verdict. Review now runs
until a round returns no must-fix; each later round checks only the previous round's fixes and
what they touched, which is what bounds the cost (the 0.13.1 second round took under a minute).
Before a third round the session tells the owner what each round found, what the next will check,
and why the rounds are converging, and it hands the change to the owner when must-fixes land in
the previous round's own fixes or one defect class keeps returning, the pattern that ended the
guard's text-scan design in favor of the git-hook floor (ADR 0013). The owner can stop or extend
review at any point.

Issue #254 added the must-fix test and the simplification pass. Review rounds ratcheted
complexity: a plan went from 260 to 294 lines under review fixes, each fix adding machinery
that the next round found must-fixes inside, until a simplification pass cut it to 188 lines
and a check scoped to the safety core passed. The rule therefore ties a must-fix to a concrete
failure, treats added machinery as a cost the fix must justify, has the refuter name the
simplest fix, and offers the user a simplification pass as one way on. It sets no round count, per the
owner's judgment-over-rules preference. Issue #253 gave the refuter read-only web tools and a
document-review report shape, since it could not open sources when reviewing sourced claims.

The owner also said the refuter trigger is judgment, not a hard rule: a refuter is fine whenever
it is warranted. The 0.13.0 wording ("only when", "no refuter") read as a prohibition, and the
same day showed the category test misfiring: the 0.13.1 rule trim was "text only" yet its first
review round found 20 lost directives across text six repos follow. The trigger is now the cost
of being wrong that the gates cannot catch, with "text many repos follow" named beside logic,
guards, and actionable facts.

The rule text until 2026-12-16, before its notes on tool behaviour were cut: Give the native review a lens the repo always wants in a root `REVIEW.md` on the default branch, and a lens one folder always wants in a `REVIEW.md` in that folder (not a test, example, generated, or vendored one, which the hosted review skips): the hosted review reads both (a folder's file only from a protected branch), and the local `/code-review` follows the root file from Claude Code 2.1.333 and a folder's file above a committed change from 2.1.334, and in a cloud session follows a repository's `REVIEW.md` only from 2.1.341. Test a change to the root file before merging it with `/eval-builder` (public beta from Claude Code 2.1.347, on a Claude subscription with telemetry on), which runs `/code-review` on past pull requests that brought in a bug you later fixed and shows which bugs the review catches.

The rule text until 2026-12-16, before its notes on tool behaviour were cut: After an interrupt, work inline; a killed workflow relaunched with the same script in the same or a resumed session may return its finished agents' saved results. A script whose agents start in a fixed order reruns its unfinished agents plus every agent started after a failed one (stopping one agent alone counts as failing): price those. For a script whose start order depends on completion, such as a `pipeline()` with no barrier, or when unsure, give the user the cost of a full rerun before resuming (one such resume served 22 of 348). Price a resume with `p` in `/workflows` (Claude Code 2.1.345) by the order rule above: its changelog says finished agents do not run again, the workflows page says agents started after a failed one rerun, and no run has settled which holds. Recover a killed fan-out of plain agent calls from its transcripts rather than re-running it.

Claude Code 2.1.352 "Fixed workflow agents starting over from the beginning after a usage limit
reset, or when you resumed the workflow; they can now continue from where they stopped"
(changelog, fetched 2026-12-17). The workflows page fetched the same day still says an agent
"Still running when you stopped" a run "starts over", and that waiting agents "run again" after a
usage limit (https://code.claude.com/docs/en/workflows, fetched 2026-12-17). No run here has shown
which holds, so the skill's resume rules still price an unfinished agent as a full rerun: the
estimate can only come out high. The same release "Added `/code-review --stack` to review a branch
and those it is stacked on in one run, with findings grouped by branch", and "Changed
`/code-review` in `claude -p` and VS Code, on Opus 5.5 and Fable below max effort, to look for
missed bugs and hide minor findings" (changelog, fetched 2026-12-17). The local review page,
fetched the same day, already dates that default to 2.1.347 for `claude -p` and 2.1.348 for VS
Code, and does not document `--stack` (https://code.claude.com/docs/en/code-review-local).
Neither changes what the rule adds: a named lens and a reviewer told to flag only correctness and
requirement gaps.

Claude Code 2.1.353 "Improved workflows: in cloud and Remote Control sessions they can continue by
themselves after a restart, and a resumed one no longer reruns agents that had finished out of
order" (changelog, fetched 2026-12-18). The out-of-order case is the one the skill prices as a full
rerun. The skill keeps that price, for two reasons. The sentence can be read as scoping "a resumed
one" to cloud and Remote Control sessions, and no run here has resumed a `pipeline()` on 2.1.353,
so a lower price could come out low, while a full rerun can only come out high. The workflows page
fetched the same day says "Agents that finished usually return their saved results", that "Claude
Code replays the run in the order agents start", and that an agent "Still running when you
stopped" a run "starts over"; it does not say that a cloud or Remote Control run continues by
itself after a restart, and still says a run "continues only when Claude relaunches it with a
`Workflow` call" (https://code.claude.com/docs/en/workflows, fetched 2026-12-18).

## Test a finding's conclusion before overturning it

On 2026-12-12 a research note on plugin overlap merged in pull request #714 and concluded that
an earlier session's findings on code review and security "did not hold". It reached that by
correcting two details: the official code-review command file has no git blame agent, and the
security-guidance plugin registers no PreToolUse hook. The owner pushed back. A job-by-job
comparison with both sides read in full, merged in #719, showed the earlier findings were closer
to right on substance: the two corrections were true, and neither touched the conclusion they
had sat under.

The same note called the official plugin directory reviewed after reading about 13 of its 316
manifest entries, and its first pass had taken a plugin's behaviour from a README that disagreed
with the plugin's command file. The lesson is four habits: restate a finding's conclusion without
the disputed detail and test that; give a comparison agent both sides' files and a table to fill;
state the decision a piece of research serves before briefing it; and count a population before
calling it covered. The note is `research/plugin-overlap/2026-12-12.md`, and follow-ups are
tracked in issue #715.

## Plan when the approach is uncertain, and clear the context after two failed corrections

repo-e's `resume_instructions.md` carries the incident behind "re-read the source of a
ruling immediately before you act on it": a ruling landed mid-session and stale context shipped
the pre-ruling wording, which produced the amended rule to re-read the bank immediately before
selection, not once at session start.

Anthropic's guidance covers both halves directly: use plan mode when the approach is uncertain or
the change spans files, and skip it when you could describe the diff in one sentence, because
planning has real overhead; and `/clear` after two failed corrections on the same issue, because
"context polluted with failed approaches loses to a clean session with a better prompt"
(code.claude.com/docs/en/best-practices, items 5 and 7).

For a failed attempt, Anthropic's session-management guidance says to use `/rewind` (double Esc) to
return to just after the useful file reads and re-prompt with what was learned, rather than append
corrections (https://claude.com/blog/using-claude-code-session-management-and-1m-context). The
rewind menu offers Restore code and conversation, Restore conversation, Restore code, Summarize
from here, and Summarize up to here. Every prompt creates a checkpoint; checkpoints track Claude's
file-tool edits, and Bash changes only to files Claude already edited with its file tools
(code.claude.com checkpointing docs, recorded in `research/harness/2026-11-03/facts.json`).

Three studies point the same way. None is verified in this repo, and all use non-Claude models and
short contexts, so treat the figures as direction, not measurement; the vendor guidance itself is
unmeasured.

- Across 15 LLMs, a wrong turn in a multi-turn conversation is rarely recovered; most of the 39%
  multi-turn drop is unreliability (https://arxiv.org/abs/2505.06120).
- 70 to 90% of multi-turn errors trace to the model's own earlier responses
  (https://arxiv.org/html/2603.04783).
- Resetting to a written spec beat continuing in 33 of 36 paired chat comparisons (a figure from
  #598 that the paper's abstract does not show); in tool-using
  agents a reset that drops tool results hurt badly, hence rewind to after the useful reads rather
  than to the start (https://arxiv.org/html/2611.00518).

## Keep a session to one task, and start fresh rather than resume a large idle one

Anthropic's cost and prompt-caching documentation (code.claude.com/docs/en/costs and
code.claude.com/docs/en/prompt-caching) states the mechanism: Claude Code resends the whole
conversation every request, the first message after an idle gap longer than the cache lifetime
rewrites the whole context into the cache, `/clear` is free, and `/compact` is itself a request
that reads everything it summarizes, cheap while the cache is warm and expensive once it expires.

Expensive is relative to a warm compaction, not to resuming as is (#898). A cold compaction sends the
history as uncached input, while a plain resume writes it to the cache at a higher price. In a trial
on two stale sessions of about 220,000 tokens (2026-12-25, `research/token-cost/2026-12-25-stale-session.md`)
the cold compaction cost about half of the plain resume's first message, the two together with a
first question still cost less, and each later turn cost about a third. The compacted sessions
answered 8 and 9 of 10 questions on the history, the plain ones all 10. So the rule and both hooks
say to compact first when going back for the gist, and to start fresh from a handoff before that.

One adopter's token-cost research (`research/token-cost/2026-10-20.md`, PR #318) put numbers on
it: turns over 200k tokens of context were 84.5% of main-session cost, and 63 idle rebuilds cost
$247. The rule names the cost and the signal rather than a context size, because the right size
depends on the model's price and the work.

The hooks reference (code.claude.com/docs/en/hooks) adds, from Claude Code 2.1.251, four fields to
the SessionStart input on `resume` and `fork`: `seconds_since_last_response`, `context_tokens`,
`prompt_cache_likely_expired` and `estimated_cache_write_usd`. The hook warns when the cache is
expired and the estimate reaches a threshold (default $5), and fails open on missing fields.
The estimate is a list-price figure, so an adopter on other pricing reads it as an order of
magnitude. The hook needs a Claude Code version that reports those fields on resume and says
nothing on an older one. It only advises: `HOUSE_RESUME_COST_WARN=off` silences it, and
`HOUSE_RESUME_COST_WARN_USD` retunes the threshold, in the shell or the settings `env`.

Claude Code 2.1.304 added a native warning on Pro and Max plans (the sessions docs now list Pro, Max and Ultra: https://code.claude.com/docs/en/sessions) when resuming an inactive
conversation would use a noticeable share of the 5-hour usage limit (changelog:
https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, 2.1.304 entry). That
is the floor, and the hook does not replace it. What the hook still adds: it states the cost in
dollars, and it fires on API-key and cloud-provider billing. The second half is inferred, not
documented: the changelog and the sessions docs name only subscription plans and say nothing of other billing, and a 5-hour
usage limit is a subscription concept, so the native warning is not expected to fire elsewhere.
Not verified on a live API-billed or Bedrock/Vertex session.

The resume hook misses the commoner case. The same research's addendum found that at least 60 of
one adopter's idle rebuilds happened in sessions left open and returned to, not resumed, and
native idle compaction (2.1.299), which covers only 200k-plus conversations on the one-hour cache,
prevented none of the 12 it was eligible for in the following six days (issue #321). It fires now:
on 2.1.357, with the Mac kept awake, a 258k session compacted itself 54.6 minutes into a wait
(2026-12-22, #332; `research/token-cost/2026-10-20.md`, last addendum). The hook stays for the waits
that floor misses, a machine that slept or a turn left on a permission prompt or question, and it
says nothing once a compaction has run. When the lookup finds no live `CURRENT.md`, its message
and the resume hook's also give a line for the fresh session, in case the old one left no handoff
(#898): a Sonnet subagent runs `plugins/house/scripts/transcript-digest.mjs` on the old transcript,
which keeps user and assistant text and the name and description of each tool call, and drops what
the tool returned. It reports the handoff back into the new session. It costs far less than resuming and loses
some exact details (`research/token-cost/2026-12-25-stale-session.md`, arm C). A status
line cache display helps only someone watching it, so `idle-cache-hold.mjs` acts on submit
instead. `HOUSE_IDLE_CACHE_HOLD=off` or `=warn` and `HOUSE_IDLE_CACHE_HOLD_USD` retune it, and it
holds only in the terminal client, never on a scheduled or background turn.
UserPromptSubmit input carries no timing or cost, so the hook reads the transcript's last
main-conversation response: its `timestamp` gives the gap, its `usage` the context size, and
`usage.cache_creation.ephemeral_1h_input_tokens` against `ephemeral_5m_input_tokens` the cache
lifetime. It blocks the prompt once per gap, which the hooks reference says leaves the prompt's
text in the block message and the transcript ("What a blocked prompt leaves behind"), so
submitting again costs a retype at most. UserPromptSubmit also fires on turns nobody typed:
background task reports, messages from other sessions, and scheduled or `/loop` prompts. The hook
lets the first two through silently, recognised by their opening text (including a plugin's
`[Plannotator` prompt and a `<cross-session-message`), and warns without holding on any other
prompt that opens with a tag or a bracketed label, since an unknown plugin prompt looks like
those (#493; `HOUSE_IDLE_CACHE_HOLD_DEBUG=1` logs each hold and such warning to a `debug.log`
in the hook's temp state directory). It also only warns on the
third, recognised by a `scheduled_task_fire` entry or a `CronCreate` or `ScheduleWakeup` call in
the transcript or a durable task saved in the project's scheduled-tasks file, because a held scheduled prompt
is not resubmitted and a loop would lose its run. Only the terminal client (entrypoint `cli`) is held; a
`claude -p` run and every other entrypoint only warn, judged by the running process's
`CLAUDE_CODE_ENTRYPOINT`, since `--continue` can follow an interactive transcript. It prices from a dated table of
cache-write list prices and says nothing for a model the table lacks.

Auto-compact is the backstop for the session nobody wrapped up (#595, #597). Anthropic's settings
reference and model configuration page (code.claude.com/docs/en/settings-reference,
code.claude.com/docs/en/model-config; recorded in `research/harness/2026-10-21/gap/facts.json`)
say: `autoCompactWindow` takes 100000 to 1000000 and is capped at the model window; the
environment variable `CLAUDE_CODE_AUTO_COMPACT_WINDOW` overrides `--autocompact` and
`/autocompact` (which saves per model under `modelSettings`), which override the
`autoCompactWindow` setting; `DISABLE_AUTO_COMPACT=1` turns off automatic and idle compaction (a
manual `/compact` stays) and overrides `autoCompactEnabled`; and `autoCompactEnabled: false` also
turns idle compaction off. A session with auto-compact off therefore has no backstop at all, and
one with no window set compacts at the default window, which before Claude Code 2.1.334 was near
the full model window (see the 2.1.334 paragraph below). `house doctor` prints an
`auto-compact:` line and the cost advisor's `context-over-200k` row reads the same state
(`plugins/house/scripts/auto-compact.mjs`, one reader for both). Doctor reads the user, project and
local settings and the advisor the user settings only, since it has no repo. Both read
`DISABLE_AUTO_COMPACT`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW` and `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`
from the process environment, and failing that from the `env` block of the settings they read.
A `modelSettings.<model>.autoCompactWindow` beats the top-level setting in the same file
(`/autocompact` saves there); the reader never works out the running model, so any per-model
entry, `"auto"` included, leaves the window unresolved and it prints no number. A bare `CLAUDE_CODE_AUTO_COMPACT_WINDOW=200` is 200
tokens, so it counts as ignored, and a set percent override lowers the trigger, so neither tool
says it fires near the full window. Neither reads managed settings, `--autocompact` or
`/autocompact`, any of which can still decide the window. The rule names no window and no token
figure: since 2026-12-16 (#835) it says only to keep auto-compact on as the backstop, and how far
below the full model window to compact depends on the model and the work. Issues #595 and #597 cite benchmark and system-card figures for why a
smaller window helps; those are not verified in this repo, and #595's triage says to check them
before they enter a receipt. One adopter chose 500000 as a judgment, not a measurement.

Claude Code 2.1.334 "Changed auto-compact's per-model auto setting to near 400K on most current 1M
models, `-p` and SDK runs too (rolling out; on now with third-party providers or telemetry off)"
(changelog, fetched 2026-12-02). The model configuration page
(https://code.claude.com/docs/en/model-config, fetched 2026-12-02) says: "By default, your session
uses `auto`, an auto-compact window that Anthropic tunes per model for the best cost and
performance. On current models with a native 1M context window, `auto` is 400K"; those models
include "the Fable models, Sonnet 5 and later, Haiku 5.5, and Opus 4.7 and later"; compaction then
runs "at about 367K tokens"; and "`auto` is the recommended setting". The same page lists sessions
that still run at 1M: a resumed conversation already past 400K, a Desktop or cloud scheduled task,
a self-hosted environment, a version before 2.1.334, and a request whose system prompt, tools, and
instruction files pass about 180K tokens. A top-level `autoCompactWindow` is a window "for every
model", so it replaces `auto`: the adopter's 500000 can now compact those models later than leaving
it unset would. But "A window you saved for a model with `/autocompact` takes precedence over this
key in the same file for that model", and the one-time 400K prompt's Keep answer saves 1M per
model, so a top-level window does not lower a model that already has its own entry. At that
release the rule's aim, a backstop below the full window, was unchanged, so its text then said the
default met it on those models as the change rolled out, and, where `/autocompact` showed the full
window, to run `/autocompact <size>` for that model. The rule has since dropped both (#835), so
that advice is now doctor's and the cost advisor's own, and neither credits the rule with it
(#921). Doctor and the cost advisor know neither the running model
nor whether the rollout reached the session, so their "no window set" lines name both defaults,
and doctor says when a set window is above 400K.

A new model version starts with no saved window. Claude Code 2.1.354 says "a level or auto-compact
window you saved for Opus 5.5 or Sonnet 5.5 doesn't carry over" to 5.6 (changelog, fetched
2026-12-21). So where a top-level `autoCompactWindow` sits beside per-model entries, the 5.6 models
take the top-level window until `/autocompact` saves one for them, `auto` included. That follows
from the precedence above and was not observed in a run. Doctor's "window not resolved" line already
sends the user to `/autocompact` for the model in use.

Steering the summary (#596, part of #599). The hooks reference (https://code.claude.com/docs/en/hooks)
says of `PreCompact` that "your stdout becomes instructions for the compaction summary"; its
matchers are `manual` and `auto`, where `auto` covers auto-compact and idle compaction; exit 2 or
`decision: "block"` blocks compaction; plain stdout is capped at 10,000 characters and cut with a
marker; and the input carries `trigger` and `custom_instructions`. A "Compact Instructions"
section is documented only for CLAUDE.md (https://code.claude.com/docs/en/how-claude-code-works),
and whether it is honored from a `.claude/rules/` file is unverified, so the package ships a
plugin hook, which reaches every adopter without a per-repo edit. `plugins/house/hooks/pre-compact.mjs`
registers with no matcher and prints one fixed text, matching the fields of the wrap-up handoff
(step 9 of the skill): exact paths, IDs, SHAs, numbers, commands and error text kept verbatim, the
goal and state, findings a re-run would not cheaply reproduce, approaches rejected, decisions, the
one next step, a line saying a compaction happened so a later wrap-up checks state against the
repo and carries the findings and rejected approaches forward, a rule that secrets are never kept
verbatim, and a line that the user's own `/compact` instructions take precedence. It never blocks: it prints no decision field, exits 0 on every path including bad stdin, and
reads no transcript, writes no file and keeps no state. The A/B in #608 (2026-11-29, Claude Code
2.1.332, Opus, 5 runs per arm) found no recall difference: one seeded session of about 78k
conversation tokens, holding 8 planted items (a path, an issue number, a SHA, a command, an exact
error string, a finding with its source, a rejected approach with its reason, a decision with
where it is recorded), was forked into a hook-enabled arm and a plugin-disabled arm, each ran
`/compact` and then a no-tools recall, and every run in both arms recalled 8 of 8 (a script
scored the 5 exact items, a blind Opus judge the other 3), with all exact values verbatim in every
summary. That is a ceiling: the items sat in two salient early turns of a short session, so the
unsteered summary kept them too, and the test cannot show a gain the hook might give on longer or
noisier sessions. The one difference it did show is the hook's own line: all 5 steered summaries
told the next session to check the current state against the repo before trusting the summary,
and none of the 5 unsteered ones did. The hook is kept (owner decision, 2026-11-29): a tie at the
ceiling is not evidence of no effect, and the check-before-trusting line is a measured difference; a
discriminating test needs a longer session, items spread through it, and similar decoy values. A first attempt was discarded because restricting the seed
to `--tools Read` made each turn about 490k tokens and auto-compacted the seed 11 times under the
hook before the fork; a seed for a run like this is checked for zero `compact_boundary` entries
before it is forked.

Two gaps the existing tools leave are covered by `plugins/house/scripts/cost-report.mjs`: list-price
cost by model split between the main thread and subagents, and the cause of each main-thread
cache rebuild (a write over 50k tokens that is not a file's first request, attributed in order to a
model switch, an idle gap over an hour, an idle gap over five minutes, or none). It also prices
what fast mode, US-only inference and legacy models added (each alone, and all three together,
since they overlap), splits main-thread requests by context size, and counts the idle rebuilds
written to the five-minute cache, which `promptCacheTtl: "1h"` would likely have turned into hits
at a higher write price. Everything else is left to `/session-report` and
`npx -y @rixtay/mcp-usage`. The scan takes seconds on a week of transcripts, so `session-start.mjs`
runs it detached once a week on startup and shows one line next startup: the top row of one table,
`advise()` in that script, which holds four patterns (main-thread cost over 200k context, avoidable
rebuilds, price premiums, short-TTL rebuilds), each with a next step that leaves the work unchanged
and none suggesting a cheaper model or lower effort. The line also says how that row moved since the
previous scan, and, when the previous scan's top row was a different one, how that one moved. A row qualifies at $5 (`HOUSE_COST_ADVISOR_USD`, then an existing
`HOUSE_COST_CHECK_USD` for this notice and `--advise` only; `HOUSE_COST_ADVISOR=off` or `HOUSE_COST_CHECK=off`
disables it). A scan that dies is retried once its lock is an hour old.

The same scan records main-thread session-cost percentiles over 30 days, for the account and per
project directory, and `session-cost-line.mjs` (UserPromptSubmit) uses them: it says once per session
when main-thread cost reaches the larger of the limit and the p95, using the project's p95 at 20
sessions and over, otherwise the account's at 20 and over, otherwise nothing. `research/token-cost/2026-11-08.md`
holds the measurement behind p95: a flat $5 test fired in 45% of sessions on the maintainer machine, past
$5 and over p95 in about 6%. `/house-rules:cost-advisor` runs `cost-report.mjs --advise`, which always prints the recent usage split and the patterns over and below the limit,
and explains the largest areas, and `house cost --workflow-estimate <agents>` prints a rough list-price estimate and total tokens from
this account's past workflow agents, with neither below 50 past agents. Output tokens can be undercounted, and
subagent usage logged by Claude Code before 2.1.307 can be a placeholder for streamed responses
(changelog, https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched
2026-10-21: "Fixed subagent transcripts recording placeholder token usage and an empty stop reason
for streamed responses"), so the report says both. The dollars are list price, not a plan bill.

The rule text until 2026-12-16, before its notes on tool behaviour were cut: Anchor: `house doctor` prints an `auto-compact:` line saying whether it is on and where its window comes from, information only, and never a failure; Claude Code's native resume dialog is the floor, but it appears only on Pro, Max and Ultra plans; the `plugins/house/hooks/resume-cost.mjs` SessionStart hook states the rewrite cost in dollars on resume and also covers API-key and cloud-provider billing, where the dialog does not appear, the `plugins/house/hooks/idle-cache-hold.mjs` UserPromptSubmit hook holds the first prompt after an idle gap once, and the `plugins/house/hooks/pre-compact.mjs` PreCompact hook asks the compaction summary to keep a handoff's exact values and say a compaction happened.

## Treat git state as shared across sessions

repo-b's CLAUDE.md states the rule almost verbatim: "Git state is SHARED across sessions here."
A `git checkout` elsewhere moves your branch mid-run and strands uncommitted work; the mitigation
is to ask first, work in a worktree, and commit early. On 2026-09-20, three agent sessions in
one adopter repo each ran `git checkout -b` in the main checkout right after plan approval, with
no reasoning and no look at the agent list; one did it while `git worktree list` showed two peer
worktrees already in flight, and one went on to commit and push five times from the shared
checkout over three hours until the user typed "put this session in a worktree." The exception
clause that let a session judge whether anyone else was in flight was the loophole: every
session answered it in its own favor. The rule is now unconditional, naming the two concrete
commands to enter a worktree (the harness's worktree tool, preferred because it applies its
base-branch and include defaults, or `git worktree add -b <branch> <path> origin/<default>`), putting the worktree step first in every plan, and reserving the
main checkout for reading, merging, and cleanup; the guard now refuses a `checkout -b` or
`switch -c` in a main checkout.

A repo-a memory item dates the concrete failure that produced the read-before-every-commit
half of this rule: on 2026-06-05, a peer session moved the branch mid-run on a shared checkout,
which is why the rule reads "check the current branch immediately before every commit and push
instead of trusting what it was at session start."

A second repo-a memory item covers the deploy-time corollary: a deploy publishes whatever
is in the shared laptop database, not the state the merges imply, so the rule squash-merges
another session's branch rather than rebasing it, and never force-cleans a checkout it does not
own.

A builder commits when its brief says so and the session pushes (#131): a push from a subagent in auto mode was denied,
and the same push passed from the parent once the user asked. The mechanism is inferred, not
verified: a subagent holds its brief and not the user's messages, so an outward action there has no
user intent behind it. An isolated subagent's write to the main checkout was also refused, which
is why a brief names a destination inside its own worktree and the session moves the artifact.

Saying the directory with a handed-off command (#141), observed once: a command handed to the
user ran from the worktree and printed "0 documents" against a practice copy where about 800 were
expected. The command was right and the place was wrong, so the rule puts the directory in the
same message and has a state-writing command state its expected output.

Reuse one worktree for the session's successive branches (#532). Across about 200 consumer
sessions, a path-scoped rule's full body was re-injected 154 times under a new worktree path (47
sessions) and 0 times under the same path; the largest contributors were the docs rule (53), a
tracker rule (21) and the claude-code rule (19). In one session that opened several worktrees, a
`scripts/**` rule cost about 14k tokens on each load. This rests on transcript observation of
`nested_memory` attachments with distinct worktree paths, checked against the request payloads
sent, not on a documented harness guarantee: the docs say rule paths resolve relative to the
directory holding `.claude` and are silent on whether a second checkout's copy reloads. The
`InstructionsLoaded` hook can confirm it. This repo's own transcripts agree: 38 extra loads in 17 of
75 sessions, about 662 KB, from 2026-10-16 to 2026-11-11, and 0 repeats under the same root. Reuse
after `git switch -c` is itself untested; confirm with `InstructionsLoaded` that the rules do not
reload there. Caveats: reuse is for successive branches, never for a parallel writer, which needs
its own worktree. Commit or push before `git switch -c`, since uncommitted work carries to the new
branch, and run `git fetch` first, since a long-lived worktree otherwise branches from a stale
default. Gitignored files carry over too, so a stale `.env` or build output from the last branch is
still there. Merge cleanup keeps the worktree while the next branch lives in it and pulls the
default branch only after the session leaves it, because a git call redirected into the main
checkout is blocked from an isolated session. The reuse is conditional (#539): in auto mode the `git switch -c` in a worktree was denied with no reason given, observed 2026-11-11 and 2026-10-02. Branch creation is not among auto mode's documented default blocks (code.claude.com/docs/en/permission-modes), and the documented allow routes (`autoMode.allow`, the /permissions "Recently blocked" tab) are untested for this. Where the switch is refused, the rule opens the next worktree through the harness tool, accepts the reload, and does not retry the switch another way.

Claude Code 2.1.332 "Fixed CLAUDE.md and rules files being sent to the model a second time, in
most cases, after a session moves into a worktree under `.claude/worktrees` with EnterWorktree or
is resumed there" (https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md,
fetched 2026-11-25). That looks like the re-injection measured above, so the counts above describe
older CLIs. The fix covers only the harness tool's own worktrees, says "in most cases", and is not
measured here (#544), and a new worktree still starts on a cold prompt cache (below), so the rule
keeps reuse and now gives the cold cache first and a possible rule reload second as its reason.

A stopped isolated agent that changed nothing has no worktree to come back to: the Agent tool's
own description says an isolated worktree is cleaned up automatically when unchanged. On 2026-12-10
(Claude Code 2.1.341) a builder launched with worktree isolation stopped after one refused
command, having changed nothing. The refusal was the worktree harness declining a compound
command (a `cd`, a heredoc and a test run in one call) and asking for plain, separate ones; the
brief's "do not retry a denied call another way" made the builder treat that as a blocker. The
harness removed the unchanged worktree and its branch. Resumed by message, the builder found
itself in a directory that was no longer a worktree, wrote one file there, inside the main
checkout's `.claude/worktrees` folder, and stopped again. A fresh builder finished the task. So the
orchestration text says to dispatch a fresh agent, and the builder's own file says which
refusals to work through. One session, one occurrence. Claude Code 2.1.354 "Fixed a background
subagent with its own worktree editing your main checkout if it had changed nothing yet and was
resumed after a usage limit or its turn limit" (changelog, fetched 2026-12-21). That names two kinds
of stop, not an agent that stopped by itself as this one did, so the text still says never to resume
it.

What counts as unchanged was tested on 2026-12-12 (Claude Code 2.1.346, #686): three isolated
agents each took one action and stopped, with no message sent to any of them as it stopped. The
one that wrote only a gitignored file had its worktree and branch removed, and the file was gone
with them. The one that wrote an untracked file git does not ignore, and the one that edited a
tracked file without committing, each kept worktree, branch and file. So the harness judges
uncommitted work as `git status` does without `--ignored`. The orchestration text used to tell an
isolated agent to write its artifact inside its worktree, "gitignored paths included", which loses
the artifact of an agent that writes nothing else; it now names a destination git does not
ignore. The cost is that such a file is staged by an agent that commits with `git add -A`, so a
brief for an agent that commits names the files to add. One run per case, on one machine; a
worktree holding a commit plus an ignored file was not tested.

A writer's worktree comes from `isolation: worktree` on its call (#1032), tested on 2026-12-26
(Claude Code 2.1.358, macOS, one run each). An agent started without isolation while the session
stood in one worktree, and told to work in a second, was refused everything there: git through
`cd` and through `git -C`, and the Write tool too ("This session is isolated in the worktree ...,
so its writes are limited to that folder"). An agent started without isolation kept its shell after
the session moved to the second worktree with the worktree tool, and committed in the first, so the
issue's report of a shell lost on a move did not reproduce in that run. An agent started with
isolation while the session stood in the first got its own worktree, kept its shell after the
session moved, and committed there. The text therefore names isolation on the call and does not
tell the session to stay put.

### What a worktree costs, and the levers that cut it

An unconditional worktree rule has a price, and three levers lower it (source:
https://code.claude.com/docs/en/worktrees). First, a `.worktreeinclude` file at the repo root, in
gitignore syntax, copies matching gitignored files into every worktree the harness creates; only a
file that both matches a pattern and is gitignored is copied, so tracked files are never
duplicated. The plugin scaffolds it once, empty, and never hash-checks it. `.env*` and
`.claude/settings.local.json` are the entries adopters most often want, and they are not the
default: a copied secret is a secret spread across every checkout, and an entry pays for itself
only when work that legitimately happens in a worktree needs the file.

Second, `worktree.baseRef` picks where a new worktree branches from. `"fresh"`, the default,
branches from the remote default branch and so drops unpushed local commits from the new tree. It
refetches `origin/HEAD` only if nothing was fetched in the last 24 hours, capped at 5 seconds, so a
new worktree can branch from remote state up to a day old. `"head"` branches from the current local
`HEAD` and is the setting for a session that builds on unpushed local commits. It cannot name an
arbitrary branch.

Third, a `WorktreeCreate` hook, which most git repos do not want: use `.worktreeinclude` plus
`baseRef` and skip the hook. A hook replaces git worktree creation entirely (location, checkout,
cleanup) and `.worktreeinclude` is not processed on that path, so the plugin does not ship one. A
hook that is worth writing, for a non-git VCS or per-worktree setup, has to do the creation
itself: create the worktree, copy the include files itself, and only then link or install
dependencies and assign each worktree its own port the way Cursor's `worktrees.json` and
Conductor's `CONDUCTOR_PORT` do, so two dev servers do not collide.

The one cost with no lever is the prompt cache, which is per directory. Parallel sessions in one
directory share a cache, and each worktree starts cold.

The sandbox and a manual worktree, 2026-11-13: Claude Code 2.1.323 changed the Bash sandbox on
macOS and Linux so that "`git worktree add`, `move` and `remove` now fail read-only, as do commits
in a worktree the session wasn't started in or given, even one inside the project"
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-11-13).
The rule's manual `git worktree add` fallback, step 1 of `/house-rules:sync`, and
`cleanup-worktree.sh`'s `git worktree remove` therefore need the harness's worktree tool when the
sandbox is on. Running only the add outside the sandbox leaves later sandboxed commits there
failing unless the session is given that worktree. Reusing the session's own worktree for its next
branch is unaffected.

The sandbox and a reused worktree, 2026-11-13: Claude Code 2.1.325 "Added a note for Claude when a
sandboxed `git checkout`, `git stash` or autostash pull cannot update protected files such as
those in `.claude`", and "Changed the sandbox to refuse sandboxed writes to `.claude` settings,
skills, agents, commands and hooks in added directories, as it does in the launch folder"
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-11-13).
The changelog names checkout, stash, and autostash pull, not `git switch`. A sandboxed
`git switch -c` that reuses the worktree writes the same files, though, so by inference it can fail
to update them and leave them at the old branch's content when the two bases differ under
`.claude`, with or without the note. The rule therefore keys on the failed update, not on the
note, and treats it like a refusal: the next branch goes to a fresh worktree from the harness tool.

The rule text until 2026-12-16, before its notes on tool behaviour were cut: Anchor: the pre-tool branch guard at `plugins/house/hooks/no-direct-master.sh`, which re-reads the branch on every git command it sees and refuses a `checkout -b` or `switch -c` in a main checkout. If the worktree feels costly, the levers are a `.worktreeinclude` file, `worktree.baseRef`, and a `WorktreeCreate` hook recipe, in the receipt. A cloud session installs no plugin that repo or local settings declare, so the guard runs there only for an account that added the plugin on claude.ai (its copy can lag a release); the github module's committed `SessionStart` entry arms the git-hook floor in a single-repo session without it, with branch protection or rulesets on the host above it.

## Keep the committed settings narrow and the local settings local

repo-a's `.claude/settings.json` (1,062 bytes, 24 entries) allows only read-only or
explicitly-sanctioned commands, with no blanket `Bash(git *)` and no writes to master, while
`.claude/settings.local.json` (21,731 bytes, roughly 250 entries) is the accreted per-machine
allowlist carrying the broad grants (`Bash(node *)`, `Bash(curl *)`, `Bash(git push *)`).

repo-b's tracked settings allow the repo's own script surface plus a read-side `gh` allowlist;
repo-c's version additionally forward-declares pipeline scripts (`db:migrate*`, `sync:stripe*`)
before they exist, so their first run needs no prompt.

repo-d's tracked settings allow exactly the repo's own read and idempotent pipeline commands,
deliberately excluding deploy and PII-egress verbs (`sync.mjs`, `wrangler deploy`), which are
authorized through the skill instead. Its local settings show the accretion failure mode directly:
several entries still reference the pre-rename `~/Documents/repo-f/` path,
dead weight left over from a rename.

repo-e's local settings show the same failure in miniature: two frozen one-off approvals,
one of them hard-coding an expired scratchpad session UUID.

Why the list accretes, and what stops it. The harness writes an allow rule from the verbatim
command text when you pick "don't ask again", so the local list grows one exact invocation at a
time and never converges: repo-a's is now near 270 entries, almost all one-shot commands
carrying absolute paths. Pruning treats that on a cadence; the shape is what fixes it. Two
failure modes fall out of the verbatim capture, both observed. Too narrow costs a round trip per
variant: four exact `sed` invocations were allow-listed, every new `sed` in a pipeline drew a
fresh prompt, and because a compound command requires every subcommand to match independently,
one unlisted `sed` blocked the whole pipeline. Verbatim capture also silently widens a rule,
because a stored command containing a shell glob turns those characters into permission
wildcards; the harness warns about this only when the star precedes the subcommand, and a
trailing star is never flagged and is often broader.

The escape hatches worth denying, each verified by executing it against a settings file that
allowed only the parent command. Under a broad `node` or `python3` allow, the inline-code flags
(`-e`, `--eval`, `-p`, `--print`, `-c`) run code with no shell operators, so operator splitting
never engages. Under a broad `git` allow, `git -c alias.zz='!<cmd>' zz` executed; the harness's
own validator warns that `-c` and `--exec-path` can run arbitrary commands. Under a broad `psql`
allow, a backslash-bang inside the SQL string ran a shell command. Two caveats carry into the
rule. A deny needs the interior form as well as the bare one, because a rule naming only the
leading flag misses `node --experimental-strip-types -e '<code>'`. And a pattern has to be
executed rather than reasoned about: a naive `psql` shell-escape deny looks like it would also
catch SQL containing an inequality operator, and the backslash-bang form does not, but that was
settled by running it.

The interior `git` form is `Bash(git * -c *=*)`. Without the `=` it also refused `git switch -c`,
`git grep -c` and some compound commands holding another program's `-c`, while the alias attack
needs `name=value`. Run on Claude Code 2.1.358, it still refused the inline-config calls tried and
let those through.

This is a shape, not a boundary, and the rule says so. With the tool allowed broadly,
`<interpreter> - <<'EOF'` and a piped `echo` still execute. They are deliberately left open,
because the heredoc is also the ergonomic replacement for the flag just denied, so closing it
buys daily friction and produces no boundary. The boundary is the sandbox. The deny list's value
is that it blocks the first-reach form at no cost. Do not grow it chasing completeness either:
`awk 'BEGIN{system()}'`, `find -exec`, and `xargs` were all blocked in testing despite `awk`
being allowed broadly, by a layer beneath rule matching that is real, undocumented, and
command-specific. Neither rely on it nor try to replicate it by hand.

One asymmetry decides who makes the edit. An agent cannot apply the allow half to its own
settings while auto mode is on, because editing a settings file to grant a permission is a hard
deny; removing or restricting rules is permitted. The deny half is therefore an agent's to
write, and the broad allow half is the operator's.

Two gaps observed in a consuming repo's eval session on 2026-09-30, print mode under the
deny-by-default permission mode with an allow list. First, ripgrep ran although no allow named
it, the way the documented read-only commands do; the documented list does not name it.
Second, a Read deny on a subdirectory did not stop a search pointed at its parent, a deny on
the parent did, and a search with no path at all was stopped by no deny tried and returned
lines from the denied directory. One session each, recorded as observed rows in the survey
(`docs/handbook/sources/harness-survey.md`), not as documented facts. The consequence for
anyone protecting a file from an agent with a Read deny, an eval answer key or a secrets
file, is that a repo-wide search is not covered: the position above that a deny list is not a
boundary already says so in principle, and this is the case that makes it concrete. Keep such
a path out of a built-in search with a PreToolUse hook and out of a shell search with a sandbox
read deny, which act independent of the command text, since the sandbox covers shell commands only
and "A `denyRead` entry doesn't stop the Read tool" (https://code.claude.com/docs/en/sandboxing,
fetched 2026-10-21), and treat inspecting tool results for the path as the fallback detection.

`plugins/house/templates/settings.json` is a reference copy of the narrow committed allowlist,
with no hooks block, beside a deny list naming each tool's inline-code and shell-escape flags.
Render never writes it into a repo, so the adopter copies it by hand and nothing checks the copy
against the template. Render and sync do write one thing into the committed settings file: the
github module's `SessionStart` entry running `scripts/house/arm-git-hooks.sh` (ADR 0019;
`cloudArming: false` removes it), known by its exact command, leaving every other key and hook as
they are. `node .house/check.mjs --only=agent-config` fails on a committed API base URL override,
approval of every project server, a bypass permission mode, or `sandbox.autoAllowBashIfSandboxed: true`.

Native floor, as of 2026-09-02: permission lists merging across scopes rather than overriding
(https://code.claude.com/docs/en/settings#combine-settings-across-scopes), the allow and deny
wildcard asymmetry on MCP tool names
(https://code.claude.com/docs/en/permissions#tool-name-wildcards), and a print-mode run loading
project-scoped servers with no approval prompt
(https://code.claude.com/docs/en/mcp#project-server-approvals-and-workspace-trust).

A tracked local file keeps no approval, 2026-11-13: Claude Code 2.1.323 changed "don't ask again"
so that "an allow rule that looks like it holds a secret, or would be saved to a
`settings.local.json` that git tracks, lasts for the session only and isn't saved"
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-11-13).
That is a second reason the rule keeps the file gitignored: a tracked one stops collecting the
approvals it exists to hold, and nothing says so beyond the next prompt.

A committed sandbox auto-allow is a committed prompt-off, 2026-11-20: Claude Code 2.1.325 "Changed
sandboxed Bash commands to follow the normal permission flow by default; set
`sandbox.autoAllowBashIfSandboxed: true` to keep running them without prompts"
(https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, fetched 2026-11-20;
sandbox settings at https://code.claude.com/docs/en/sandboxing). Committed in
`.claude/settings.json`, the `true` turns the prompt off for sandboxed commands for everyone
who opens the repo, so the `agent-config` check fails on it; `false` and an absent key pass.

The rule text until 2026-12-16, before it was shortened: Allow-list network fetches per domain rather than blanket, and pin the servers and services the project enables by name rather than inheriting whatever is installed, since a print-mode run loads them with no approval prompt, while the same run in a checkout nobody trusted ignores the committed allow list.

The rule text until 2026-12-16, before it was shortened: Reach for a deny rule when you want the blanket, since a deny can wildcard every tool of every server while an allow must name its server; keep a parameter-scoped rule on a server tool out of settings, since the loader drops it, noting that only in the interactive start dialog and a doctor line; pass a parameter-scoped deny as the one-session disallowed-tools flag when a scripted run needs it.

## Read a resume file as a harness artifact, not a handoff

repo-a's `.claude/RESUME.md` is the direct example: an auto-written near-limit checkpoint
carrying a session id, an ISO timestamp, a trigger, a `refs/claude/checkpoint-<id>` snapshot ref,
the `claude --resume <id>` command, and a `/rewind` rollback note with its roughly two-week
retention, checked into the repo as a project artifact even though the harness generated it.

repo-b's survey states the boundary this rule draws in almost the same words the rule file
uses: "RESUME.md is machine-generated, not a hand-authored handoff convention... This is a harness
artifact, not an encoded practice; the unification should not mistake it for a handoff protocol."

## Hand off through the repo, not a standing issue

repo-a uses session-carryover issues as the reference implementation, chained one
supersession at a time: the carryover chain #605 to #617 to #638, each opening by naming the
issue it supersedes. Each issue opens with a staleness disclaimer, then states the exact master SHA and
working-tree cleanliness, the `npm run retro` exit code and hard-violation count, tables of live
counts, the PR numbers that shipped, the headline finding with its evidence, an ordered "next
cycle" list, and a "deferred by decision" section that explicitly separates "we chose not to" from
"we forgot."

repo-d and repo-e are the negative case for comparison: neither has a handoff artifact
at all. repo-d's carryover is scattered across `CHANGELOG.md`, `plan.md`, and dated CLAUDE.md
amendments; repo-e's is scattered across `applications_log.md` and `conflict_ledger.md`.
Neither survives a session boundary as legibly as one diffable issue that supersedes the last.

house-rules' own chain (#9, #24, #30) then supplied the correction, dated 2026-08-31: the
original form left every superseded issue open and carried gate exit codes and count tables, so
open carryovers accumulated faster than sessions closed them, and the copied numbers were stale
the moment the tree moved. The revised form closes the superseded issue on supersession and drops
anything re-derivable from the recorded SHA; what remains is exactly the state the next session
cannot reconstruct on its own.

Native floor, as of 2026-09-02: auto memory, the harness's own store for ongoing work, which is
machine-local, shared by one repository's worktrees on one machine and by no other machine,
cloud session, or subagent (https://code.claude.com/docs/en/memory, re-read 2026-10-21).
The docs still said the main conversation's auto memory "isn't loaded into subagents" (a fork
excepted), but #342 observed it in 77 of 78 plugin `house-rules:researcher` runs on Claude Code
2.1.305, so the rule claims only that the docs promise it to no other subagent.
Memory kept in the Claude account is meant to reach other computers and cloud sessions (2026-12-29, under
"Keep the auto-memory index to hooks, and hold it under its cap"). The rule stands: another person, another
tool and a reviewer still cannot read it.

Added from an adopter, dated 2026-10-25 (#488): a repo whose handoff carried workflow IDs, test
record IDs, and rollback snapshot paths, none of which can go in an issue, a tracker, or a
commit, so none is re-derivable from main. Sessions wrote dated handoff files to a gitignored
folder that reached 19 files across 3 workstreams, 8 for one workstream where only the newest
counted. The repo's fix, which the wrap-up skill now documents: one live `CURRENT.md` per
workstream, older ones in `archive/` renamed by date, the start prompt always naming it, and
status and decisions still going to the tracker or spec.

Reversed, dated 2026-09-21: this package's own chain (#2 through #75) is the negative case now.
It ran the corrected form above for months and still left one issue permanently open at any
given time, a "Session carryover" issue with nothing in it anyone was going to act on, because the
snapshot it carried was already re-derivable from the default branch, merged PRs, and release
notes. Issues are for work, and a standing snapshot issue is not work; it is noise competing with
the issues that are. Anthropic's guidance for long-running agent work hands state off through the
repo itself, not an issue tracker
(https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents), which
matches what the corrected form already did for everything except the issue's own existence. The
practice now prints the same snapshot in the session and files a real issue only for a next-cycle
item someone will do. A thing deferred by decision is recorded with its reason where the decision
already lives, and becomes an issue closed as not planned only when no such place exists, since
that reason is still the one line the next session cannot reconstruct on its own. Auto memory
stays machine-local and out of cloud sessions and subagents, so it still is not the channel (as
of 2026-09-02, above).

Which findings become issues, dated 2026-12-24: this package told its sessions to file every
finding they would not fix, and each fix is reviewed by an agent asked to find faults, so the
tracker refilled as it emptied. Of the 65 issues numbered 880 to 986, 17 concern the branch guard or
the git-hook floor, most of them in one chain of leftovers from #888 to #982. Three of the 17 say they came up in
normal use (#911, #963, #972), and all three were the guard refusing something harmless; the ways
past it were all found by reviews and probes. The sorting was done by reading how each issue opens,
once, by one session. The owner chose a test for filing over a cap, and asked that it not keep a
concerning finding out of the tracker, so doubt about how serious a finding is counts as a reason to
file it, and a finding need not be reproduced.

Reworked, dated 2026-11-28: the skill is renamed `wrap-up` (`/house-rules:wrap-up`, no stub left
under the old name) and the snapshot is no longer print-only. The owner's decision, from the
research in `research/wrap-up/2026-11-28.md`: state lives in files, not chat, so a session ends
with every worktree's work committed and pushed (a stash is never pushed and is shared across
worktrees, so it is turned into a commit or reported), docs and tracker updated, and merged
worktrees that pass the cleanup script's checks removed. A handoff for work that continues goes
where the setup puts it: a `## Handoff` section in the pull request description (replaced on each
wrap-up) in a GitHub-only repo; a comment on the Linear issue, with only a one-line pointer in
that section, in a Linear repo; a comment on the tracker issue when there is no pull request.
Gate verdicts and counts stay out, for the reason above. The `handoff-pointer.mjs` SessionStart
hook (`plugins/house/hooks/`) finds those sections on the user's open pull requests and names
them to a new session, which verifies the baseline with the note's resume checks before trusting
it; the research found that step sourced, while the placement per setup, the hook, and the
wording of the steps are inference from it (its gaps are listed in the note). Added 2026-12-14
(#720, item 1): the hook also names live `CURRENT.md` files, found by `handoff-files.mjs` with one
local git call, and the stale-session messages in `resume-cost.mjs` and `idle-cache-hold.mjs`
name one the same way. Added the same day (#720): the skill's no-pull-request handoff, a comment on
the tracker issue, now opens with a `## Handoff` heading, and the hook makes one `gh api graphql`
call for the last three comments of the twenty most recently updated open issues, naming each issue
where the viewer's newest comment of those carries the heading, so a later comment of the viewer's
retires the handoff (the first run named #710 and #715 after other sessions had acted on them). Measured against this repo: five runs of 0.57 to
0.78 s, median 0.63 s, a response of about 79 KB. A handoff comment older than that window, or on a
Linear issue, is not found. Added 2026-12-28 (#1038): a Claude Code cloud session refuses GraphQL with
HTTP 403, so when GitHub answers either call with an HTTP error, `handoff-pointer.mjs` reads that half
over REST with `gh api` and names REST commands only. There the issue half finds a handoff only among
the newest 100 issue comments of the repo, on the 100 most recently updated open issues and pull
requests, the pull request half reads the newest 100 open ones by any author, and a REST lookup that
fails says so in one line.

Added from aaron-gtm, dated 2026-10-19 (#279): a session deferring a model-choice decision first wrote its issue with its own reading stated as findings, resting on three failures from two single runs it never inspected, with a 35 h build time estimated from parameter count sitting unlabelled beside measured numbers. Aaron's correction was to let a new session reach independent conclusions and to share the earlier research passes. The issue was rewritten into Measured (with n and run count), Estimates (labelled), Limits of these numbers, One session's interpretations (unverified), Prior research, and Where things are. The evals rule covers the ratio and the sample, and research covers UNVERIFIED marks; neither covers the hand-off framing, which is what the sentence adds.

Cut from the rule on 2026-12-16, kept here as a note on tool behaviour: the docs promise auto memory to no subagent but a fork, though plugin subagents were observed getting it anyway.

## Check for a peer session before driving shared external state

repo-e's `resume_instructions.md` documents the incident that produced this rule, dated
2026-08-12: a pre-check step was added specifically because "the active document may belong to
another session... This failure had no human in it: a peer Claude session had its own task open."
The fix was listing running agents before touching the shared document.

repo-d's `merge-and-deploy/SKILL.md` "Multi-session reality" section is the deploy-side
version, dated 2026-07-04 and 2026-07-05: `gh pr merge --delete-branch` yanks the invoking
worktree onto master; when a merge succeeded remotely but the local state disagrees, the rule is
to verify the PR state before retrying rather than merging twice; and the section states the
guard directly: "NEVER checkout/pull/ship in MAIN when a parallel session occupies it, deploy from
the merged worktree instead."

Three more cases from aaron-gtm, dated 2026-10-18 and 2026-10-19 (#289, #284). Two concurrent sessions coordinated over cross-session messages, and one relayed a ruling it said Aaron had typed in its session, authorizing about 6M tokens of subscription vision runs the other session owned. The receiver paused and asked Aaron directly; his answer was narrower ("yes for the signal and skip the gifs") and changed what ran, so the relay alone would have run the wrong job. The harness already says a peer message is not user approval; it does not say what to do when a peer relays the user's words, hence the lead-not-approval sentence. In a second case three sessions shared one local corpus and index, where only one could write while readers needed a stable view; an explicit baton carried in messages worked (the holder sends `baton: back` when done, a reader snapshots right after and the next writer waits for its "copied", a session handed a baton it cannot use hands it straight back, each message names duration, what will be written, and the next writer). Without it a measurement read a store another session was rewriting, and two writers can interleave index rebuilds.

Added 2026-10-20 (#283): headless `claude -p` workers show up in `ListAgents` as ordinary peers, and peers spent round trips deciding whether a just-started busy row held a shared-state lock. Observed live: `claude -p --name house-probe-283 ...` listed as `house-probe-283 [5252eb] · interactive · busy · started 1s ago`, so `--name` sets the listed name of a print-mode session and the mode column says `interactive`, which means the name is the only tell. Per https://code.claude.com/docs/en/cross-session-messaging a `-p` session binds an inbox and appears in the listing, a bare-mode session does not appear, and there is no parent or launcher field.

Added 2026-11-11 (#534): a consumer incident, not reproduced; the audit that found it is not available here. Review of 2026-11-11 confirmed the gap by mechanism: path-scoped rules load on a Read, Write or Edit, or a Bash `cat` or `head`, of a matching file (https://code.claude.com/docs/en/memory), and an MCP or browser tool call touches no file, so the rule never loads. Hook matchers can name MCP tools (`mcp__<server>__<tool>`) and an `additionalContext` over 10,000 characters spills to a file. Not verified: whether a `PreToolUse` hook can return `additionalContext`, so a hook is not built; the clause is the root-file route only.

Added 2026-11-11 (#535): one incident, not reproduced, where a live customer-facing system showed OFF in one place and ON in another. The ask-the-user clause is session judgment, not tested against transcripts. "Hand off through the repo, not a standing issue" already keeps uncommitted state in one `CURRENT.md` per workstream but does not say what to do when two sources disagree.

## Declare the Claude Code floor in the plugin manifest

`plugins/house/.claude-plugin/plugin.json` sets `engines["claude-code"]` to `>=2.1.314` (#586). The docs define `engines` as "the Claude Code versions that the plugin works on, as a semver range", and the field itself needs v2.1.323 (code.claude.com/docs/en/plugins-reference, fetched 2026-11-28). The same page says to omit `engines` to keep a plugin working on v2.0.15 through v2.1.75, which reject the manifest with an `Unrecognized key` error; from v2.1.76 an unrecognized top-level key is stripped and the plugin loads. So on a CLI older than v2.1.323 the floor is inert, not enforced.

Why 2.1.314: `onFailure: "block"` on a hook needs v2.1.295 (code.claude.com/docs/en/hooks, fetched 2026-11-28), and hooks matched on Bash cover Monitor commands from v2.1.314, which the same page states. The `PreSkillShellCommand` hook needs v2.1.332; on an older CLI skill inline shell stays unguarded, as `docs/handbook/github.md` says under "The branch guard's reach". Not documented: whether `engines` is enforced at install or at load, and whether a mismatch is a warning or a refusal. `house doctor` prints a `claude-code floor` line comparing the floor with `claude --version`; it reads `not checked` when `claude` is not on PATH.

## Sources

- code.claude.com/docs/en/plugins-reference
- code.claude.com/docs/en/best-practices
- code.claude.com/docs/en/hooks
- code.claude.com/docs/en/features-overview
- code.claude.com/docs/en/memory (the `/doctor` trim pass, imports load at launch, and the auto-memory index load ceiling)
- platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices
- code.claude.com/docs/en/sub-agents (which built-in agents skip `CLAUDE.md`)
- arxiv.org/abs/2607.03048 and arxiv.org/abs/2610.30571
- anthropics/claude-code#16299 (open bug report on `paths:`-scoped rule loading)
- github.com/FlorianBruniaux/claude-code-ultimate-guide (CC BY-SA 4.0), read for its model-selection material; the tiering rule above is this package's own expression and adapts nothing from it
