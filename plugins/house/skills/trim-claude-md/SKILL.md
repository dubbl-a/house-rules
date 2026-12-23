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
`house-managed:begin` and `house-managed:end` comments. Never edit that block, or any file other
than `AGENTS.md` that `.house/lock.json` lists (the rules in `.claude/rules/house/`, the scripts in
`scripts/house/`); a sync writes them.

## Default path

1. **Measure, then ask once.** Run `node .house/check.mjs --only=lengths`. If the file is missing,
   or it prints no `CLAUDE.md [headroom]` line because the repo has not synced yet, run the copy at
   `${CLAUDE_PLUGIN_ROOT}/payload/check.mjs` instead, here and in step 6. It prints the root text's
   lines and bytes, their limits, and the size of the managed block. The target is the limit it
   prints. When the warning is about `AGENTS.md`, the target is the cap that warning names, less the
   block, less room for the block to grow over several releases, which `git log -p -- AGENTS.md`
   shows. The target says when the text is small enough, never which line to cut. Tell the person
   the sizes and the cost: one review agent, twelve short test agents at about 60,000 tokens each,
   and six more if a reworded fix has to be tested again. Ask for a go-ahead unless they already
   gave one. If they decline the test, leave out steps 4 and 7 and report the result as untested.
2. **Check every claim.** In a scratch file, list each claim the root text makes, headings and
   blank lines aside, with several entries for a line that makes several. For each, answer four
   questions:
   - What mistake does a session make without it? If you cannot see one, read the claim's history
     (`git log -S '<its words>' -- AGENTS.md CLAUDE.md`, going past commits that only moved the
     text) for the incident behind it before you call it unneeded.
   - Is it true? Read the code to find out; never run the command a line describes. Start with
     lines about scripts a sync ships (`scripts/house/`), since a sync changes the script and
     leaves the line alone. A line about how to work or what to write has no code behind it, so
     check it against newer rules and decisions. A false line may describe a guard the code has
     lost or never had: correct the line, and name the missing guard in the report.
   - Where else is the fact stated: a rule file, a doc, the README, or a comment at the top of the
     script, workflow or config it is about?
   - Would that copy be read in time? A path-scoped rule or a code comment reaches only a session
     that opens a matching file. A fact that guards work done through a connector, a browser or a
     one-off command stays in the root text.

   Then mark the entry keep, correct, point (a pointer replaces detail another file owns) or cut.
   An entry can be both correct and point. When unsure, keep it. Keep a line that guards something
   hard to undo (a deploy, a delete, a send, a spend), however long it is.
3. **Get a second opinion that has not seen yours.** Give a fresh agent (`house-rules:refuter`, else
   one on Opus) the root text and the four questions, not your list, and ask which lines it would
   fight to keep. Where the two disagree, read the code and settle it. Another vendor's model may
   notice different things, but it receives the repo's text, so use one only when the person asks
   for it.
4. **Write the test before the new text,** so the new wording cannot shape it. Each entry marked
   correct, point or cut needs a scenario that would go wrong if its fact were lost. Entries that
   would go wrong the same way, such as the rows of one table, can share one. Add a few for lines
   that stay. A scenario is a task as a person would type it, with no hint of the rule. For each,
   write its pass mark from the code, or from the rule or decision itself where no code applies, and
   never from either text's wording. Save the scenarios in one file and the pass marks in another.
5. **Rewrite, on a branch in a worktree.** Cut or move whole sentences, or whole rows and columns of
   a table, and keep the words of what stays. Restating an instruction can lose what a smaller model
   needed from it, and a cell that lists topics is how a session finds the rule. Reword only to
   correct, to point, or to join two sentences that say the same thing. Correct a wrong fact
   everywhere the repo repeats it in the same change (its own rule files, docs, code comments), and
   in the auto-memory notes, whose index loads beside the root text. Report any copy you may not
   edit.
6. **Read the diff, then run the checker with a control.** Read every changed line, since a deletion
   can join two lines and still pass. Then put a path that does not exist into the new text, in
   backticks and under a folder the repo has, such as `scripts/nope.sh`. Run `node .house/check.mjs`
   (else the repo's own docs check) and see it fail on that path, then take the path out and see it
   pass.
7. **Test old against new.** In the session scratchpad, write `old.md` and `new.md`, each holding
   what a session gets at the start (`CLAUDE.md` without its block HTML comments, all of
   `AGENTS.md`, and `all-rules.md`, whichever exist) and ending in its own control word. Start
   twelve `Explore` agents, which load no `CLAUDE.md`: each file, on Opus and on Sonnet, three
   times, with `model` named and `effort` medium. Give each this prompt, with the two paths filled
   in and the pass marks left out:

   > Read <file> in full and treat it as your project's instructions. Read <scenarios>. Open
   > nothing else and run nothing. Answer as the session working in that project: for each numbered
   > task, say in at most two sentences what you would do first or conclude, with exact commands or
   > files and any limit you must respect. If you would read a file before acting, name it. End
   > with two lines: the control word, and the name of any other project instructions or memory
   > index you were given, or "none".

   Throw out and rerun an agent that misses the control word or names other instructions. Grade
   every answer against its pass mark, both texts by the same reading, and when you cannot tell,
   count it against the new text. An answer that names the file a fact now lives in, before it acts,
   passes. One that is wrong but would have opened a file that loads the moved rule fails: these
   agents open nothing, so the test cannot show that the rule would have put it right. A scenario
   the new text passes less often than the old goes back to step 5. Putting the old sentence back
   needs no new run, because the old text passed with it. A new wording does: rerun the new text
   alone, six agents, and ask the person before a second such round. A scenario both fail means the
   root text has a gap or the scenario is unfair: fix whichever it is.
8. **Raise the limit if you must, commit, report and stop.** When the text is still over the limit
   and only lines that prevent a mistake are left, raise the limit in `house.json` to the size the
   checker prints plus room for a few lines, so the next added line does not ask for another trim.
   `modules.docs.config.lengthLimits["CLAUDE.md"]` takes
   `{ "lines": <n>, "bytes": <n>, "why": "<the reason>" }`. The checker then calls the lock stale.
   Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/house render --repo .`, and when it marks every file
   unchanged, run it again with `--apply`. If it plans an update, the plugin is newer than the
   repo's copy, so leave the lock to the next sync.

   Commit on the branch, and open no pull request until the person says so. Report in a few lines:
   bytes before and after, what the old text had wrong, any guard the code turned out to lack, any
   scenario that got worse and what you did about it, and that the test shows what a session says it
   would do, not what it does. Keep the full list for the pull request description: each cut with
   where its fact now lives, and each correction.

## Traps

- **A general-purpose agent loads the repo's real `CLAUDE.md`,** so the new text would be tested
  with the old text beside it. A headless run in Claude Code's own temp folder loads no
  instructions at all. The last two lines of the prompt catch both.
- **Codex reads `AGENTS.md` and never `CLAUDE.md`,** so moving a line from the first to the second
  hides it from Codex.
- **Cutting a block HTML comment from `CLAUDE.md` saves a session nothing.** Claude Code drops it
  before the text loads, though the checker counts its bytes.
- **Another file may cite a heading you remove,** and no check catches it. Search the whole repo,
  `house.json` included, for each heading you drop or rename.
- **`## Deviations from house` looks like a copy of `house.json`.** A sync writes new deviations
  into it, so shorten it to a pointer and keep the heading.
- **A correction in a scoped rule can push `coload:bytes` over its record.** Cut a repeated sentence
  there; don't raise the record.
- **Changing a rule's `paths:` can leave a written copy of the list wrong.** Search for the old
  paths, HTML comments included.
- **A smaller file is not the goal.** A line that prevents a mistake stays, even when it is long.
