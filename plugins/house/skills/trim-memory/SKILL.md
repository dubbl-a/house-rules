---
name: trim-memory
description: Shrinks an auto-memory index (MEMORY.md) without losing a fact or making a memory unreachable, by moving whole lines for topics it has checked are closed into an overflow index; triggers on Claude Code's reminder to shorten MEMORY.md, the `check.mjs --only=lengths` memory-index warning, and "trim the memory index".
---

# Trim memory

The auto-memory index loads every session and the harness drops whatever passes its ceiling, so a
long index loses its last entries. Rewording lines to save space is risky in the other direction: a
cue stripped of the words a future prompt would mention never gets its file opened. This skill
runs without a review step, so it never rewords an entry. It adds lines, moves whole lines word for
word, and puts one dated line in a topic file it closes or corrects, so every edit is lossless and
checkable, and it takes a backup first.

## Default path

1. Find the index: the memory directory this session was given, else
   `<config dir>/projects/<project>/memory/MEMORY.md`, where `<project>` is the main checkout's
   path even from a worktree. With no `MEMORY.md`, say so and stop. "The index" below means
   `MEMORY.md` plus `memory-index-overflow.md` when that file exists. Copy both into
   `<memory dir>/.backup/<ISO date and time>/` before any edit, and a topic file too before you
   change it. Never overwrite an existing backup. Nothing under `.backup/` is ever indexed.
2. Read the warn level, `MEMORY_INDEX_WARN_LINES` and `MEMORY_INDEX_WARN_BYTES`, and the cue
   length, `MEMORY_INDEX_MAX_LINE_CHARS`, from `.house/check.mjs`, else
   `${CLAUDE_PLUGIN_ROOT}/payload/check.mjs`.
3. Repair by adding only, at the end of `MEMORY.md` so no existing line moves toward the load
   ceiling. When a line's link is missing or does not resolve and it has one unambiguous target,
   add a corrected line, unless the index already links that target. Add a line for each topic file
   that nothing leads to: not the index, and not a topic file the index leads to. An index may list
   one file that links several others on purpose, so a file reached that way is not missing. A
   `[[name]]` counts as a link; match it to a file by name, reading `-` and `_` as the same.
4. Only while `MEMORY.md` is over the warn level, decide which project entries are closed. The
   `type` in a topic file's frontmatter says whether it is one, else its file name does. On a long
   index the run can pass 200,000 tokens, so where you can start an agent, give one this whole step
   and have it return, for each entry, a verdict, the evidence, and anything step 6 would correct.
   Judge them all in one pass, since stopping at the level brings the warning back within days. Read
   each topic file in full and, before deciding, list two things from it: every issue, pull request,
   branch, job and follow-up it names, and every warning or instruction it gives. Its line may move
   only when both lists are clear. Take them in this order, stop at the first item that fails, and
   record which list kept the entry:
   - **Nothing is left to do.** Look up each item, not only the ones in the title, with
     `gh issue view` or `gh pr view` for each `#<number>`. Each is closed or merged with nothing
     left over, or what it concerns is gone, works differently now, or belongs to a period that has
     ended and will not come round again. The note's own "closed" or "still open" is a claim to
     check, because notes are written while work is live and nobody goes back to them.
   - **No warning lives only here.** For each one that is still true, find where else it is
     written, and check that a session doing that work would have read it there: in the root file,
     a rule file, a comment in the file the work changes, or a message the tool prints in that very
     case, once you have read the code that prints it. A path-scoped rule does not load for work
     done through a connector, a browser or a one-off command. One warning with no such place, or
     one you could not check, keeps the whole entry, however small it looks beside the rest.

   A search that finds nothing is weak evidence, since the thing may have been renamed. Keep
   decisions still in force, seasonal notes that will matter again, and feedback, user and
   reference entries. When in doubt, keep it.
5. For each closed entry, put one line and a blank line under its topic file's frontmatter,
   `> **Closed, checked <date>.** <what closed it, and where each warning in it is now written>`,
   so the next run and a later reader need not find out again. Then move its index line, unchanged,
   into `memory-index-overflow.md` (with its own frontmatter). If no entry qualifies, leave the
   index over the warn level and say so in the report.
6. Correct what you have already read, without looking for more. When the code, or a newer rule or
   decision, contradicts a topic file in a way that would mislead the next session, add
   `> **Corrected <date>.** <what is true now, and the file that says so>` in the same place and
   leave the rest alone. A file that also gets a Closed line carries the correction in that line. If
   the index line is wrong as well, add a corrected line. When you cannot tell which of the two is
   newer, change nothing and name both in the report.
7. Move each index line that a corrected line replaces into the overflow file too, unchanged. Then
   link that file from `MEMORY.md` with one line per subject, each within the cue length. Between
   them the lines name every closed topic in it, in the two or three words a request would use,
   because a topic that no line names is rarely found again. A replaced line needs no name there,
   since its corrected line is in `MEMORY.md`; when the file holds nothing else, one line saying
   what it is will do. The lines that link the overflow file are the only ones a run may rewrite.
8. Self-check before finishing: every line of the backed-up index except the overflow links appears
   unchanged in `MEMORY.md` or the overflow file; `MEMORY.md` links the overflow file whenever it
   exists, and names every closed topic in it; every added link resolves; and each topic file you
   changed is its backup plus one dated line and a blank one. If any check fails, restore the
   backup, delete an overflow file this run created, and report the failure.
9. Report in a few skimmable lines, never a list to approve: lines and bytes before and after,
   "nothing removed or reworded", the backup path, any check that failed, whether the index is
   still over the warn level, the name of each entry moved or corrected, how many entries stayed
   only because a warning in them is written nowhere else (writing those warnings into the repo's
   rules is the lasting fix), and any line still longer than `MEMORY_INDEX_MAX_LINE_CHARS`, left for
   a person to shorten. Then run the checker from step 2 with `--only=lengths`.

## Don't

- Don't reword, shorten, or delete an entry's line; it leaves `MEMORY.md` only, unchanged, into the overflow file.
- Don't delete a topic file, or move one out of the memory directory.
- Don't move a line on its index text or on its topic file's first sentence; the whole file and what it names decide whether the topic is closed.
- Don't ask the person to approve or read a list; the backup and the self-check are the safety.
- Don't raise a ceiling or a threshold to make the warning go away.

Principles (never auto-delete, read content before deciding, keep feedback, user, and reference
entries) credit the memory-prune skill, https://github.com/frankxai/claude-skills-library, MIT.
