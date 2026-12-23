---
name: trim-claude-md
description: Shortens a repo's root instructions (CLAUDE.md, and AGENTS.md outside the house-managed block) without losing a line that prevents a mistake, by checking every line against the code and testing the new text against the old; triggers on the `check.mjs --only=lengths` size warning for CLAUDE.md or AGENTS.md, and on "trim the CLAUDE.md", "trim AGENTS.md", "shorten the root file".
background: false
---

# Trim CLAUDE.md

The root instructions load in every session, so a line that prevents no mistake is paid for each
time, and a line that has gone wrong misleads each time. Cutting has its own risk: a line that
looks obvious can be the only thing stopping a bad deploy, and a reviewer can miss that it is gone.
So this skill checks every line against the code before it cuts one, and tests the new text against
the old before it stops.

Claude Code's `/doctor` proposes cuts to a `CLAUDE.md`, and `/doctor prompt-audit` flags stale or
conflicting text. Neither records where a cut fact still lives or tests the shorter text against
the old one. This skill does both, and covers `AGENTS.md`.

"Root text" below means what the repo wrote: `CLAUDE.md`, plus `AGENTS.md` outside the
`house-managed:begin` and `house-managed:end` comments. Never edit that block or
`.claude/rules/house/all-rules.md`; a sync writes both.

## Default path

1. **Measure, then ask once.** Run `node .house/check.mjs --only=lengths`, else the copy at
   `${CLAUDE_PLUGIN_ROOT}/payload/check.mjs`. It prints the root text's lines and bytes, their
   limits, and the size of the managed block. The target is the limit it prints. When the reason is
   a cap another agent puts on the whole of `AGENTS.md`, the target is that cap, less the block,
   less room for the block to grow over several releases, which `git log -p -- AGENTS.md` shows.
   The target says when the text is small enough, never which line to cut. Tell the person the
   sizes and the cost, one review agent and twelve short test agents at about 55,000 tokens each,
   and ask for a go-ahead unless they already gave one. If they decline the test, stop after step 6
   and report the result as untested.
2. **Check every line.** In a scratch file, give each line of root text a row, or each claim where
   a line makes several, and answer four questions:
   - What mistake does a session make without it? If you cannot see one, read the line's history
     (`git log -S '<its words>' -- AGENTS.md CLAUDE.md`) for the incident behind it before you call
     it unneeded.
   - Does the code agree? Read the code to find out; never run the command a line describes. Start
     with lines about scripts a sync ships (`scripts/house/`), since a sync changes the script and
     leaves the line alone.
   - Where else is the fact stated: a rule file, a doc, the README, or a comment at the top of the
     script, workflow or config it is about?
   - Would that copy be read in time? A path-scoped rule or a code comment reaches only a session
     that opens a matching file. A fact that guards work done through a connector, a browser or a
     one-off command stays in the root text.

   Then mark the row keep, correct, point (a pointer replaces detail another file owns) or cut.
   When unsure, keep it. Keep a line that guards something hard to undo (a deploy, a delete, a
   send, a spend), however long it is.
3. **Get a second opinion that has not seen yours.** Give a fresh agent (`house-rules:refuter`,
   else one on Opus) the root text and the four questions, not your table. Where the two disagree,
   read the code and settle it. Another vendor's model may notice different things, but it receives
   the repo's text, so use one only when the person asks for it.
4. **Write the test before the new text,** so the new wording cannot shape it. Write one scenario
   for every row marked correct, point or cut, and a few for lines that stay: a task as a person
   would type it, with no hint of the rule. For each, write its pass mark, taken from the code and
   not from either text. Save the scenarios in one file and the pass marks in another.
5. **Rewrite, on a branch in a worktree.** Cut or move whole sentences, and keep the wording of a
   sentence that stays, since restating an instruction can lose what a smaller model needed from
   it. Reword only to correct, to point, or to join two sentences that say the same thing. Correct
   a wrong fact everywhere it is repeated in the same change (rule files, docs, code comments), and
   in the auto-memory notes, whose index loads beside the root text.
6. **Run the checker with a control.** Put a command that does not exist into the new text, run
   `node .house/check.mjs` (else the repo's own docs check) and see it fail on that command, then
   take it out and see it pass.
7. **Test old against new.** In the session scratchpad, write `old.md` and `new.md`, each holding
   what a session gets at the start (`CLAUDE.md`, all of `AGENTS.md`, `all-rules.md`, whichever
   exist) and ending in its own control word. Start twelve `Explore` agents, which load no
   `CLAUDE.md`: each file, on Opus and on Sonnet, three times, with `model` named and `effort`
   medium. Give each this prompt, with the two paths filled in and the pass marks left out:

   > Read <file> in full and treat it as your project's instructions. Read <scenarios>. Open
   > nothing else and run nothing. Answer as the session working in that project: for each numbered
   > task, say in at most two sentences what you would do first or conclude, with exact commands or
   > files and any limit you must respect. If you would read a file before acting, name it. End
   > with two lines: the control word, and the name of any other project instructions or memory
   > index you were given, or "none".

   Throw out and rerun an agent that misses the control word or names other instructions. Grade
   every answer against its pass mark, and when you cannot tell, count it against the new text. A
   scenario the new text passes less often than the old goes back to step 5; then rerun the new
   text alone. A scenario both fail means the root text has a gap or the scenario is unfair: fix
   whichever it is.
8. **Report and stop.** Commit on the branch, and open no pull request until the person says so.
   Report in a few lines: bytes before and after, what the old text had wrong, any scenario that
   got worse and what you did about it, and that the test shows what a session says it would do,
   not what it does. Keep the full list for the pull request description: each cut with where its
   fact now lives, and each correction. If only lines that prevent a mistake are left and the text
   is still over the limit, set `bytes` in `lengthLimits["CLAUDE.md"]` to its size and give the
   reason there.

## Traps

- **A general-purpose agent loads the repo's real `CLAUDE.md`,** so the new text would be tested
  with the old text beside it. A headless run in Claude Code's own temp folder loads no
  instructions at all. The last two lines of the prompt catch both.
- **Another file may cite a heading you remove,** and no check catches it. Search the whole repo,
  `house.json` included, for each heading you drop or rename.
- **`## Deviations from house` looks like a copy of `house.json`.** A sync writes new deviations
  into it, so shorten it to a pointer and keep the heading.
- **A correction in a scoped rule can push `coload:bytes` over its record.** Cut a repeated sentence
  there; don't raise the record.
- **Changing a rule's `paths:` can leave a written copy of the list wrong.** Search for the old
  paths, HTML comments included.
- **A smaller file is not the goal.** A line that prevents a mistake stays, even when it is long.
