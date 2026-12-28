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
   `<config dir>/projects/<project>/memory/MEMORY.md`, where `<project>` is the main checkout's path
   even from a worktree. With no `MEMORY.md`, say so and stop. "The index" below means `MEMORY.md`
   plus `memory-index-overflow.md` when that file exists. Note the time, then do all the reading
   first and all the edits together at the end, because another session may write here meanwhile.
   When you come to edit, leave out an entry if its line now reads differently, or if any topic file
   you read for it was modified after that time, a note behind a hub included: what you decided was
   about the older text, so the entry stays as it is until the next run. Right before the edits, copy
   both files, and each topic file you will change, into `<memory dir>/.backup/<ISO date and time>/`.
   Then edit what each file holds now, never what it held when you first read it, and never rebuild
   one from the backup. Never overwrite an existing backup. Nothing under `.backup/` is ever indexed.
2. Read the warn level, `MEMORY_INDEX_WARN_LINES` and `MEMORY_INDEX_WARN_BYTES`, and the cue length,
   `MEMORY_INDEX_MAX_LINE_CHARS`, from `.house/check.mjs`, else
   `${CLAUDE_PLUGIN_ROOT}/payload/check.mjs`.
3. Repair the index. A `[[name]]` is a link too; match it to a file by name, reading `-` and `_` as
   the same.
   - When a line's link is missing or does not resolve, and it has one unambiguous target that no
     other line links, put a corrected line in its place and move the old line, unchanged, into the
     overflow file, above any `## Kept` list there. The corrected line keeps the old words and
     changes only what is wrong.
   - Add a line, saying when to open it, for each topic file that nothing leads to. Put it at the
     end, so no existing line moves toward the load ceiling. A file is reached when the index links
     it, or when an indexed hub lists it: a note that is mainly a list of links, kept so one index
     line can cover many files. A mention in passing does not count, because nobody looking for the
     topic would open that note.
4. Count `MEMORY.md` with step 3's lines in it. At or under the warn level, go to step 7. Over it,
   decide which project entries are closed, the ones step 3 adds included. The `type` in a topic
   file's frontmatter says whether it is one, else its file name does. On a long index the run can
   pass 200,000 tokens, so where you can start an agent, give one this whole step and have it
   return, for each entry, a verdict, the evidence, and anything step 6 would correct. Judge them
   all in one pass, since stopping at the level brings the warning back within days.

   When the overflow file has a `## Kept` list from an earlier run, start with the entries on it
   whose topic files have not been modified since the time it gives. Check the reason the list
   gives: while it holds, the entry stays and needs no more reading. Read every other project
   entry's topic file in full, one whose reason has ended included. Before deciding, list two things
   from it: every issue, pull request, branch, job and follow-up it names, and every warning or
   instruction it gives. Its line may move only when both lists are clear. Take them in this order,
   stop at the first item that fails, and record what kept the entry:
   - **Nothing is left to do.** Look up each item where the project tracks it, not only the ones in
     the title: `gh api repos/<owner>/<repo>/issues/<number> --jq '.state, .pull_request.merged_at, .body'`
     reads an issue or a pull request, in the repo the note means.
     Each is closed or merged with nothing left over, or what it concerns is gone, works differently
     now, or belongs to a period that has ended and will not come round again. The note's own
     "closed" or "still open" is a claim to check, because notes are written while work is live and
     nobody goes back to them.
   - **No warning lives only here.** For each one that is still true, find where else it is written,
     and check that a session doing that work would have read it there: in the root file, a rule
     file, a comment in the file the work changes, or a message the tool prints in that very case,
     once you have read the code that prints it. A path-scoped rule does not load for work done
     through a connector, a browser or a one-off command, such as copying a file in. One warning
     with no such place, or one you could not check, keeps the whole entry, however small it looks
     beside the rest.

   A search that finds nothing is weak evidence, since the thing may have been renamed. Keep
   decisions still in force, seasonal notes that will matter again, a hub while any note it lists is
   not closed, and feedback, user and reference entries. When in doubt, keep it.
5. For each closed entry, put this line, then a blank line, at the top of its topic file's body, so
   the next run and a later reader need not find out again:
   `> **Closed, checked <date>.** <what closed it, and where each warning in it is now written>`.
   Then move its index line, unchanged, into the overflow file, which has frontmatter of its own
   with `type: reference`. At the end of that file, under `## Kept, checked <ISO date and time>` with
   the time you noted in step 1, name each project entry that stays and the open item or warning that
   keeps it, a hub standing for the notes it lists. List an entry you left out in step 1 as not
   judged, so the next run reads it in full. This list replaces any earlier one, and a reason that
   still holds carries over. If no entry qualifies, leave the index over the warn level and say so in
   the report.
6. Correct what you have already read, without looking for more. When the code, or a newer rule or
   decision, contradicts a topic file in a way that would mislead the next session, add
   `> **Corrected <date>.** <what is true now, and the file that says so>` in the same place and
   leave the rest alone. When its index line is wrong as well, replace the line as in step 3. A
   closed entry needs neither: its Closed line carries the correction, and its index line only
   moves. When you cannot tell which of the two is newer, change nothing and name both in the
   report.
7. When the overflow file exists, link it from the top of `MEMORY.md`'s entries, where a line always
   loads. Use as few lines as will name every closed topic in it, each within the cue length and
   with related topics together. Name a topic in the two or three words a request would use, because
   a topic that no line names is rarely found again. A replaced line needs no name there, since its
   corrected line is in `MEMORY.md`; when no topic in the file is closed, one line saying what it is
   will do. These lines and the Kept list are the only ones a run may rewrite.
8. Self-check before finishing: every line of the backed-up index, those lines and that list aside,
   appears unchanged in `MEMORY.md` or the overflow file; `MEMORY.md` links the overflow file
   whenever it exists, and names every closed topic in it; every link in a line this run wrote
   resolves; and each topic file you changed is its backup plus one dated line and a blank one. A
   difference another session made is not a failure: keep it. If a check fails, undo this run's own
   changes, leave anything another session wrote, and report the failure.
9. Report in a few skimmable lines, never a list to approve: lines and bytes of `MEMORY.md` before
   and after, "no line lost or reworded", the backup path, any check that failed, whether the index
   is still over the warn level, the name of each entry moved, corrected or left out, how many stayed
   only because a warning in them is not written where that work would load it (the Kept list names
   those warnings, and writing them into the repo's rules is the lasting fix), and any line still
   longer than `MEMORY_INDEX_MAX_LINE_CHARS`, left for a person to shorten. Then run the checker
   from step 2 with `--only=lengths`.

## Don't

- Don't reword, shorten, or delete an entry's line; it leaves `MEMORY.md` only, unchanged, into the overflow file.
- Don't delete a topic file, or move one out of the memory directory.
- Don't move a line on its index text or on its topic file's first sentence; the whole file and what it names decide whether the topic is closed.
- Don't ask the person to approve or read a list; the backup and the self-check are the safety.
- Don't raise a ceiling or a threshold to make the warning go away.

Principles (never auto-delete, read content before deciding, keep feedback, user, and reference
entries) credit the memory-prune skill, https://github.com/frankxai/claude-skills-library, MIT.
