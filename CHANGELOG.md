# Changelog

All notable changes to this package. Format: Keep a Changelog. Versioning: semver in `plugins/house/.claude-plugin/plugin.json` only.

Issue and PR numbers in sections below 0.5.0 refer to this package's predecessor repository and do not resolve here.

## [Unreleased]

### Added

- **`house cost --workflow-estimate <agents>` prints the estimated total tokens too (#873).** A second line gives the total tokens (input, output, cache writes and cache reads) from the same 30-day per-agent history the dollars use, and the mean per agent. With 50 past workflow agents or more but no token usage recorded it says there is no token estimate instead of printing zero, and below 50 its refusal line now reads "No dollar or token estimate". The dollar line is unchanged. It reaches adopters with the plugin update.

- **A test fails an agent or skill frontmatter value that would break YAML (#868).** `tests/orchestration.test.mjs` checks every file under `plugins/house/agents/` and every `plugins/house/skills/*/SKILL.md`: a single-line unquoted value may not contain ": " or " #", end with ":", or start with a YAML indicator, `#` or `,`, and a quoted value must be one closed string. It is a narrow check, not a YAML parse, since the repo has no parser, and it does not cover multi-line plain scalars or flow collections inside values. A description holding `implementation: any` once passed the whole gate. It is a repo test and changes nothing for adopters.

- **`cleanup-worktree.sh` takes extra rebuildable folders from a `worktreeRebuildableFolders` slot (#861).** A repo whose second build writes to its own folder, such as `dist-<name>/`, lists each exact name under `modules.github.config.worktreeRebuildableFolders` in `house.json`, and the script then deletes it with the worktree like `dist` instead of refusing with exit 3. Names are matched like the built-in ones, against an ignored folder or file's last path segment, with no globs; the list is read from the main checkout, a malformed entry adds nothing and prints one stderr line, and every other ignored entry is refused as before. The exit-3 refusal now points at the slot. It reaches adopters on their next sync.

### Changed

- **Deep research shows tokens and asks separately before a run above a capped deep run, and the fork refuses one without confirmation (#873).** A user could approve "all claims" from an ask that showed agents and dollars but no tokens and not the fork's own upper bound, and a batch of such runs was priced one at a time. `run-deep-research` now states agents, tokens and dollars for every option, gives an all-claims option both its expected and upper-bound figures, totals runs proposed together, never marks an above-line option "(Recommended)", and asks for the token total in its own message before launch. The line is the upper bound of a deep run at its default verify cap, read from the fork's own deep preset. The fork returns an error before starting any agent when a run's upper bound is above the line and `args.confirmedMaxAgents` is missing or smaller, and the message says how to proceed; a capped light, standard or deep run is unaffected, and no budget or preset changed. It does not see sibling runs, so batch totals stay the skill's job. A session reinstalls the fork with `node scripts/house/check-deep-research-upstream.mjs --install` to get the check (`house doctor` reports a stale fork); the skill text and the vendored checker reach adopters on their next `/house-rules:sync`.

- **Wrap-up says its clipboard write is wanted even where a general preference says otherwise (#858).** A session skipped putting the `/rename` line on the clipboard because a general note said not to write the clipboard. The step in `plugins/house/skills/wrap-up/SKILL.md` now says that such a preference does not cover this write: the step asks for it, and nothing else is copied after it. It reaches adopters with the plugin update.

- **The session briefs the builder before its first edit on anything past a quick, targeted fix (#863).** The orchestration defaults now give the reason (building fills the context the session coordinates with), the trigger (before the first edit, and a file written through Bash is an edit), and the rule for rework: a confirmed must-fix past a quick, targeted fix goes back to a builder as a new brief, so the fix is tested and reviewed like the build; a quick, targeted fix stays with the session. The builder's description now says to use it proactively, and "Subagents commit" became "a builder commits when its brief says so". The text grew by 73 words, recorded as a raise in `scripts/shipped-words.json`. It reaches adopters with the plugin update; no vendored rule file changes.

### Fixed

- **The deploy guard waits for a fresh merge to register before refusing (#859).** `assertPrProvenance` asked GitHub which pull request a commit belongs to and refused within seconds of a squash merge, before GitHub had linked them. When the answer holds no merged pull request it now asks again, six more times five seconds apart (about 30 seconds), and the refusal says a fresh merge can take a moment to register and how long it waited. A failed lookup still refuses at once, and an answer that stays empty still refuses. The change reaches adopters through the deployment module's `deploy-guards.mjs`, on their next `/house-rules:sync`.

## [0.28.2] - 2026-12-17

A patch release under ADR 0012: a warning in the `house disable` and `house uninstall` plans (#794), the wrap-up "To continue" section (#843) and the guard's reason text for a computed `cd` (#793), and rule text that changed in substance: five instructions that 0.28.0 cut are back and one rewind sentence is corrected, while about 540 words of introductions and anchor wording came out with no instruction changed. No rule heading is renamed and nothing the branch guard denies changed, so nothing here is the breaking class (ADR 0011). It also records the Claude Code 2.1.352 survey, which asks for no change to the package (`docs/handbook/sources/harness-survey.md`, "Addendum, 2026-12-17: Claude Code 2.1.352"). Upgrading from 0.28.1: update the plugin as before; `/house-rules:sync` rewrites every vendored rule file with the text above, so read that diff before merging it, and the guard hook and the `house` CLI come with the plugin update.

### Added

- **`house disable` and `house uninstall` plans warn when a tracked file still references a script they remove (#794).** Under "What stops", one line per removed `scripts/house/` script gives the count and the first three referencing files (by path, or by an extensioned basename such as `is-main.mjs`), so a repo whose own scripts import `scripts/house/is-main.mjs` sees it before `--apply`. It is a warning only and changes nothing `--apply` removes; where `git grep` cannot run, the plan says the search did not run.

### Changed

- **Wrap-up on the continuing path ends its report with a "To continue" section (#843).** It gives when the next step can run, the command that starts a fresh session in the kept worktree, a paste-ready start prompt that points at the handoff, and the owner's word that finishes the work; the rename block stays last. The merge path and the read-only stop skip it.
- **The rule files lost about 250 words of introductions and repeated anchor wording, with no instruction changed.** The shorter header comment, the shorter pointer to the handbook, and one shared `## Don't` anchor line in twelve rule files, plus two trimmed sentences in the orchestration defaults. The docs anchoring rule regained one sentence it lost in 0.28.0: check a claim against the code before you anchor it.

- **Five instructions that 0.28.0 cut are back and one rewind sentence is corrected, so the substance changed.** Restored: list a never-connect project server in `disabledMcpjsonServers`; a scheduled run lets a lane that does not depend on a failed lane still run; prove no visual change with a computed-style diff and query the upstream; make the real case a review surfaced the acceptance test of its fix; and never run a headless worker in bare mode under a subscription login. The rewind rule now says a rewind reverts only files Claude edited with its file tools.

- **The rule files lost another 287 words of introductions and enforcement descriptions, with no instruction changed.** Contents summaries and "each rule names what enforces it" sentences came out of file introductions, the security coverage-map sentence is shorter in both security files, and a dozen `Anchor:` lines and the retrieval "package ships no" notes are shorter while still naming the check, what it tests, and its scope.

### Fixed

- **The branch guard names the computed target when a commit or push follows `cd $VAR` (#793).** It refused with "Refusing to commit on '<branch>'" for the working directory's repo; it now gives the same "computed git target" refusal as `git -C $VAR`, and nothing it allowed or denied before changes.

## [0.28.1] - 2026-12-16

A patch release under ADR 0012: skill prose and the survey record, with no rule heading renamed, no rule text changed, and nothing the branch guard denies changed, so nothing here is the breaking class (ADR 0011). It carries the wrap-up change below (#838) and records the Claude Code 2.1.349 survey, which asks for no change: no entry makes a rule false or leaves a session doing ordinary work wrong (`docs/handbook/sources/harness-survey.md`, "Addendum, 2026-12-16: Claude Code 2.1.349"). Upgrading from 0.28.0: update the plugin as before; `/house-rules:sync` changes only the version in `house.json` and in each vendored file's managed header.

### Changed

- **Wrap-up sorts a session's lessons by a bar for new rule text and asks nothing about them (ADR 0025).** The substance changed: lessons no longer wait for the owner's yes, ask whether to hold a merge, or wait again for revise-docs to show the edit. A correction, or an entry an on-demand doc already covering the topic needs, is committed in the session's pull request and merges with it. A new or changed instruction in a rule, a skill or the root file is written only when it clears the new "Earn the text first" bar in `/house-rules:revise-docs` (seen going wrong in this session, likely to recur, said nowhere already, and with no cheaper home such as a check or an on-demand doc), folded into the rule or skill that covers it. A correction or guidance for a vendored house rule, or for text the repo ships to other repos, is filed as an issue in the owning repo instead. A new section of revise-docs, "Upstream or local", says which: a lesson or defect goes to `dubbl-a/house-rules` when it is about something house ships and would hold in any adopter, stays local when it holds only because of the repo's own code, stack, vendors, data or owner (a repo-specific exception to a house rule is a `house.json` deviation), and splits when it is both. Because wrap-up now files upstream issues without asking and that repo is public, the issue is written in general terms and names none of the adopter's scripts, commands, data, vendors or purpose. The rest is skipped and named in one line of the report. revise-docs uses the same bar, routes a learning nothing covers to the archive rather than a new rule file unless the owner asks, and counts a wrap-up as told to just make the edit. Update the plugin to take both skills.

## [0.28.0] - 2026-12-16

A minor release under ADR 0012, because seven rule names are gone and five changed, which counts as the breaking class (ADR 0011); no adopter in the preflight set quotes an old name. The rule text is about a fifth shorter than in 0.27.0, 30,046 words to 24,456, and 143 rules are now 136. Claude Code setup detail and the `/deep-research` procedure moved out of the rules into two skills, so they load only when needed. Nothing the branch guard denies changes, and no check is added or loosened. Upgrading from 0.27.0: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`; a session already open keeps the old text until it restarts.

### Added

- **A skill, `house-rules:configure-claude-code`, holds the traps in Claude Code's own setup (ADR 0024).** It is about 500 words and holds only what fails without a message or what the official docs leave out: hooks, permissions, MCP servers, model and effort variables, resuming a killed workflow, and which skills Claude may start by itself. The rules say when to load it, and bootstrap loads it before a checklist step that changes Claude Code settings and offers the starter permission settings at the end of setup.

### Changed

- **The three `claude-code` rule files say how to work and no longer how Claude Code is set up (ADR 0024).** The substance moved: setup detail went to the new skill, and what the official docs already say is gone. With the other trims in this release they go from 6,252 words to 3,805. No rule is removed or renamed. A repo without the plugin reads the skill on GitHub, at the path the rules give.

- **Breaking (ADR 0011): five merges take the rule set from 143 rules to 136 (ADR 0023).** Every instruction stays; what the merged rules said twice is gone. Seven rule names are gone and five changed. A repo of yours that quotes an old name should use the new one:
  - docs, "Anchor every claim to a grep-able token", "Run the docs gate before pushing and in the build" and "Don't document a command that does not exist" are now "Anchor every claim to a grep-able token, name only commands that exist, and run the docs gate before pushing and in the build".
  - docs, "State a rule as imperative, why, anchor, receipts" and "Move dates, names, and measured numbers out of rule prose" are now "State a rule as imperative, why, anchor, receipts, and keep dates, names, and measured numbers out of it".
  - docs, "Keep files under budget, and raise a ceiling only with a written reason", "Cut, don't append, and trim on a fixed cadence" and "Split a file only when splitting narrows what loads" are now "Keep files under budget: cut instead of appending, trim on a fixed cadence, split only to narrow what loads, and raise a ceiling only with a written reason".
  - docs "Give every rule file a paths list whose first segment resolves" moved into claude-code's "Give a domain rule a paths list, and never leave a rule file unscoped", now "Give a domain rule a paths list that resolves, and never leave a rule file unscoped".
  - github, "Classify a merged branch by its PR state, not by merge detection" and "Never delete the branch from the worktree being merged" are now "Classify a merged branch by its PR state, and never delete it from its own worktree".
- **Six rules are shorter, and two closing lists are cut to the one line each that added something.** The substance changed: some secondary instructions are removed, and no rule is removed or renamed (ADR 0022). The six are Anchor every claim to a grep-able token, Prove a check can fail before trusting that it passed, Verify the served artifact, Make every waiver print its reason, Migrate before deploying, and Ship every gate with a positive control and a negative control. In earlier tests Opus 5.5 and Sonnet 5.5 passed one task for each with no rules loaded, 15 runs of 15 (two of the six after their graders were corrected). Fable was not tested. The `## Don't` lists of `deployment.md` and `database.md` repeated the rules above them.
- **Rules no longer explain what Claude Code or a hosted reviewer already does, where a session would act the same without it.** The instructions did not change. About 40 such notes left nine rule files, and any the handbook did not already hold is now in the rule's handbook section.
- **Each rule file names its handbook chapter once, and the `Receipts:` line under every rule is gone.** One instruction gained an option: the docs rule on how to write a rule still says to cite each receipt by its quoted heading, and now allows naming the archive file once when it holds the evidence for every rule under that rule's own heading. The 143 lines removed were about 8% of the rule text, and each only repeated its rule's heading. A repo's own rules can keep their `Receipts:` lines, and the drift check still resolves the links in them.
- **The `/deep-research` procedure is a skill, `house-rules:run-deep-research`, and no longer loads with the sessions rule or at session start.** The instructions moved and none was dropped: which fork to run, its checker's verdicts, the depth and verify settings, the checks after a run, and when an extension costs a whole new run. The rule and the session-start text still say never to run the bundled workflow by name, and to launch only once the user has chosen the depth and verify setting. Where the plugin is not installed, the rule points at the skill's file in this repo.
- **Long notes on how Claude Code and GitHub behave are cut to what a session acts on, in fourteen rules.** The instructions did not change. Most were `Anchor:` lines, the longest of them 175 words; others held version histories, such as which release first read a `REVIEW.md`. Each changed line is kept in full in the rule's handbook section.
- **Thirty-two sentences and clauses that changed nothing a session does are gone from ten rule files.** The instructions did not change. They were pointers saying which other file holds a related rule, second reasons after one that was enough, and repeats of a nearby line. The always-loaded rules list already names every rule by file. Three of the cuts were notes on tool behaviour, now in the handbook. Three phrases shortened in the change above are also made exact again.
- **The deploy-guard rule states its two edge cases once, and the settings and branch-policy rules lose three notes.** The guard still runs its pull request check unless the remote requires one, and still refuses a tip with no check runs unless its merged pull request passed on the same tree. `plugins/house/modules/deployment/files/deploy-guards.mjs` is unchanged and explains both in its header. Each shortened line is kept in full in the handbook.
- **The session-start text no longer repeats what the same session already loads.** The instructions did not change. The table of what each pinned agent is for is gone, since Claude Code shows each agent's own description in every session; the text still names each agent and its model. A one-line summary of the loop between agents and a note for maintainers are gone too.
- **Six closing `## Don't` lists lose the lines that repeat a rule in the same file.** The instructions did not change. The six are `claude-code.md`, `docs.md`, `evals.md`, `llm-output.md`, `retrieval.md` and `testing.md`. The security, GitHub, data-pipeline and sessions lists are as they were.

### Fixed

- **The session-start text names the command that prices a workflow.** It said to state "the same estimate" after the sentence that defined it had moved to a skill; it now says `house cost --workflow-estimate <agents>`.
- **The hooks rule says the harness reads any failing exit code but 2 as no objection by default.** "Any exit code but 2" also took in a hook that exits 0 and denies in its output, which does block.
- **The docs rule on writing a rule says its shape check covers only the house rule files (#832).** It read as if the check also covered rule files a repo writes itself, which nothing but review does.
- **Rules no longer name test files, evals and scripts that only this package or one repo has.** The `Anchor:` lines concerned now describe the check each repo supplies, or say that nothing checks the rule.

## [0.27.0] - 2026-12-15

A minor release under ADR 0012, because render now refuses a repo it accepted before: one that keeps its own file at `.claude/rules/house/all-rules.md`, which counts as the breaking class (ADR 0011) the way a newly failing check did in 0.24.0. The refusal names `"rulesList": false` as the way out, and no adopter in the preflight set has such a file. The release carries two changes to adopters: the always-loaded list of rule headings (ADR 0021), and where a strict instruction belongs, adapting two lines of the claude-code rule to Claude Code 2.1.348. No heading is renamed and nothing the branch guard denies changes. Upgrading from 0.26.1: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`; a session already open loads the list only once it restarts.

### Added

- **Render writes `.claude/rules/house/all-rules.md`, a list of every rendered rule's headings that loads in every session (ADR 0021, #810).** The substance moved: the file has no `paths:`, so Claude Code loads it at launch, and it names each house rule by its heading, grouped under a `###` line per rule file, with the full text left where it was. A path-scoped rule loads only once a matching file is read or written; on #810, rules alone passed 20 of 50 sessions on Opus 5.5 and 14 on Sonnet 5.5, and rules plus this list 41 and 40 (five rules, headless). The list is managed like a vendored rule (locked as `kind: "rules-list"`, tamper-checked, removed by `disable` and `uninstall`, swept when no rule remains) and stays out of `.house/INDEX.md`, the `AGENTS.md` block and every rule count. The checker exempts it from the `paths:` check, anchors, shape, length limits and the co-load sums only where the lock records it so; a hand-written rule with no `paths:`, or over a length limit, still fails. A repo that already has its own file at that path is refused with a message naming it as the repo's and `"rulesList": false` as a way out. The coload family prints its size as an info line instead of counting it, since counting it would put five of the six preflight adopters over their 400-line ceiling. In the adopters it is 104 to 155 lines (6.1 to 8.8 KB), and each one's check stayed at zero findings. A new `house.json` key, `"rulesList": false`, turns it off; the schema and the manifest family take only a boolean. Rule text moved by one clause each in the docs rule "Give every rule file a paths list whose first segment resolves" and the claude-code rule "Give a domain rule a paths list, and never leave a rule file unscoped", which now name the list as their one exception; no heading moved and no line was added. Run `house render --apply` to take the list and the vendored checker.
- **The memory rule says to put an instruction Claude must follow in a `CLAUDE.md` or a rule file, not in the auto-memory index (Claude Code 2.1.348).** The substance moved by one sentence on an existing line of "Keep the auto-memory index to hooks, and hold it under its cap" and a few words in "Put only what Claude would get wrong without it in the root file", which now sends feedback to memory only when it is not a strict rule; the rule file's line count is unchanged. From 2.1.348 `MEMORY.md` is no longer presented to Claude as instructions it must follow exactly, and the changelog says to put strict rules in `CLAUDE.md`. A preference, or a correction that is not a strict rule, still belongs in memory; check yours for a strict rule that lives nowhere else. The security handbook also notes that a Linux run with the subprocess scrub on needs `gh` 2.104 or later, and `docs/handbook/sources/harness-survey.md` records the 2.1.348 triage. Run `house render --apply` to take the vendored copy.

## [0.26.1] - 2026-12-15

A patch release under ADR 0012: rule prose moves by one sentence, adapting to Claude Code 2.1.347 (`/eval-builder`), and by words on one Anchor line (#720), with no heading renamed and nothing the branch guard denies changed. It also carries the wrap-up skill's session-naming step, the checker's `--coload-for=<path>` report (#773), two additions to the docs handbook on splitting rule files (#772, #776), a security handbook section naming official plugins to use alongside the package, and a repo-only gate for the prune scripts (#783). One fix changes what a shipped script does: `cleanup-worktree.sh` now refuses on a gitignored file that exists nowhere else, where it used to warn and delete it (#789); that is not in the breaking class, since it is neither the branch guard nor a layout change. Upgrading from 0.26.0: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`.

### Added

- **The sessions rule says to test a root `REVIEW.md` change with `/eval-builder` before merging it (Claude Code 2.1.347).** The substance moved by one sentence on an existing line of "Run adversarial review in a fresh subagent with a named lens", so the rule file's line count is unchanged. Claude Code 2.1.347 added `/eval-builder`, a public beta that runs `/code-review` on past pull requests that brought in a bug you later fixed and shows which bugs the review catches; it needs a Claude subscription and telemetry left on. The handbook's Claude Code chapter quotes the changelog line and the command's page, and `docs/handbook/sources/harness-survey.md` records the 2.1.347 triage. Run `house render --apply` to take the vendored copy.
- **The wrap-up skill ends by naming the session and putting the rename command on the clipboard.** The substance moved: step 10 is now "Verify, report, and name the session". After the report, on the full path only, the skill proposes a short name that fits the work the session did, since a session keeps the name of its first prompt and the resume list shows that name. It prints `/rename <name>` alone in a fenced block and copies the same text with `pbcopy`, `wl-copy`, `xclip -selection clipboard` or `clip.exe`, as its last action, because a clipboard write replaces what the owner had copied; Claude cannot run `/rename` itself, so the owner pastes it. With no clipboard tool, or a failed write, the fenced block stands. The read-only one-line stop skips it.
- **The docs handbook says where a split rule family lives and what its files are called (#776).** No rule text moved and nothing is checked; the guidance is in the handbook chapter under "Split a file only when splitting narrows what loads". A family (a core and its siblings) lives in a folder named for its domain, the core is `<domain>-core.md`, a domain with one rule file stays flat, and the root file's rules table gives a family one row. Two live checks back it, in `research/rule-organization/2026-12-14.md`: Claude sees a loaded rule's full path, and a move cannot loosen a length ceiling, though a per-file `ratchet` entry must be re-keyed and a `lengthLimits` key of `.claude/rules/*.md` does not reach a subfolder. Adopters migrate a family at a time, on their own issues.
- **The docs handbook says what a rule split must keep (#772).** No rule text moved; the addition is in the handbook chapter only, under "Split a file only when splitting narrows what loads". Seven adopter rule splits each came back from a refuter with the same four kinds of defect, so the chapter now lists five habits: keep the directory globs on the core and state each invariant inline, grep a directive's identifiers across the old globs before scoping it to named files, never widen a claim made of named scripts, read a rule against each file it newly loads on, and have the reviewer run its own sweep. The checker cannot see a rule that stopped loading where it guides, so no gate is added.
- **The checker's `--coload-for=<path>` prints the rules that load on one path (#773).** The substance moved: `node .house/check.mjs --coload-for=<path>` lists each rule whose `paths:` match that repo-relative path with its line count, and the summed lines against the co-load ceiling, using the co-load family's own matcher; `--json` prints the same as data. It runs no family, so a normal run reports and exits as before; a missing path or one outside the repo exits 2. Open on #773: a diff of the mapping between two refs, and why some tracked files appear in no set. Run `house render --apply` to take the vendored checker.
- **The sessions rule's handoff Anchor names all three handoff locations (#720).** Rule text moved by words on one existing line: the Anchor now says the SessionStart pointer names open pull requests and issue comments carrying a `## Handoff` heading, and live `CURRENT.md` files, which is what `plugins/house/hooks/handoff-pointer.mjs` has done since 0.26.0. The line count is unchanged.
- **The prune scripts' fixtures run in `npm test` (#783).** Repo-only: `tests/prune-scripts.test.mjs` runs `prune-apply.mjs`, `prune-list.mjs` and `prune-compare.mjs` under `research/test-reduction/scripts/` as subprocesses on a throwaway copy of their fixtures, so a change that deletes an unlisted test, or touches a file on a refusing run, fails the gate.
- **The security handbook names three official plugins to use alongside the package.** No rule text moved and nothing is checked. `security-guidance` (code-level review on every edit, turn, commit and push; it never blocks and costs a model review each turn), `claude-code-setup` (its automation recommender, at adoption) and `claude-md-management` (its improver audit only; its `/revise-claude-md` command appends to `CLAUDE.md`, against the docs rule) are recommended at adoption without a trial first, by the owner's decision, with what breaks filed upstream as it surfaces. `commit-commands` and `hookify` are named as not recommended, with the reason for each.

### Fixed

- **`cleanup-worktree.sh` refuses when a worktree holds an ignored file that exists nowhere else (#789).** It used to print a warning and then remove the worktree, which deleted a gitignored `RESUME.md`, `CURRENT.md` or drafts folder with it. It now exits 3 with nothing removed, under `--dry-run` too, and lists each entry. Rebuildable output (`node_modules`, `dist`, `out`, `.astro`, `.wrangler`, `.vercel`, `__pycache__`, `.DS_Store`), a symlink, an empty directory, and a file byte-identical to the main checkout's copy (a `.env`) do not count. It also refuses when git cannot list the ignored files. The new `--delete-ignored` proceeds and prints what it deletes; the wrap-up skill asks the owner before passing it. Run `house render --apply` to take the script.
- **`--coload-for` reads a path the way it was meant (#773).** A trailing slash is ignored, an absolute path given through a symlinked parent is accepted, and a directory or `.` is refused with a message where it used to report 0 lines, since co-load is per file. A normal checker run is unchanged. Run `house render --apply` to take the vendored checker.

## [0.26.0] - 2026-12-14

A minor release under ADR 0012, because three changes are in the breaking class (ADR 0011): `antigravity` is removed from the `targets` values the schema accepts, so a `house.json` that lists it now fails; two headings leave the `claude-code-sessions` rule (#752); and the drift family reports a `paths:` list that expands past Claude Code's pattern budget or holds an unclosed `[` (#729). No adopter in the preflight set lists the removed target or holds such a glob. It also carries the rule trims that bring adopters' co-load sets down (#752, #754, #771), the recommended-packages catalogue and its `house doctor` lines (#711), the handoff pointer's `CURRENT.md` and issue-comment locations (#720), render's `Narrowed paths` report (#694), the co-load headroom line in the adopter preflight summary (#696), the testing rule's sentence on extending a covering test (#710), the round-robin fetch deal in the deep-research fork (#716), brace and bracket globs read the way Claude Code reads them (#729), and the fixes and repo-only test work below. Nothing the branch guard denies changes. Upgrading from 0.25.7: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`.

### Added

- **The testing module vendors a recommended-packages catalogue, `.house/recommended-packages.json`, with one entry, the test runner (#711).** New file and a new deviation kind, `recommended-package` (`entry` and `root`), accepted in the schema and the checker for shape only; no rule text changed, and the checker never reads the catalogue, so it reports nothing new in an adopter. The entry recommends `node --test`, and Vitest on the `^5.1` line (resolving 5.1.0 or later) where the tests need module mocking, a DOM environment, projects, change-based selection or a transform; spies alone are not a need. `house doctor` now prints one advisory line per package root, `recommended packages, test runner (<root>)`, in one of four states (match, mismatch, differs by record, cannot tell), with version advice appended when Vitest resolves below 5.1.0, and carries the rows in `doctor --json` as `recommendedPackages` (`null` when the catalogue is not vendored). A mismatch line prints the `recommended-package` deviation to paste into `house.json` by hand; a recorded reason silences the runner advice and never the version advice. Doctor reads `package.json`, `package-lock.json` and tracked file text only, installs nothing, and exits 0 as before. The adopter-preflight workflow gains a non-gating step that prints the lines in each adopter's summary. Spies (`vi.fn`, `vi.spyOn`) alone are not a need, so a Vitest repo that uses only them is told to consider `node --test`. Two catalogue patterns changed against real repos: `scripts/` is not read as config, since a comment there named a DOM library, and the transforms pattern now needs an import, since fixture file names in this repo's tests matched it.
- **The Codex handbook section and the skills' Codex sentence now say what a live run confirmed (#471).** Words only: no manifest, hook, script or rule changed. On 2026-12-14, codex-cli 0.177.4 installed the plugin, loaded all nine skills, left `${CLAUDE_PLUGIN_ROOT}` unset (the sync, bootstrap and doctor skills said "likewise unconfirmed" and now say unset), put the `AGENTS.md` block in context, and skipped an untrusted hook silently. A second run with hook trust bypassed armed the floor in a scratch clone and put the `house: armed git hooks` line in the model's context. The `/hooks` trust screen, whether Codex loads only `hooks/codex-hooks.json`, which manifest Codex read, the routing block's effect and the minimum Codex version were not run; the handbook's "Adopting on Codex" lists them as still source-read.
- **The deep-research fork's `whenToUse` tells the session to propose one run per topic for a broad question (#741).** The substance moved only in that text: one sentence, no number or threshold, no change to models, budgets or stages. Two `standard` runs at the default verify cap verified 15 of 73 and 15 of 87 claims, so a broad question left some sub-topics with none. The installed fork picks the sentence up only when you next run `check-deep-research-upstream.mjs --install`. The handbook's Claude Code chapter records the runs.
- **The handoff pointer names a handoff comment on an open issue (#720, issue-comment location).** The substance moved: a research-only session's handoff, a comment on the tracker issue, had no marker and was never surfaced. The wrap-up skill now has that comment open with `## Handoff`, and `handoff-pointer.mjs` makes one `gh api graphql` call for the last three comments of the twenty most recently updated open issues of the repo, then lists each issue where a comment by you carries the heading, beside the pull request and `CURRENT.md` lines. The call has its own timeout inside the hook's 4.5 s budget, keeping 0.5 s back for the `CURRENT.md` lookup; on any failure, no `gh`, or no network it adds nothing and the hook's output and exit code are as before. Measured here: median 0.63 s over five runs. Not covered: a handoff comment older than that window, or on a Linear issue.
- **The handoff pointer names live `CURRENT.md` files, and the two stale-session messages say where a handoff is (#720, item 1 of 3).** The substance moved: a repo on `Handoff: CURRENT.md` got no pointer, because `handoff-pointer.mjs` read only `## Handoff` sections on your open pull requests. It now also lists the non-empty, gitignored `CURRENT.md` files in the main checkout (outside `archive/`) with one local `git ls-files` call, no network, drawing on the hook's existing 4.5 s budget after the `gh` call, and ends with a line to give a fresh session (`Continue from the handoff in <PR or path>; read it and run its resume checks first.`). A `gh` failure no longer hides a `CURRENT.md`. `resume-cost.mjs` and `idle-cache-hold.mjs` each add one sentence after the compaction advice, which is unchanged: the file's path and that line when the repo has a live `CURRENT.md`, else a pointer to the PR lookup; both read `plugins/house/hooks/handoff-files.mjs`. Not built: a handoff written as a comment on a tracker issue, which the wrap-up skill gives no fixed marker and which no single bounded call finds; items 2 and 3 of #720 wait on a trial. The wrap-up skill's `Handoff: CURRENT.md` bullet now says the pointer names that file.
- **The `Narrowed paths` block no longer reports a renamed rule as removed, and no longer prints a tracked path raw (#694, from the review of #732).** The substance moved only in that block's text; what render writes, its exit code and every other line are unchanged. A release that renames a rule file plans the new vendored path as a create and sweeps the old one; render has no notion of a rename, so a removed rule now loses a tracked file only when no rule created in the same render loads on it, and the renamed rule with the same `paths:` prints nothing. A tracked path is printed as one line, double-quoted with C escapes when it holds a control character, a Unicode line separator, a quote or a backslash, so a filename with a newline and text shaped like the `co-load bytes:` line cannot add a line. `scripts/sync-pr-body.mjs` also reads a co-load line only at the start of the output or after a blank line, which is where render prints its own. The co-load bytes line prints its example path the same way, and `sync-pr-body.mjs` reads the rule list after the last ` from: ` that parses and adds up, so a path holding ` from: ` cannot write the list. Not changed: the glob matcher, which does not let `**` match a newline in a name.
- **`house render` names the tracked files a narrowed rule stops loading on (#694, item 1).** When a render rewrites a vendored rule's `paths:` so that tracked files which matched before no longer do, or removes the rule outright, it prints a `Narrowed paths` block: each rule, the count of tracked files lost, and the first five (then `... and N more`). A dry run prints it as what `--apply` would do; `--apply` prints it just before the co-load bytes line. It reads the vendored file's front matter on disk before the write and matches with the checker's own glob reader, so it arrives at the moment of a slot edit made through `house.json`, which no file-tool hook sees. It is informational: a rule that only widens, or changes without losing a tracked file, prints nothing, and render's exit code and every other line are unchanged. Not changed: a rule file the repo owns is not rewritten by render, so it is not covered; the checker's own warning on a file a rule names but does not load on (item 2) is separate.
- **The adopter preflight summary shows each adopter's worst co-load set beside its ceiling (#696).** After the render, `adopter-preflight.yml` writes one more line per adopter, such as `Co-load lines: worst set 399 of 400, 1 line of headroom, e.g. ...`, from `scripts/coload-headroom.mjs` reading the checker's `--only=coload --json` output and the adopter's `maxCoLoadLines`. A set a line or two under the ceiling was invisible before. It is a report line only: the step passes and fails exactly as before, and the checker's finding text is unchanged.
- **The co-load finding and the handbook say a lowered ceiling must leave room for the next release (#696).** The finding's closing sentence now adds that a ceiling set to today's worst set fails the next sync as soon as a house rule in that set grows a line, and points at the adopter-preflight summary that shows each adopter's worst set beside its ceiling; the docs handbook section "Split a file only when splitting narrows what loads" carries the receipt. Text only: no threshold or finding condition changed, and no rule file moved.
- **The testing rule says to extend a test that already takes the branch before adding a new one (#710).** The substance moved: adopters gain one sentence and one Don't sentence, both on existing lines, so the rule file's line count is unchanged and no adopter's co-load line total moves (measured on all five; the byte total grows by about 440). "Test behavior through the public interface" now says to look for a test that already takes the same branch of the code and add the new input to it as a case, and to write a new test only for a branch or requirement no test reaches. Changes that touched tests in this repo, aaron-gtm and torrance-watch since late October added 10 to 16 tests each and removed 2% to 8% of what they added, and one agent per repo judged 30 of 129, 7 of 90 and 37 of 158 of those added tests to repeat a covered branch with another input. Those shares are agent judgment, and no source measures whether a rule like this slows growth; the handbook says so. Run `house render --apply` to take the vendored copy.

### Changed

- **The handoff pointer stops naming an issue once you have commented on it since the handoff (#720).** The substance moved: `handoff-pointer.mjs` names an open issue only when your newest comment among the last three carries the `## Handoff` heading, so a later comment of yours retires it and a comment by someone else does not. The stale-session sentence in `handoff-files.mjs`, shared by `resume-cost.mjs` and `idle-cache-hold.mjs`, now names pull request, issue-comment and `CURRENT.md` handoffs. The query bounds are unchanged. Run `/plugin update` to take it.
- **The engineering, github and testing rules drop fourteen restated `## Don't` lines and merge two pairs of sentences that said one thing (#771).** The substance did not move: no directive, why, `Anchor:` or `Receipts:` line was removed, and nothing moved to the handbook. By the checker's count `engineering.md` goes from 141 to 139 lines, `github.md` from 165 to 163 and `testing.md` from 148 to 136, so the PR-checks workflow set (`github.md`, `security.md`, `testing.md`) goes from 384 to 370 and every set holding `engineering.md` drops two lines. Removed from `testing.md`: the credential-in-the-gate, untested-guard, computed-value, calls-over-result and covered-branch, passing-cases, unread-snapshot, flaky-retry, unnamed-redundant-test, smell-detector, coverage-target, shared-fixture and unexplained-setting lines. Removed from `github.md`: the delete-branch-flag and community-files lines. Kept because the body lacks their specific: "hand a change back for review", "call the result an integration test" and "a check that has been wrong" in `testing.md`, and the gate-gap line in `github.md`, so the section keeps one prohibition. Merged in `engineering.md`: the positive-control sentence with the line that restated it ("Prove a check can fail before trusting that it passed"), and the eligible-denominator sentence with "Subtract the structurally ineligible" ("Normalize against fixed anchors"). Run `house render --apply` to take the vendored copy.
- **The data-pipelines and LLM-output rules drop nine `## Don't` lines that restate a directive in their own body (#754).** The substance did not move: each deleted line repeats a sentence already in the same file's body, the specific included. `data-pipelines.md` goes from 118 to 111 lines and `llm-output.md` from 94 to 92 by the checker's count, so the four rules that govern one adopter file (with `engineering.md` and `security-server.md`) sum to 397, under the 400 default, from 406. Removed from `data-pipelines.md`: the idempotency, default-run-writes, policy-value, column-position, re-fetch, vendor-success-count and hand-entered-relationship lines. Removed from `llm-output.md`: the accuracy-number and blinding-in-instructions lines. Kept because the body lacks their specific: "loosen a guard to fix a hold" and "quote a delta measured mid-chain" in `data-pipelines.md`, "merge its own output", "a missing field as approval" and "make a person click a queue you could safely auto-approve" in `llm-output.md`. Run `house render --apply` to take the vendored copy.
- **The deep-research fork deals fetch slots round-robin across angles, and the sessions rule says what that means (#716).** The substance moved: a fork run no longer lets the first one or two angles take every fetch slot at light depth while the angles listed last go unread. Each angle's results stay in relevance order as its queue, and the fork deals one result per angle per round in `scope.angles` order; a duplicate URL or a budget drop does not cost an angle its turn, and the slot count and the `fetchOverflow` bound apply as before, in deal order. Fetch calls start in deal order, so a resume with a raised cap keeps every fetch before the first added one. The returned `stats` gains `fetchedPerAngle` (angle label to fetched sources, zero included) and the log names an angle with results and no fetch of its own. The rule sentence on fetch order is replaced by a shorter one on `stats.fetchedPerAngle`, so its line count does not move. Rebuild the fork with `scripts/house/check-deep-research-upstream.mjs --install` to take it.
- **The sessions rule drops two headings so a skill or command file's co-load set fits the 400-line default (#752).** The substance moved a little: on a skill or command file an adopter lists in `llmGlobs`, `claude-code.md`, `claude-code-sessions.md`, `docs.md` and `llm-output.md` summed to 402 lines against the 400 default. `claude-code-sessions.md` goes from 116 to 101 lines by the checker's count (the three-rule set with `claude-code.md` and `docs.md` from 308 to 293). "Test a finding's conclusion before overturning it" is removed: the orchestration text's Verification section already tells every session to restate a finding's conclusion without the disputed detail, to have a comparison agent read both sides in full, and to count a population before claiming it covered, and its one unstated line, to state the decision a research brief serves and ask when it is not stated, moves into "Run adversarial review in a fresh subagent with a named lens". "Read a resume file as a harness artifact, not a handoff" is folded into one line of "Hand off through the repo, not a standing issue", and a pointer line in the session-length section that named the hand-off section is dropped. The handbook chapter keeps the reasoning for both; no hook, check or other rule changed. Run `house render --apply` to take the vendored copy.
- **The brief template's SUCCESS row asks for the output shape as well as the completion condition.** The substance moved a little: every session with the plugin reads three more words on one existing row of the orchestration text, which stays inside its size budget. Two builders given the same job each designed their own result file, and the one script reading both crashed until patched; `docs/handbook/claude-code.md` records the case. Nothing else in the text changed.
- **This repo's suite drops 10 tests that a planted defect proved another test already covers (#710, #740).** The substance did not move: no shipped file changed. A test audit of this repo found tests that repeat a covered branch with another input, tests that assert no result, and duplicates; for each, a refuter planted a defect in the shipped code and showed the named covering test failing on it. Applied: 12 findings, which remove 10 `node:test` tests (`tests/smoke.test.mjs` 4, `tests/cli-house.test.mjs` 4, `tests/hooks-pre-compact.test.mjs` 1, `tests/check/guard.test.mjs` 1) and fold five inputs into their covering tests as case rows. The audit's 17 findings in the two guard suites, `tests/hooks/run.sh` and `tests/githooks/run.sh`, are not applied here: they wait on a proof that plants a defect on each removed case's own input. No test that stays asserts anything different.
- **The handbook records the branch guard refusing prose that quotes a guarded command (#737).** The substance did not move: no rule, hook or shipped file changed. `docs/handbook/github.md` gains one dated entry in the text-scan section: a `gh issue comment` was refused because its heredoc body quoted a guarded git command, and went through from a body file. The false denial itself is open as #737.
- **The test audit prunes repeated and result-less tests, and reports the net test count (#710).** The substance moved: the audit proposes removals it could not before. Two of the three adopter audits grew their suites (declarations +112/-64, +50/-74 and +33/-25), because the finding kinds could only remove a duplicate or an obsolete test, and a backtest found 26% to 30% of recently added tests were another input down the same branch or asserted no result. `test-audit.js` gains `repeat-input` (fold the input into the covering test as a case row, or remove it) and `not-a-result` (source-text greps, pinned data shapes, metadata, a third-party tool's behavior, inputs no caller can produce; remove or rewrite to assert the result). Both always need a refuter's planted defect and a named covering test, or the list of callers for an unreachable input. A split for an eager test must now name what a failure would hide. The build reports `testsBefore` and `testsAfter`, the run returns `netTests` and logs when the suite grew, and SKILL.md step 5 reports it.
- **This repo's tests no longer leave temp directories behind (#708).** The substance did not move: no shipped file changed, and no test asserts anything different. `npm test` now preloads `tests/tmp-sandbox.mjs` into every test process, which points `TMPDIR` at one fresh directory per process and removes it, and whatever a test left in it, on exit, failure, throw, SIGINT, SIGTERM or SIGHUP. A full `npm test` into an empty `TMPDIR` used to leave about 1,400 entries and now leaves only Node's own `node-compile-cache`. `tests/tmp-sandbox.test.mjs` plants a leak and fails if it survives, if the `test` script drops the preload, or if a shell suite that calls `mktemp` has no `EXIT` trap that removes it; `tests/templates/pre-commit.test.sh` was the one that had none. Running `node --test` by hand without the flag gets no sandbox; use `npm test`.
- **Two rules stop saying the claude.ai account's copy of a plugin is updated by hand (#638).** The substance moved a little: `claude-code-hooks.md` and `claude-code-sessions.md` said a plugin added to a claude.ai account "is updated by hand", from one probe that looked ten minutes after a push. The account's copy of house-rules followed the 0.25.7 release within hours with no action from the maintainer, so both now say only that the copy can lag a release. How long it lags is not measured. The handbook records both observations. Run `house render --apply` to take the vendored copies.
- **Every test file in this repo now gets the temp sandbox however it is run (#739).** The substance did not move: no shipped file changed, and no test asserts anything different. Each `tests/*.test.mjs` and `tests/check/*.test.mjs` imports `tests/tmp-sandbox.mjs` as its first import, so `node --test <file>` run by hand points `TMPDIR` at a throwaway directory and removes it on exit, as `npm test` already did; the import runs before the file's own top-level `mkdtempSync` and before any helper it imports. The `--import` flag stays in the `test` script, and the two resolve to one module that evaluates once. `tests/tmp-sandbox.test.mjs` fails any test file whose first import is not the sandbox, and a synthetic file without it proves the check can fail.

### Fixed

- **The main-checkout branch refusal now says that text merely quoting the branch-creating command trips it, and names the file route (#737).** The substance did not move: the guard matches, strips, allows and denies exactly what it did, and only the refusal's message changed. A `gh issue comment` whose heredoc body quoted the command was refused with a message that gave no hint why. The message now adds that text only quoting the command, such as an issue, pull request or commit message body, is refused too, and that such a body goes in a file passed with `--body-file`. It fails safe, so this was friction, not a hole; the scan itself is not changed.
- **The checker and the CLI read brace alternation and bracket classes in a `paths:` glob the way Claude Code does (#729).** The substance did not move: no rule text changed, but a glob such as `src/**/*.{ts,tsx}` matched no file in the checker's glob matcher or the CLI's copy, so the co-load, drift and length families treated a rule scoped that way as loading nowhere, and `house render` dropped such a glob from a rule as matching nothing. `{a,b}` is now alternation (nesting, an empty alternative, `*` and `/` inside are allowed); `[abc]`, `[a-z]`, `[!a]` and `[^a]` match one non-slash character; a `{...}` with no top-level comma, an unbalanced brace, an unclosed `[` and an escaped `\{` or `\[` stay literal. Claude Code gives a rule's whole `paths:` list one budget of 1,000 expanded patterns and uses a pattern past it unexpanded, so the drift family now reports a rule whose `paths:` expand past the budget, and a `paths:` glob with an unclosed `[` (Claude Code treats it as invalid and it matches nothing), each as a `paths frontmatter` finding; the matcher itself still expands in full and reads an unclosed `[` as a literal. No exclusion or `!` negation, and no `{1..3}` ranges. No pattern an adopter holds changes meaning: across this repo and the five adopters, none of the 684 `paths:` lines or 241 path-like `house.json` strings holds an unescaped `{`, `}`, `[`, `]` or a leading `!` (measured 2026-12-14 at each default branch tip).
- **The "#499 doctor: a server that never answers gets exactly two requests" test no longer reads the request count one short on a stalled runner (#680).** The CLI exits about 3 s after its second request, and the test read the server's log the moment it did, so a server process that had not yet run its handler for that request (starved or paused on a loaded runner) left one line where two were sent. The test server now answers a `GET /__sync` probe, never logged, only after every request already received is logged, and the test waits on it before counting; the assertion is still exactly 2, so a missing retry (1) or a doubled one (3) still fails. A new `hangslow` server mode, which logs the second request only after a 4 s stall, makes the race happen on every run, so the test fails without the probe. Test-only; the CLI, its 3 s cap and its single retry are unchanged, and the two never-answering-server tests still wait out the real timeout.

### Removed

- **The Antigravity CLI target and plugin host are gone.** The substance moved: `antigravity` is no longer a valid `targets` value, so a `house.json` that lists it now fails like any unknown target. No adopter in the preflight set used it, and it never ran against a live `agy`. Removed: the plugin's `.antigravity-plugin` manifest folder, its root `hooks.json` (Antigravity's dialect; Claude Code's `hooks/hooks.json` stays), its SessionStart wrapper script, its test file, the schema enum entry, the "Outside Claude Code (Antigravity CLI)" line in the `bootstrap`, `doctor` and `sync` skills, and the handbook's adoption section. The `codex` and `gemini` targets and the Codex plugin are unchanged.

## [0.25.7] - 2026-12-12

A patch release under ADR 0012: it records the Claude Code 2.1.345 and 2.1.346 survey (2.1.346 asks for no change), adapts to 2.1.345 by naming the new `p` resume in `/workflows` in the `claude-code-sessions` rule's resume line and pricing it by the workflows page's order rule, and carries the work merged since 0.25.6: the `claude-code` rule split in three with its new `claudeHookGlobs` slot (#674), co-load byte growth in the adopter preflight summary and in adopter sync PRs (#675), a stopped isolated agent replaced rather than resumed, the `HOUSE_ORCHESTRATION=off` switch (#681), structural checks on rule text (#669), the narrowed resume pricing (#671), the co-load byte record (#664), the brief-sourcing amendment, the engineering rule on script language and checkers, the repo's own shellcheck and typecheck gate, the type-check and porting guidance in the engineering rule (#692), the docs rule's line on narrowing a rule's paths, the `no-typecheck` warning in the `workflows` family (#701), the machine-wide slot gate shipped through the testing module with its new rule (#710), this repo's own test cap and verify queue (#703), three deep-research lessons in the `claude-code` rule (#716), the rule to test a finding's conclusion before overturning it, the corrected Delegation bullet on where an isolated agent writes its artifact (#686), the security anchor wording and the cost report fixes (#715), the sync and preflight fix that lets a release ship a new file a rule names, and the deep-research fork and checker fixes below. No rule heading is renamed or removed, no config slot is removed or renamed (the split adds one), nothing the branch guard denies changes, the one new check only warns, and the co-load record lives under the existing `ratchet` key with the schema's shape unchanged, so nothing here is the breaking class (ADR 0011).

### Added

- **The testing module ships a machine-wide slot gate, and its rule says when to cap and queue the local gate (#710).** The substance moved: adopters gain a file and a rule. The testing module now delivers `scripts/house/gate-slot.mjs`, the slot gate this repo's `verify` already used, as one runner-agnostic file: `node scripts/house/gate-slot.mjs -- <command> [args...]` takes one of a few machine-wide slots (two, or one under 8 cores), runs the command, releases the slot, and exits with the command's code, forwarding SIGINT, SIGTERM and SIGHUP; a further run waits and names the holders, and the gate fails open after 30 minutes or on a filesystem error. `HOUSE_GATE_SLOTS` (`0` turns it off), `HOUSE_GATE_SLOT_DIR` (default `house-gate-slots` in the temp directory, one pool for every repo on the machine), `HOUSE_GATE_WAIT_S` and `HOUSE_GATE_POLL_MS` set it. Nothing runs it until a repo puts it in front of its gate. A new testing rule, "Size the local gate for several sessions on one machine, and queue overlapping runs", says to run local tests on a share of the cores with an override and leave CI's default alone, to put the gate in front of the local gate once overlapping runs load the machine, and to measure summed against wall time before capping; that measuring sentence moved there from "Scale the pyramid", which now points to it. The fixture rule adds that a test removes the workspace it built when it ends. This repo's own slot module is gone: `scripts/verify-suites.mjs` imports the vendored copy, and the unreleased verify slot variables are renamed to the `HOUSE_GATE_*` ones, with no aliases. Adopter suites are cheap today, so for them this is headroom, not a fix, and the testing rule grows by one heading. Run `house render --apply` to take the vendored copies.
- **A rule to test a finding's conclusion before overturning it.** `claude-code-sessions.md` gains "Test a finding's conclusion before overturning it": restate the conclusion without the disputed detail and test that, give a comparison agent both sides' files and a job-by-job table, state the decision before briefing research, and count a population before calling it covered. The Verification section of `ORCHESTRATION.md` gains one bullet saying the same in two lines, and the researcher agent gains a rule to cite the files that run and label a README-only claim. A research note merged on 2026-12-12 said an earlier session's findings "did not hold" after correcting two details, and a full comparison showed they were closer to right; the handbook entry records it. Run `house render --apply` to take the vendored copies.
- **A `no-typecheck` warning for TypeScript no workflow type-checks (#701).** The `workflows` family now warns once per repo when it tracks its own `.ts`, `.tsx`, `.mts` or `.cts` file (not a declaration file, not under `.house/`, `scripts/house/` or `node_modules/`) and no workflow runs `tsc`, `astro check`, `vue-tsc` or `svelte-check`, directly or through a package script (an `npm run` of a script name, `npm test`, and the `pnpm`, `yarn` and `bun` forms, followed from script to script by name across every tracked `package.json`). Node and the Astro build run TypeScript without checking it, and two of five adopters held such code. It is a warning only, cleared by a `no-typecheck` waiver, with no new config slot; it is per repo, so one gated project hides an ungated sibling. Nothing else in the checker changes.
- **Adopter preflight shows co-load byte growth (#675).** The "Render and check" step of `adopter-preflight.yml` now saves each adopter's `house.json` before the render and the render's stdout, and appends the same `Co-load bytes:` line the sync PR body carries to that adopter's `### repo` block in the step summary, so growth is visible on the house-rules PR that causes it. `scripts/sync-pr-body.mjs` gains an optional trailing `--line` that prints only that line; its existing output is unchanged. A failed or empty script prints `Co-load bytes: not available.` and never changes whether the step passes.
- **A stopped isolated agent is replaced, not resumed.** The Delegation section of `ORCHESTRATION.md` gains one sentence: a worktree-isolated subagent that stops having changed nothing has its worktree removed by the harness, so the session dispatches a fresh agent and does not resume the old one. The builder agent's file now says that in an isolated worktree it writes files with Write and Edit and runs one plain command per Bash call, that a harness refusal asking for a simpler command is worked through by splitting the command, and that a refusal of the outcome itself is a blocker. One session saw this once: a builder stopped on such a refusal with nothing changed, its worktree was removed, and a resume left a stray file in the main checkout. The handbook's "Treat git state as shared across sessions" records it. Separately, the failure message of `tests/render-drift.test.mjs` now also names a ratcheted file changing size as a cause, and for growth says to trim the file or add a `ratchetRaises` entry before re-rendering, since a README that grew past its record failed there with a message that named only module sources.
- **`HOUSE_ORCHESTRATION=off` skips the session-start orchestration text (#681).** Set in the environment or a settings `env` block (case-insensitive, like `HOUSE_COST_ADVISOR`), it makes `session-start.mjs` neither read nor emit `ORCHESTRATION.md`; the weekly cost check and its notice still run, and with nothing to emit the hook prints nothing and exits 0. The Antigravity hook does not inject this text, so it has no switch. The README's "What the hooks run" now says the manifest registers ten commands, not seven, and lists the three it omitted (`cli-path.sh`, `handoff-pointer.mjs`, `pre-compact.mjs`).
- **Structural checks on `ORCHESTRATION.md` and every module rule file (#669).** `tests/orchestration.test.mjs` now fails on a list marker glued onto the end of a sentence, a table header with no blank line before it, and an unclosed code fence, reporting file and line and skipping fenced blocks and inline code. A trim once did the first two to `ORCHESTRATION.md` and the byte-budget test passed; each check has a broken sample that must fail. No existing file was flagged.
- **The `claude-code` rule narrows its resume line (#671).** A resume of a workflow whose agents start in a fixed order (the house deep-research fork since #668) is priced as its unfinished agents plus every agent started after a failed one; a script whose start order depends on completion, such as a `pipeline()` with no barrier, or one whose order is unclear, keeps the full-rerun estimate. A live resume served 24 of 24 saved results from cache (#665). The handbook receipt cites the measurement. Run `house render --apply` to take the vendored copy.
- **The co-load check also holds the summed rule bytes to a record (#664).** Folding two rule lines into one (#660) kept the line count while the words grew about 7%, so `maxCoLoadLines` alone could not hold the budget. No outside source sets a co-load size, so the bytes are a growth budget, not a threshold: `house render --apply` records the worst co-load set's byte total in `house.json` under `ratchet` as `coload:bytes` on every apply (removing it when no rule loads anywhere) and prints the number, the previous one when it changed, and the set's rules with their bytes. The checker only reads the record: a run over it fails with the same detail unless a `ratchetRaises` entry covers it (`path` `coload:bytes`, `from` equal to the record, an integer `to` at least the live total, `why`, `decided`), and once `.house/lock.json` exists a missing or invalid record fails, so deleting the key, as `house enable` used to, cannot reset the budget. The co-load family now counts untracked files `git add -A` would stage beside tracked ones, for the line ceiling too, so a check before and after staging a fresh render agrees. `--json` gains `coloadBytes`. `maxCoLoadLines` behaves as before. The seven rule bodies folded in #660 are two lines again, with the three lost wordings restored ("the reader is trying to get unstuck", "an approved plan is not that record", "say plainly you did not"). Run `house render --apply` to take the vendored copies and write the record.
- **Two amendments from a session review.** The Briefs section of `ORCHESTRATION.md` gains a directive: CURRENT STATE quotes or cites (path, heading) research and documents rather than paraphrasing them, marks the session's own judgment, and the refuter checks claims against the source, not the brief (four overstatements and two errors in one session came from paraphrased claims). The `claude-code` rule now says a relaunched or resumed workflow may not return its saved results and asks for the cost of a full rerun before resuming, since one `resumeFromRunId` resume served 22 of 348 cached results and reran 375 agents (#665 tracks the cause). To trim for the 130-line and 9KB budget, a few phrases elsewhere in `ORCHESTRATION.md` were tightened without changing meaning, and four sentences or clauses were deleted: two that only gave reasons, one whose directive the Roster table and the subagent bullet still carry, and one that only explained "A brief stands alone". Run `house render --apply` to take the vendored copies.
- One engineering rule on script language and checkers, from a three-pass language-choice research run (`research/language-choice/2026-12-09.md`, 293 claims verified, 282 confirmed): keep shell for glue and move logic that grows branching, parsing or state into any language that has a checker; give a script the repo owns and keeps its tests plus its language's checker where one exists (for example shellcheck, `tsc`, pyright or mypy) and have the gate run both, since a type annotation nothing checks is a comment; that check is the one firm requirement, and any language with a checker the gate can run satisfies; everything else is a default a stated reason can override, including strict mode and a lint against `any` in TypeScript, which agents reach for far more than people do (one preprint, abstract checked by a single reader); default to TypeScript or Python for new code with no existing stack and for building agents on ecosystem coverage, not because agents write them better, keeping a repo's existing language (moving JavaScript to TypeScript, or adding types in place, stays in it); and hold the checker to code that will be kept, since strict typing costs time and money on small throwaway work. The heading is new, no existing heading is renamed, and existing lines in the engineering rule file were trimmed so the file does not grow. The handbook chapter cites each source with its confidence and caveat, and the inventory gains EXT-130 to EXT-134.
- **`npm run lint:sh` and `npm run typecheck` gate this repo's own code in `verify` and CI.** `lint:sh` runs shellcheck at severity warning and above over every tracked shell script, found by a `.sh` name or a sh or bash shebang so the extensionless git hooks are covered and a new script needs no list edit; a tracked file missing from disk is named, not skipped. `typecheck` runs the TypeScript compiler (`typescript` 5.9.3 and `@types/node` 22.20.7, pinned as devDependencies) over the package's `.mjs` files through JSDoc, with no file renamed, no build step, and `strict` off; the scope and options are in `tsconfig.json`. CI gets a `lint` job, counted by the `verify` aggregator. The JavaScript fixes are type annotations only: JSDoc in `cost-report.mjs`, `auto-compact.mjs`, `check-deep-research-upstream.mjs`, `scan-dist-secrets.mjs`, `check-plugin.mjs` and `dependabot-actions-merge.mjs`, plus a stray dash in `deploy-guards.mjs`'s JSDoc. The shell change is not: a `grep -q` fed by `echo |` in the `20-secrets` scaffold template, and by `printf '%s' "$direct_out" |` in `tests/hooks/cloud-arming.sh`, now reads a here-string, which closes a pipefail race in that grep, and a path of `-n` now reaches grep where the old `echo` pipe swallowed it, though no default pattern matches it. A repo's already-scaffolded `20-secrets` is written once and keeps the old lines until edited by hand. Run `house render --apply` to take the vendored copies.
- **The adopter sync pull request body shows the co-load byte growth (#675).** Since #664 every sync rewrites `ratchet["coload:bytes"]` in the adopter's `house.json`, and nothing in the PR said by how much. `release.yml`'s `sync` job now keeps `house.json` as it was before the render and render's output, and `scripts/sync-pr-body.mjs` turns them into one added line: the total before and after, the difference, and the three largest rules in the worst set with their bytes (`Co-load bytes: 1000 before, 1500 after, +500. Largest rules in the worst set: ...`). Cases without a record before, after, or in render's output print what they can. The body goes to `gh pr create` as a file, since rule file names come from the adopter repo; a script failure falls back to the old one-sentence body and the leg continues, and a render failure still fails its step. An already open sync PR keeps its body. Nothing under `plugins/house/` changes.

### Changed

- **The session rule names the new workflow resume key (Claude Code 2.1.345).** The resume line of "Run adversarial review in a fresh subagent with a named lens" in `claude-code-sessions.md` now says to price a resume started with `p` in `/workflows`, which 2.1.345 adds for a failed or stopped run, by the order rule above it: the changelog line says finished agents do not run again, while the workflows page still says every agent started after a failed one reruns, and no run has settled which holds. The handbook receipt quotes both sources, and the harness survey records the 2.1.345 triage beside the 2.1.346 one, whose entries touch no rule's claim. Run `house render --apply` to take the vendored copy.
- **An isolated agent's artifact goes to a path git does not ignore (#686).** The Delegation section of `ORCHESTRATION.md` told a worktree-isolated subagent to write inside its own worktree, "gitignored paths included". Tested on Claude Code 2.1.346 with three one-action agents: the harness removed the worktree and branch of the agent that wrote only a gitignored file, and the file with them, while an untracked file git does not ignore and an uncommitted edit to a tracked file each kept theirs. The bullet now has the brief name a destination git does not ignore, and says the harness removes a stopped agent's worktree when nothing changed or only ignored files did. The handbook's "Treat git state as shared across sessions" records the test.
- **Security rule anchors describe the security-guidance plugin accurately (#715).** The anchor lines in `security.md` and `security-server.md` now say what the plugin does (checks each edit against pattern rules, has a model review each turn's diff and each commit and push, reports to the agent) as well as what it does not (block anything), and the `publish-token` rule in `security.md` names the checker's `publish-token` warning as its anchor in place of "none". Run `house render --apply` to take the vendored copies.
- **`npm run verify` admits a machine-sized number of runs at once, and `npm test` sizes itself to a share of the cores (#703, #710).** Measured on an 18-core laptop with three verify suites at the six-file cap, one run took 107 s, two overlapping took 141 s at a peak 1-minute load of 15.3, and three overlapping took 175 s at a peak load of 24.5, over the core count; two run back to back took 210 s. A cap of six also does not scale: it allows six of eight cores on a smaller machine. `scripts/verify-suites.mjs` now takes one of two machine-wide slots before the suites start (one on a machine under 8 cores), as a directory in `house-gate-slots` in the temp directory, and a further run waits, naming the pids it waits for on stderr. A slot left by a dead process is taken over, and a run that finds no slot after 30 minutes, or cannot use the directory, warns and runs anyway. `HOUSE_GATE_SLOTS=<n>` sets the count (`0` turns the gate off), with `HOUSE_GATE_SLOT_DIR`, `HOUSE_GATE_POLL_MS` and `HOUSE_GATE_WAIT_S` for the directory, the poll interval and the limit; the gate itself now ships to adopters (see Added). The `test` script's `--test-concurrency` default is now a third of the cores, rounded down with a floor of one, which is six on that laptop as before, and all but one core when `CI` is set, which is Node's own default, so CI is unchanged; `TEST_CONCURRENCY=<n>` still overrides it.
- **The `claude-code` rule gains three deep-research lessons (#716).** Raising `budget.maxFetch` on a resume reruns every verify agent and each fetch from the first added one on, so it is priced as a new run; fetch slots fill in the scope's angle order, so when `stats.budgetDropped` is above zero an angle the log shows with `0 novel` may be unread, not answered in the negative, and a question that needs every angle read sets the fetch budget at launch; and the machine stays awake through an unattended run, since an agent in flight when it sleeps fails and leaves its claims unverified. Five light runs each read two or three of five angles, and the resumes that fixed it reran nearly everything. The handbook receipt has the measurements, and #716 tracks the fork's fetch allocation. Run `house render --apply` to take the vendored copy.
- **`npm test` runs at most six test files at once (#703).** With no `--test-concurrency`, Node ran one file per core less one, 17 at once on an 18-core laptop, and a `npm run verify` kept the whole machine busy, mostly in process creation and file events. The `test` script now passes `--test-concurrency` as the smaller of six and the core count less one, so a machine with seven cores or fewer, the four-core CI runner included, runs exactly as before; `TEST_CONCURRENCY=<n>` overrides it. Measured on that laptop, the three side-by-side verify suites went from 68 s to 107 s of wall time and from about 10 to 5.6 cores busy on average; `npm test` alone went from 55 s to 101 s and from 8.4 to 3.9 cores. This repo's own gate only; nothing under `plugins/house/` changes.
- **The engineering rule on script language adds type-check and port guidance (#692).** The substance of the existing default moved a little. "Keep shell for glue, and give every script that lives a check the gate runs" now says that moving JavaScript to TypeScript or adding types in place stays in the repo's language and neither is pushed, that code is ported to another language only for a stated reason, and that where Node runs `.ts` directly the TypeScript default is `erasableSyntaxOnly` plus `tsc --noEmit` in the gate, since Node strips types without checking them and ignores `tsconfig.json`. No agent evidence on converting JavaScript to TypeScript or porting between JavaScript and Python survived verification, and #691 (an opt-in `checkJs` gate for unannotated `.mjs`) was closed after a backtest found no real defect in 27 firings. A read-only pass over five adopters found two with TypeScript and no type-check step in any gate; an issue was filed in each. The handbook section records the measurements. Run `house render --apply` to take the vendored copy.
- **The docs rule says how to narrow a rule's paths.** "Split a file only when splitting narrows what loads" gains one line: take a path off a rule only when its text guides no work on that file, send a refuter over any narrowing because the checker cannot see a rule that stopped loading where it guides, and give each file a split creates its own `## Don't`. Three rescoping pull requests passed the checker on the first pass and each had a rule restored by review; the handbook section records them.
- **The `claude-code` rule file is split in three so each loads whole (#674).** At 35,462 characters it sat near the 40,000-character point past which Claude Code cuts a rule file that loads on demand. `claude-code.md` keeps the authoring rules (root file, memory index, paths, skills); the new `claude-code-hooks.md` holds the hook and committed-settings rules and loads on a new `claudeHookGlobs` slot (default: the committed and local project settings files and the project hooks folder); the new `claude-code-sessions.md` holds the session-conduct rules and loads on the module's existing paths. Every section moved byte for byte, and session-conduct text loads exactly where it did. Each new file needs a `## Don't` section for the shape check, so `claude-code.md` and `claude-code-sessions.md` gain two derived prohibitions each. Pointers in `security.md`, `testing.md`, the security module's adoption step, the handbook, the inventory and the manifest now name the file that holds the rule.

### Fixed

- **The adopter sync and its preflight check the tree the sync commits.** Found when a pull request first shipped a new file that a rule's opening line names: the sync job of `release.yml` and `adopter-preflight.yml` ran `.house/check.mjs` after the render but before anything was staged, so the new file was on disk and untracked, the generated `.house/INDEX.md` named it, and the checker reported one finding in every adopter, which the sync would have refused. Both workflows now mark render's new files intent-to-add before the check, with the same line in each. Reproduced in a copy of one adopter: one finding before, none after. The checker and the rendered files are unchanged.
- **The cost report and the idle-cache-hold hook share one price table and model-name lookup, and the report fixes four reading errors (#715).** Found by reading and each reproduced with a synthetic transcript first. A rebuild directly after a compaction (a `compact_boundary` system entry or an `isCompactSummary` entry between two requests) was counted as an idle rebuild, and so as avoidable; it now has its own `after compaction` cause, listed after `no idle gap` in the same rows and left out of the avoidable total. The report priced only an exact model id while the hook also took a suffixed one, so `claude-opus-5-5[1m]` was priced in the hook and unpriced in the report; the hook's own cache-write price table is gone, both read `PRICES` through one lookup (`priceKey`, `priceFor`) that takes the id, an optional `-YYYYMMDD` date and an optional `[1m]` suffix, and a version no row lists (`claude-opus-5-6`) is no longer priced as `claude-opus-5` by a prefix match, in the hook too. The hook now also prices the Haiku and older rows, which no realistic prompt reaches the threshold on. A request present in both a session file and a file under its `subagents/` folder was main or subagent depending on directory listing order; main transcripts are now read before subagent ones, each in path order. Entries of one response carrying different usage fields kept the one with the highest output whole; the input, cache read, 1-hour write and total write figures are now each the maximum across entries, as Anthropic's receipts merge them. The price table gains the models the pricing page still lists (Opus 4.7, 4.6, 4.5, 4.1 and 4, Sonnet 4.6, 4.5 and 4, Haiku 4.5), each with a legacy-model premium against the current model of its tier, and its date moves to 2026-12-12. The 2x fast-mode factor for Opus 4.8 stays, with a comment that the page no longer listed it, so older transcripts are not underpriced. No version changes.
- **`check-deep-research-upstream.mjs` finds the bundled workflow on Claude Code 2.1.341 (#663).** 2.1.341 ships the script only as UTF-16LE text, with no UTF-8 copy, so the check exited 1 with "bundled deep-research script not found in binary" and `--rebuild` and `--install` could not run. `extractNativeBody` now searches UTF-16LE when the UTF-8 search finds nothing. Measured on 2.1.337, which holds both forms: the UTF-8 copy, with its template-literal escapes (`\\`, `\uXXXX`, `\xHH`) decoded, equals the UTF-16LE copy exactly, and 2.1.337's and 2.1.341's UTF-16LE copies are identical, so the workflow did not change. `BASELINE` moves to 2.1.341 and its sha256 changes (`5549...` to `f534...`) because the stored form changed, not the workflow; a binary that still stores only the UTF-8 form would report drift against it. `--rebuild` applies every pin to the 2.1.341 body without error. Reinstall the fork with `--install` to take #665 and #666 on 2.1.341. Run `house render --apply` to take the vendored copy.
- **CI's `lint` job installs the shellcheck version `lint:sh` names, and `lint:sh` warns on a different one (#662).** The job used the runner image's shellcheck (0.9.0 when `lint:sh` merged) while local installs were 0.12.0, so SC2337, new in 0.12.0, could pass in CI and fail locally or the reverse. `scripts/lint-sh.mjs` now holds `SHELLCHECK_VERSION` (0.12.0); the job reads it, downloads that release tarball, checks its sha256 and prints `shellcheck --version`. A local shellcheck of another version prints a one-line warning on stderr; the exit code still comes from shellcheck alone.
- **The `/deep-research` fork starts its fetches in a fixed order (#665).** The bundled workflow's search to fetch stage has no barrier: each search's results are deduped, budgeted and fetched the moment that search finishes, so the order of agent calls, which angle a shared URL is credited to, and which results the fetch budget drops all followed completion order. A Workflow resume replays agent calls by position, so one resumed run diverged at call 23 and reran 375 of 397 agents. The fork now runs every search first, then dedups and starts every fetch in the order of the scope's angles; the stage waits for its slowest search.
- **The `/deep-research` fork no longer counts a verify vote cast without a web lookup (#666).** Each vote now says whether the verifier read the claim's source or another page with a tool (`sourceChecked`), and the prompt says `false` is honest when tools are unavailable. Each vote without a lookup is rerun once, in a second pass after the first; a vote still without one is not counted. Its claim is decided only when the counted votes settle it whatever each missing vote would have said, at every depth; otherwise it is reported unverified with a reason, which says when a rerun errored. The synthesis prompt, the summary written when nothing is confirmed, and the per-claim log line each tell these claims apart from infrastructure failures, and a claim with both shows both. So a run whose verifiers hit a usage limit no longer passes its completion check. `stats` reports `noLookupVotesFirstPass` and `noLookupVotesAfterRetry`, and `agentCalls` counts the retries. Both fixes take effect only when the fork is reinstalled with `check-deep-research-upstream.mjs --install`, which on Claude Code 2.1.341 cannot read the bundled script today (#663).
- **The `lockfile` family now runs on nested npm packages, and a name-only `allowScripts` key is a warning (#656).** It used to return early unless the root `package.json` declared `workspaces` or `allowScripts`, so a repo with npm packages only in subdirectories, each with its own lockfile, got no check while npm skipped a bumped package's install script. It now runs on every tracked `package.json` (outside `node_modules`) with a lockfile beside it, reporting repo-relative paths. A bare-name `allowScripts` key (`esbuild`, `@scope/pkg`, what `npm install-scripts approve --no-allow-scripts-pin` writes) is no longer a finding: it draws an `allow-scripts-unpinned` warning that the approval covers every version, unless the lock installs nothing at that name, which is a stale-approval finding. A key ending in `@` stays a finding. The handbook notes that `npm install-scripts approve --dry-run` still writes to `package.json` under npm 11.21.

## [0.25.6] - 2026-12-09

A patch release under ADR 0012: it adapts to Claude Code 2.1.337, 2.1.339, 2.1.340, and 2.1.341 by keeping the plugin's interactive skills in the conversation, correcting the `/deep-research` fork check's remedy, updating what the rules say the sandbox and the local `/code-review` do by default, pinning the pr-checks template's `actions/setup-node` at v7.2.0 (#652), and keeping wrap-up's read-only skip from passing after a merged, compacted session (#629), with no rule heading renamed and nothing the branch guard denies changed, so nothing here is the breaking class (ADR 0011).

### Changed

- **The bootstrap, sync, wrap-up, cost-advisor, revise-docs and test-audit skills stay in the conversation.** Claude Code 2.1.337 offers "Run in background" for a running skill in Desktop, cloud and Remote Control sessions, and `background: false` in a skill's frontmatter keeps it in the conversation. Each of these six skills waits for the person before it applies, merges, picks a path, saves an edit, or starts a run, so each now sets it. "Disable model invocation on a skill with side effects" asks for the same flag on any skill that waits for the person at an opt-in gate. Update the plugin to take the skills, and run `house render --apply` to take the rule.
- **The `/deep-research` fork check names the right remedy when it cannot read Claude Code 2.1.340.** Under 2.1.340 the check finds the binary but not the bundled script, and `--install` fails the same way. "Set the model explicitly on every subagent and workflow agent" used to read that as a binary to locate; it now says to keep the installed fork and, to build a new one, point `--binary=<path>` at an older Claude Code binary such as 2.1.337. Run `house render --apply` to take the rule.
- **The sandbox and credential rules say what 2.1.341 changed.** From Claude Code 2.1.341 the sandbox, once on, hides saved SSH, cloud and similar logins from the shell commands it wraps, a default Claude Desktop pauses except with telemetry off, or on third-party providers where Claude Code's own settings turn on the sandbox. "Give an agent, a key, and a token only what one task needs" and the Anchor of "Keep credentials out of the repo, the commit, and the chat" now say so and keep their deny advice, since the change does not cover the file tools or an inherited environment. Run `house render --apply` to take the rules.
- **The review rule names 2.1.341 as the floor for `REVIEW.md` in a cloud session.** Claude Code 2.1.341 fixed the local `/code-review` not following a repository's `REVIEW.md` in cloud sessions, so "Run adversarial review in a fresh subagent with a named lens" now says so. Run `house render --apply` to take the rule.
- **The 2.1.337, 2.1.339, 2.1.340, and 2.1.341 survey is recorded** in `docs/handbook/sources/harness-survey.md`. 2.1.339 asks for no change: house rules already treat auto mode's check as classifier judgment, not a boundary, and already name the model on every subagent call. In 2.1.340, the effort lock for organizations, the accept edits change to `mv`, and the auto mode block on flagged MCP browser actions touch no rule's claim. If you updated plugins under Claude Code 2.1.339, check in `/plugin` that house-rules is still enabled, since 2.1.340 fixes an update that turned some plugins off. 2.1.341's other entries touch no rule's claim.
- `plugins/house/templates/pr-checks.yml` pins `actions/setup-node` v7.2.0, matching this repo's workflows after the Dependabot bump (#652). Dependabot does not scan the templates. Existing adopters keep their file and can copy the `uses:` line.

### Fixed

- **wrap-up no longer skips its full path after a merged, cleaned-up session is compacted (#629).** The read-only skip in `plugins/house/skills/wrap-up/SKILL.md` now also requires that no pull request by this user merged since the session began (`gh pr list --state merged --author @me`), so a session that merged its work, removed its worktree and then lost that memory to compaction still updates the tracker and reports.

## [0.25.5] - 2026-12-03

A patch release under ADR 0012: rule and decision text now says where a plugin added to a claude.ai account runs in cloud sessions, the arming hook arms each house repo under a session folder that is no repository (#639), and the branch guard's floor refusals stop naming a possibly wrong repo (#642). No heading is renamed and the guard's deny set is unchanged.

### Changed

- **Rule and decision text no longer says a cloud session installs no plugin.** A plugin a user adds to their own claude.ai account loads in a cloud session as `<name>@synced` and runs its hooks, in one-repo and two-repo sessions, but only for that account, and its copy is updated by hand (#634). A plugin a repo or local settings declare is still not installed there, so the committed SessionStart entry of ADR 0019 still arms the floor in a single-repo session without it. The hook rule's floor sentence, the branch-guard anchor, the github floor anchor and ADR 0019 now say so. Run `house render --apply` to take the rules.

### Fixed

- **A session started above several clones now arms each house repo directly under its folder (#639).** In a multi-repo cloud session with house-rules on the claude.ai account, the SessionStart payload's cwd is the parent of the clones (`/home/user`), which is no repository, so `arm-git-hooks.sh` armed nothing there. With no `--repo` and a cwd outside any work tree, it now runs itself with `--repo` on each direct child that is a real directory (not a symlink) with a `.git` entry and a `house.json`, one level deep and at most 32. A cwd inside a repo still arms that repo only, and `--repo`, `--probe` and doctor are unchanged. Adopters take it with `house render --apply` or the sync.
- **The branch guard's floor refusals no longer name a repo (#642).** With the shell in one adopted repo and a command aimed at another (`cd /other && ...`, `git -C /other ...`), a refusal from the disable list named the working directory's `house.json`, because the working directory is decided first and its scan reads the whole command. The decision was right; only the name was wrong. The refusal is about the command, so it now names no repo. The branch refusal still names the repo it decides.

## [0.25.4] - 2026-12-03

A patch release under ADR 0012: it moves the plugin's CLI off its `bin/` folder so claude.ai accepts the plugin, adapts to Claude Code 2.1.334 through 2.1.336, and fixes `check:plugin`, two doctor and cost-advisor lines, and a pipe race in `cleanup-worktree.sh`, with no rule heading renamed and nothing the branch guard denies changed, so nothing here is the breaking class (ADR 0011). Upgrading from 0.25.3: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`.

### Changed

- **The substance moved: the `bin/` forwarder is gone, and a SessionStart hook puts the CLI's folder on PATH, so claude.ai accepts the plugin (#634).** claude.ai refuses a plugin with a top-level bin folder. The forwarder in the plugin's bin folder is deleted, and `plugins/house/hooks/cli-path.sh` appends one `export PATH` line for `plugins/house/scripts` to the file named by `CLAUDE_ENV_FILE`, once per file, with no output and never a non-zero exit. `npm run check:plugin` validates the plugin folder itself with `--strict`. You notice nothing in a normal Claude Code session: a bare `house <command>` still works. Antigravity loses the bare command, so the doctor, sync, bootstrap and cost-advisor skills tell a host without `${CLAUDE_PLUGIN_ROOT}` to run `node <plugin folder>/scripts/house <args>` by the plugin's installed path. A resumed session may lack `house` on PATH, untested; `node plugins/house/scripts/house` works anywhere. No version changes in this entry.
- **The auto-compact backstop follows Claude Code 2.1.334's 400K default.** Claude Code 2.1.334 is rolling out an `auto` window that compacts most current 1M models near 400K when no window is set. "Keep a session to one task, and start fresh rather than resume a large idle one" still asks for compaction below the full model window. It now says the default does that on those models, and that where `/autocompact` shows the full window you run `/autocompact <size>` for that model. That command saves per model, and a top-level `autoCompactWindow` loses to a per-model entry in the same file while replacing `auto` on every model without one. Run `house render --apply` to take the rule.
- **A folder's `REVIEW.md` is named as the home for a lens one folder always wants.** Claude Code 2.1.334's local `/code-review` follows `REVIEW.md` files in folders above a committed change, and the hosted review reads one from a protected branch except under test, example, generated, or third-party folders. The adversarial review rule now says so.
- **The hook rule's cloud floor names a plugin saved in the repo's `.claude/skills/`, and plugin hooks keep their paths inside their folder.** Claude Code 2.1.335 loads such a plugin in a cloud session, so "Make a must-hold rule a hook, fail it closed, and test it with real payloads" no longer says a cloud session runs only the hooks in the project's settings, and its mod sentence names a mod saved there too, since the same release loads those in a cloud session. It also asks for every path a plugin hook reads to stay inside its plugin folder: a marketplace install usually copies only that folder, and on 2.1.335 a cloud session fails a hook that reaches above it with `../`, which can block shell commands. The house plugin is not saved there in an adopting repo, so its guard still does not run in a cloud session and the committed SessionStart entry still arms the git-hook floor. Run `house render --apply` to take the rule.
- **The 2.1.334 through 2.1.336 survey is recorded** in `docs/handbook/sources/harness-survey.md`, in two sections that supersede PRs #631 and #632.

### Fixed

- **`cleanup-worktree.sh` no longer reads `grep -q` from a pipe (#636).** shellcheck 0.12.0 flags that shape as SC2337, which failed `npm test`, and under pipefail a SIGPIPE on the writer could flip the check. The three sites now read a captured variable with `<<<`, and a failing `git worktree list` still counts as "not a registered worktree". Adopters take it with `house render --apply` or the sync.
- **`npm run check:plugin` passes again on Claude Code 2.1.336.** That release made `claude plugin validate --strict` fail a plugin with files in its `bin/` folder, because claude.ai refuses one, which turned `npm run verify` and the CI plugin step red. The plugin no longer has that folder (the first entry under Changed), so `scripts/check-plugin.mjs` validates the plugin as it ships, with `--strict`, and fails closed when `claude` is missing.
- **`house doctor` and the cost advisor no longer say a session with no auto-compact window fires near the full model window.** On Claude Code 2.1.334 that is no longer true for most current 1M models. Their no-window lines now name both defaults, since neither knows the running model or whether the rollout reached the session, and they point at `/autocompact <size>` rather than a top-level window. Doctor also says when a set window is above 400K, since that window can raise the trigger on those models. Update the plugin to take it.

## [0.25.3] - 2026-12-01

A patch release under ADR 0012: it adapts to Claude Code 2.1.333, extends the wrap-up skill, corrects a contradictory doctor line and rewords a sync step, with no heading renamed and nothing the branch guard denies changed, so nothing here is the breaking class (ADR 0011). Upgrading from 0.25.2: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`.

### Changed

- **The adversarial review rule names `REVIEW.md` as the home for a standing review lens.** Claude Code 2.1.333's local `/code-review` follows the root `REVIEW.md` on the default branch, as the hosted review already did, so "Run adversarial review in a fresh subagent with a named lens" now says a lens the repo always wants can live there, and calls the lens the native review lacks a per-task one. Run `house render --apply` to take the rule.
- **A scheduled agent run's `--allowedTools` list goes in one quoted value.** Claude Code 2.1.333 can refuse to launch on some lists given as several values, so the Anchor of "Open an issue instead of failing a scheduled run" in the github rule now says so; a run that cannot launch posts no issue either.
- **The 2.1.333 survey is recorded** in `docs/handbook/sources/harness-survey.md`, including why the orchestration defaults do not teach stopping a single workflow agent: the harness restarts a stalled one on its own, and stopping one counts as a failure that reruns it and every later agent.
- **Wrap-up reads `Handoff: CURRENT.md` and `Merge: explicit` from a repo's CLAUDE.md and an optional `.claude/wrap-up.md`; a read-only session stops, and lessons come before the merge (#621, #622).** `Handoff: CURRENT.md` keeps the whole handoff in the gitignored live file in the main checkout, with no tracker comment and no PR section, so the SessionStart handoff pointer finds nothing there. `Merge: explicit` never offers a merge on a plain "wrap up" and counts only a merge word from the same session; a release still asks. `.claude/wrap-up.md` adds steps before the merge decision, after the tracker update and at the end; they never override a house step, so a merge without the owner's word, a red or stuck check, the release question, `--force`, `--allow-unmerged` and the delete-branch rule are unchanged. For every repo, a session that wrote nothing says so and stops, but only when every worktree is clean, nothing is ahead of the default branch, no open pull request comes from their branches, and nothing is running; step 3 now runs any end-of-session review, names the lessons with evidence, and asks once whether to hold a merge for a lesson's edit. One gap is left open as #629. Update the plugin to take the skill. <!-- docs-drift-ignore: a CONSUMER-side file; adopters create it, this repo has none -->
- **The sync skill's step 7b says to run each command on its own in a worktree-isolated session (#620).** Claude Code refuses a grouped command, an `&&` chain or a redirection around git there as too complex to verify that it stays inside the worktree, so the commit message and PR body are built one append per call, then `git commit -F`, `git push` and `gh pr create --body-file` run as separate calls.

### Fixed

- **`house doctor` no longer lists `head-branch-deletion` as unconfirmed while its own line says the setting is on (#623).** Doctor reads the live setting first, and an `on` answer counts the github module's `head-branch-deletion` at-adoption step as met for that run, whether house.json leaves it unconfirmed, declined or deferred. When house.json holds no confirmation, the `head-branch deletion: on` line says the step counts as met by the setting and names `house confirm github head-branch-deletion` to record it. Doctor stays read-only, and `OFF` or `unknown` leaves the step listed as before. Update the plugin to take it.

## [0.25.2] - 2026-11-30

A patch release under ADR 0012: it changes a vendored script, skill prose and a doctor line, with no heading renamed and nothing the branch guard denies changed, so nothing here is the breaking class (ADR 0011). Upgrading from 0.25.1: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`.

### Changed

- **Post-merge cleanup is one call, and `house doctor` reports the live head-branch-deletion setting (#617).** `scripts/house/cleanup-worktree.sh <worktree>` now fetches and fast-forwards a clean default-branch checkout first (re-running itself once if that updated the script), then removes the worktree and branches, then prunes the deleted remote ref; `--dry-run` stays read-only. The wrap-up skill's section 8, the sync skill and the orchestration defaults name that single call, and wrap-up keeps a merged worktree when the owner continues in it or the next branch starts there. Doctor prints `head-branch deletion: on | OFF | unknown` from `gh repo view` when the github module is on. Run `house render --apply` to take the script.

- **The `PreCompact` hook's A/B is recorded; nothing in the hook changed (#608).** Five runs per arm, steered against plugin-disabled, all recalled 8 of 8 planted items: a ceiling, so the test shows no recall gain and cannot rule one out on longer sessions. Every steered summary carried the hook's check-before-trusting line and no unsteered one did. The hook is kept: a tie at the ceiling is not evidence of no effect. The result is in the "Steering the summary" paragraph of `docs/handbook/claude-code.md`.

## [0.25.1] - 2026-11-29

A patch release under ADR 0012: it changes rule prose with no heading renamed, adds a `PreCompact` hook that never blocks, and changes nothing the branch guard denies, so nothing here is the breaking class (ADR 0011). Upgrading from 0.25.0: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`. The `PreCompact` hook ships unmeasured; the steered against unsteered A/B is #608.

### Changed

- **The rewind line stops or waits for the failed attempt's background review before the git check (#612).** A review still running after the rewind could apply fixes after the `git status` check and leave the re-prompted conversation building on changes it does not know about. Run `house render --apply` to take the rule.
- **The rewind line names a background review's fixes and says to revert by hunk (#609).** In "Plan when the approach is uncertain", the list of what the checkpoints did not track now includes the failed attempt's own background review's fixes, and the git undo reverts by hunk, not by file, where the user also edited that file. The bound is unchanged: undo covers only what the failed attempt itself made. Run `house render --apply` to take the rule.
- **Wrap-up's handoff gains a Findings field and stands alone for a fresh session; the claude-code rule says to rewind a failed attempt (#598, #599).** Step 9's Fields list now has Findings: facts a re-run would not cheaply reproduce, each with its source, so the compacted-session paragraph has a field to carry forward. The opening drops "resume has the rest": the handoff serves a fresh session after `/clear`, and resume is the exception for mid-step work on one machine within the cache lifetime. Scope is unchanged. The "Plan when the approach is uncertain" rule gains one sentence: after a failed attempt, `/rewind` to just after the useful reads and re-prompt, with `/clear` after two failed corrections unchanged. The handbook receipt records the vendor guidance and three studies, marked unverified here and on non-Claude models. Run `house render --apply` to take the rule.

### Added

- **A `PreCompact` hook steers the compaction summary toward the wrap-up handoff's fields, and wrap-up learns about compacted sessions (#596; Part of #599).** `plugins/house/hooks/pre-compact.mjs` is registered in `hooks.json` with no matcher, so it fires for manual `/compact`, auto-compact and idle compaction. Claude Code uses a PreCompact hook's stdout as instructions for the summary, so the fixed text asks it to keep exact paths, IDs, SHAs, pull request and issue numbers, commands and error text verbatim, plus the goal and state, findings a re-run would not reproduce, approaches rejected, decisions, the one next step, and a line saying a compaction happened. It never blocks or delays compaction: no decision field, exit 0 on every path including bad stdin, no network, transcript read, file write or state. Wrap-up step 9 now says that a session which began from a compaction summary notes it in the handoff and rebuilds State, Tried and failed, and Decisions from the repo, the pull request and the tracker, and that a wrap-up before a planned break beats auto-compact. Nothing measures steered against unsteered compaction on Claude; the A/B in #596 is open. Run `house render --apply` to take the rule.
- **`house doctor` and the cost advisor now read the auto-compact settings, and the claude-code rule names auto-compact as the backstop (#595, #597).** Doctor prints an `auto-compact:` line (`--json` adds `autoCompact`) saying whether it is on, which of `DISABLE_AUTO_COMPACT` or `autoCompactEnabled: false` turned it off (idle compaction goes with it), and where `autoCompactWindow` or `CLAUDE_CODE_AUTO_COMPACT_WINDOW` sets the window; it is information, and the exit code is unchanged. `cost-report.mjs --advise` reads the same state from the user settings and the environment, and when auto-compact is off or no window is set, the `context-over-200k` next step also offers `autoCompactWindow` below the default, with no token figure. One reader (`plugins/house/scripts/auto-compact.mjs`) serves both. It takes the variables from the settings `env` block when the process environment lacks them, reports any per-model `modelSettings` window as unresolved, printing no number, since it does not know the running model, treats a bare `CLAUDE_CODE_AUTO_COMPACT_WINDOW` under 100000 as ignored, and says a `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` lowers the trigger. The "Keep a session to one task" section gains one sentence: keep auto-compact on, with `autoCompactWindow` below the default, as the backstop for a session nobody wrapped up. Run `house render --apply` to take the rule. The weekly notice and the session line are unchanged.

### Fixed

- **`cleanup-worktree.sh` asks the commit lookup again when it finds no PR at all.** Right after a merge, GitHub's commit-to-PR association lags a few seconds, so the lookup by `HEAD` commit returned nothing and the script refused with "PR states found: none" though the PR had merged. When neither the branch lookup nor the commit lookup has found any PR, the commit lookup is now repeated up to 2 more times, 3 seconds apart (`HOUSE_CLEANUP_LOOKUP_DELAY` sets the delay in seconds). The pass condition, the remote-branch delete gate and the branch lookup are unchanged, and a lookup that stays empty still refuses with exit 3 (#605).
- **`cleanup-worktree.sh` now finds the merged PR of a branch pushed under another name.** A builder's `worktree-agent-<id>` branch shipped with `git push origin HEAD:<name>` has no PR under its local name, so the lookup by branch found nothing and the script refused even when the PR had merged at exactly the worktree's `HEAD`. It now also asks GitHub for the PRs of the `HEAD` commit; that lookup only adds evidence, so a failure of it refuses nothing new, and the pass condition (a merged PR whose head equals `HEAD`) is unchanged. When that lookup alone passes the check, the worktree and local branch are removed and no remote branch is deleted (a note names the PR's head ref), since a worktree at another branch's tip (such as `develop`) would match that branch's merged PR and a remote branch of the local name may hold other commits; a pass by branch name still deletes the remote branch as before (#593).
- **`cleanup-worktree.sh` deletes a remote branch only on an explicit branch-lookup pass, and accepts SHA-256 shas.** The remote step now runs only when `head_pass=1`, set on the exact match (`MERGED` at `HEAD`) from `gh pr list --head`, or by `--allow-unmerged`; any other pass, including one where a loose and an exact match of the same line disagree, removes the worktree and local branch and deletes nothing on the remote. The commit lookup now takes 40- or 64-hex shas, so a SHA-256 repo no longer refuses. A suite test pins the mixed case (an older merged head from the branch lookup, a merged PR at `HEAD` under another ref from the commit lookup) (#602).

## [0.25.0] - 2026-11-28

A minor release under ADR 0012: it carries two changes to what the branch guard denies (#572, #580), which are the breaking class (ADR 0011), so below 1.0 the release takes the minor. It also records the Claude Code 2.1.331 and 2.1.332 survey and carries the entries below. Upgrading from 0.24.0: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`. The guard sees a skill's inline shell command only on Claude Code 2.1.332 or later; 2.1.331 and older ignore that entry and load the plugin's other hooks as before.

### Added

- **`/house-rules:handoff` is now `/house-rules:wrap-up`, and it saves the work instead of only printing a snapshot.** The substance moved: type `/house-rules:wrap-up` from now on; no `handoff` skill is left behind. In order it stops running subagents and jobs, saves every worktree of the repo (commit with a descriptive message, push, confirm nothing is ahead of upstream, a draft pull request if there is none, a stash turned into a commit or reported), brings README, handbook, CHANGELOG and decision records up to date, links pull requests and files next-cycle items (with `Part of` for partial work and a closing keyword only on the finishing pull request), updates a GitHub Project only when the repo's `CLAUDE.md` names one with a `Project: <owner>/<number>` line, removes merged worktrees through `scripts/house/cleanup-worktree.sh` and keeps the rest, and writes a handoff for work that continues: a `## Handoff` section in the pull request description, or a comment on the Linear issue with a one-line pointer in that section for a Linear repo, or a comment on the tracker issue when there is no pull request. Uncommittable detail still goes to the gitignored `CURRENT.md`. A plain wrap-up never merges: when a pull request looks finished it asks you once, yes or no, whether to merge it, and `wrap up and merge` merges without asking (marks it ready, waits for green checks, and never merges past a red one). A pull request that bumps a `plugin.json` version is a release and always asks first, including whether to hold the adopter sync `release.yml` runs after the merge. The `Don't` list and the escape hatches for a missing `gh` or tracker tool stay.
- **A SessionStart hook points a new session at its open handoffs.** `plugins/house/hooks/handoff-pointer.mjs` (matcher `startup|clear`) lists up to five of your open pull requests whose description has a `## Handoff` heading, each with the worktree it lives in, and tells the session to read it with `gh pr view` and run its resume checks before new work. It is silent with no `gh`, no repo, offline, or after its own 3 s timeout, and `HOUSE_HANDOFF_POINTER=0` turns it off. The design read is `research/wrap-up/2026-11-28.md`.

- **`node .house/check.mjs --coload-floor=<n>` lists every co-load set of `n` lines or more.** With it, the second-worst set shows while the worst sits at the ceiling, so a session can choose which lever to pull. `--json` now carries the sets as `coloadSets`. Without the flag, output and exit codes are unchanged (#566).

- **The plugin manifest declares a Claude Code floor, and `house doctor` checks it.** `plugins/house/.claude-plugin/plugin.json` sets `engines["claude-code"]` to `>=2.1.314`, and doctor prints a `claude-code floor` line (`--json` adds `claudeFloor`) comparing it with `claude --version`, or `not checked` when `claude` is not on PATH. Whether Claude Code enforces `engines` at install or load is undocumented (#586).

### Fixed

- **`house doctor` no longer reports `effective branch guard: repo` for a no-op `exit 0` stub, and says what a real repo guard still depends on.** A vendored `no-direct-master.sh` script now counts as `repo` only when it has a substantive line, the checker's own rule; a stub falls through to the `branchPolicy` result and doctor names it as doing nothing (`--json` adds `stubGuardScript`). A real repo guard prints a caveat that the plugin hook also enforces when installed and enabled, and that Claude Code drops the whole `settings.json` on any schema error (#583).
- **`cleanup-worktree.sh` no longer removes a worktree whose work is not provably merged.** It now refuses (exit 3, every reason on stderr, nothing killed) unless the branch's PR is merged with its head equal to the worktree's `HEAD` and nothing but `node_modules/` would be lost; `--dry-run` previews and `--allow-unmerged` skips only the PR check (#584).
- **The branch guard no longer steps aside for a repo-local hook entry Claude Code would reject.** A `.claude/settings.json` whose `hooks.PreToolUse` or `hooks.PreSkillShellCommand` was an object instead of an array, or an array holding a non-object element, an entry with no `hooks` array, or a hook with no valid `type`, counted as a repo-local guard, so the plugin guard deferred to a hook that never runs: Claude Code drops the whole event's hooks when any element is invalid. Only a structurally valid array now counted; the check did not read the fields each hook type needs (#577). The Changed entry below removes the deference altogether (#580).
- **`unfrozen-install` no longer warns on a lockfile-gated install in a workflow that quotes a value in a flow mapping.** A line such as `with: { python-version: "3.14" }` made the checker stop reading the file's plain values, so every `if:` gate was ignored, including the scaffold's lockfile-absent gate. Same-line quoted scalars in a one-level flow collection now read as plain (#564).

### Changed

- **Breaking class (ADR 0011): the substance moved, the branch guard no longer steps aside for a repo-local hook (#580).** Under `branchPolicy: "pr"` the plugin guard now always runs its branch refusals, whatever repo-local branch-guard script or `.claude/settings.json` entry the repo has. On Claude Code 2.1.332 any schema error anywhere in `settings.json` drops the whole file, so neither an entry nor a vendored script proves a repo guard runs, and Claude Code runs every matching PreToolUse hook with the strictest decision winning, so two guards are safe; ADR 0002's migration window is over and no adopter has a repo-local guard. A repo that wants no branch refusals from the plugin sets `branchPolicy: "direct"`. See ADR 0020; `house doctor` still reports `repo` for a guard the repo wires itself (#580).
- **Web research goes to the researcher, not a chain of `web-fetch` calls.** The orchestration defaults' Delegation list now sends any research past one quick page visit to `house-rules:researcher`, and the researcher's description says it also handles web research of more than one page, a search, or a cited answer. Before this, a session asked to "research" something often ran `web-fetch` from the main session, page after page. One quick page visit still stays in the session.
- **Breaking class (ADR 0011): the branch guard's deny set tightens to a skill's inline shell command (#572).** A skill's `` !`...` `` command runs before any tool call, so the guard, wired only on PreToolUse, never saw it, and a skill could commit on a protected branch or unarm the floor unread. `plugins/house/hooks/hooks.json` now also runs the guard on `PreSkillShellCommand`, which gives that command a Bash call's decisions; on that event the guard enforces whatever repo-local entries exist (#580). Needs Claude Code 2.1.332 or later; 2.1.331 and older ignore the entry and load the plugin's other hooks as before. PreToolUse decisions are unchanged.
- **Rule text: a matrix behind a required check, a CPU-bound gated suite, and local scheduled jobs.** These are new sentences in existing rules; no heading changed. github.md: when a required check's job becomes a matrix, the required name goes to one `if: always()` aggregator, since a plain `needs:` job is skipped when a leg fails and a skipped job reports success (#570). testing.md: find out whether a suite is CPU-bound before speeding it up, and shard it before raising its timeout (#569). engineering.md and github.md: a local scheduled job names its interpreter by a version-stable path, and where a silent miss would cost you, it gets a watcher outside itself (#563).
- **`/house-rules:test-audit` recommends findings only first on a large suite, and takes a branch name.** Past `maxAuditors` x 10000 test lines it now recommends `apply: false`, since on a suite that size the build half returned little for its cost and the confirmed list was the product. An optional `branch` arg replaces the default `tests-audit-<date>` for a repo whose branch names need a tracker ID (#571).
- "Treat git state as shared across sessions" (claude-code module) still has a session start its next branch in the same worktree, but now gives the reason as a new worktree's cold prompt cache and a possible rule reload, since Claude Code 2.1.332 stops most repeat sends of CLAUDE.md and rules after a move through the harness's worktree tool. The orchestration defaults now say a new path may reload rules, not that it does.
- `scripts/house/check-deep-research-upstream.mjs` takes Claude Code 2.1.332's bundled `/deep-research` script as its baseline, so the check stops reporting drift. The only change in the native script was one comment line, so the fork it builds is otherwise the same.

## [0.24.0] - 2026-11-21

A minor release under ADR 0012: a checker family tightens, which is the breaking class (ADR 0011), since a repo that commits the setting below now fails `npm run check:house`. It also carries the 0.23.12 survey to adopters, whose 0.23.12 sync was cancelled so they take one sync. Upgrading from 0.23.11: update the plugin as before, run `/house-rules:sync`, then `npm run check:house`.

### Changed

- **The `agent-config` check fails on a committed `sandbox.autoAllowBashIfSandboxed: true`.** Since Claude Code 2.1.325, sandboxed Bash commands follow the normal permission flow by default, and this key in `.claude/settings.json` turns the prompt off for sandboxed commands for everyone who opens the repo. `false` or an absent key passes. To keep it, remove it from the committed file and set it in `.claude/settings.local.json`, or clear the finding with a reason under `modules.claude-code.config.waivers` (`agent-settings`). The rule "Keep the committed settings narrow and the local settings local" names the case in its Anchor line.

## [0.23.12] - 2026-11-21

A patch release under ADR 0012: rule prose only, with no heading renamed and no change to what the guard denies. It records the Claude Code 2.1.327 to 2.1.330 survey; 2.1.329 needed receipts only, since the guard's `onFailure: block` already covers the Code Mode change to failing hooks, and so did 2.1.330, whose skill-model and subagent-fallback changes each give one more reason to name the model on every agent call, as the claude-code module already asks. Upgrading from 0.23.11: update the plugin as before, then run `/house-rules:sync`.

### Changed

- "Run adversarial review in a fresh subagent with a named lens" (claude-code module) says the harness's own `/code-review` now reports only bugs and CLAUDE.md violations on most models, as Claude Code 2.1.328 changed it to, and still asks you to add a named lens and, on every model, a reviewer that flags only correctness and requirement gaps.

## [0.23.11] - 2026-11-17

A patch release under ADR 0012: rule prose and refusal text only, with no heading renamed and no change to what the guard denies. It records the Claude Code 2.1.325 and 2.1.326 survey. Upgrading from 0.23.10: update the plugin as before, then run `/house-rules:sync`.

### Changed

- "Treat git state as shared across sessions" (claude-code module) sends the session's next branch to a fresh worktree from the harness tool when a sandboxed `git switch -c` in a reused worktree fails to update protected files such as those under `.claude`, as it already did when the switch is refused. Claude Code 2.1.325 added a note for a sandboxed `git checkout`, `git stash`, or autostash pull that hits those files and extended the sandbox's `.claude` protection to added directories.
- "Give an agent, a key, and a token only what one task needs" (security module) says a hosted cloud session, which has no command sandbox, starts even when the sandbox is set to fail when unavailable, as Claude Code 2.1.325 changed it to.
- When the git-hook floor (github module) finds neither `jq` nor `node` on `PATH`, its refusal now prints the `PATH` it saw and says that Claude Code 2.1.326 and later create worktrees under a narrower one. Before, a worktree the harness tool fails to create for this reason would give no hint why, because `jq` or `node` works in your own shell. The floor still refuses in that case.

## [0.23.10] - 2026-11-13

A patch release under ADR 0012: a new checker family, a new workflows warning, and reworded refusal text, with no heading renamed and no change to what the guard denies. Upgrading from 0.23.9: update the plugin as before, then run `/house-rules:sync`. One thing can turn a passing repo red: in a repo whose root `package.json` declares `workspaces` or `allowScripts`, the new `lockfile` family fails a lockfile that has drifted from its manifests.

### Added

- A `lockfile` checker family (#550). Where the root `package.json` declares `workspaces` or `allowScripts` and a lockfile is tracked, it compares each manifest's dependency fields with its lock entry, and each `allowScripts` `name@version` with the version the lock installs. `npm ci` and `npm ls --all` accept both kinds of drift. A mismatch is a finding that names the fix (`npm install --package-lock-only --ignore-scripts`, or edit the `allowScripts` version); a lock with no `packages` map warns that it cannot be checked. Elsewhere the family does nothing.
- The workflows family warns when a repo tracks a lockfile and no workflow runs `npm ls --all` (#550). `pr-checks.yml` is written only where absent, so a repo that adopted before the step was added never got it. Waive it as `template-step-npm-ls` with a reason.

### Changed

- The branch guard's two worktree refusals and the git-hook floor's refusal now lead with the harness's worktree tool, since a manual `git worktree add` fails read-only inside the Bash sandbox, and keep the manual command for use outside it (#548). The deploy guard's worktree option says it works only outside the sandbox and points a sandboxed session to its first option, since the worktree tool always makes a new branch and the guard needs `main`. The `test-audit` skill keeps its pinned-commit command and stops on a read-only failure rather than start from another commit.

## [0.23.9] - 2026-11-13

A patch release under ADR 0012: rule prose and a vendored script's baseline, with no heading renamed and no change to what the guard denies. It records the Claude Code 2.1.322 and 2.1.323 survey. Upgrading from 0.23.8: update the plugin as before, then run `/house-rules:sync`. If you use the pinned `/deep-research`, rebuild it once with `check-deep-research-upstream.mjs --install`; `house doctor` reports it stale until you do.

### Changed

- The claude-code rule and the orchestration defaults say a manual `git worktree add` fails read-only inside the Bash sandbox on macOS and Linux, as Claude Code 2.1.323 made it, so the harness's worktree tool is the path there; `/house-rules:sync` says the same at its worktree step. Reusing the session's worktree for its next branch is unaffected.
- The claude-code rule gives a second reason to keep `settings.local.json` gitignored: since Claude Code 2.1.323, a "don't ask again" approval is not saved to a `settings.local.json` that git tracks, and lasts only for the session.
- The `/deep-research` fork's baseline moves from Claude Code 2.1.288 to 2.1.323, whose native script changed how it deduplicates URLs (it keeps the query string, minus tracking parameters). Every model, effort, prompt, and budget pin still applies.

## [0.23.8] - 2026-11-11

A patch release under ADR 0012: rule prose, an optional `house.json` key, a stricter length check and a test bound, with no heading renamed and no change to what the guard denies. Upgrading from 0.23.7: update the plugin as before, then run `/house-rules:sync`. One thing can turn a passing repo red: a `ratchetRaises` entry that clears a file's byte overrun now needs a `bytes` value at or above the file's size.

### Added

- An optional `bytes` field on a `ratchetRaises` entry in `house.json` (#541). A raise clears a byte overrun only when `bytes` is at or above the file's current size; before, a raise recorded only a line ceiling, so after one raise a file's bytes were unbounded. Line ceilings are unchanged.

### Changed

- The claude-code rule tells a session to reuse one worktree for successive branches: after a branch is pushed and the tree is clean, fetch and start the next branch in the same worktree, since each new worktree reloads every path-scoped rule (#532). Where the permission layer refuses that branch switch, the session opens the next worktree through the harness tool instead and does not retry the switch another way (#539). The orchestration defaults say the same, and post-merge cleanup keeps a worktree the next branch already started in.
- Four clauses in existing sections (#531, #533, #534, #535): a hazard that guards an action also goes where the action is taken; the root file names the rule for each external system a session changes, and the session reads it before changing that system through any tool; a work stream's state has one home, and when sources disagree about a live system the session asks or, with no one to ask, changes nothing and reports both; a doc sessions read at start gets a `lengthLimits` entry with `bytes`.
- About 1,800 characters of author-only prose moved from the claude-code rule to its handbook receipts, and the handbook now documents that a path-scoped rule loads on any read or write, with no write-only trigger (#530).

### Fixed

- The four 200 KB guard timing tests get measured headroom, 9000 ms instead of 4500 ms; the old quadratic code took well over 20 s, so a regression still fails (#528).

## [0.23.7] - 2026-11-09

A patch release under ADR 0012: a price row, rule prose, and a survey, with no heading renamed and no change to what the guard denies. It records the Claude Code 2.1.321 survey. Upgrading from 0.23.6: update the plugin as before, then run `/house-rules:sync`.

### Added

- A Claude Fable 5.2 price row in the cost report, the cost advisor, and the idle-cache hold (`plugins/house/scripts/cost-report.mjs`, `plugins/house/hooks/idle-cache-hold.mjs`), with its 2x fast mode, and Fable 5 and Fable 5.1 now count their legacy-model premium against Fable 5.2. Prices are dated 2026-11-09. No role runs on Fable 5.2: the ladder, the default session, and every roster pin stay as they were, and the research note is `research/model-tier/2026-11-09-fable-5-2.md`.

### Changed

- The claude-code rule's floor-under-the-hook line now says a mod you installed that handles `tool.check` answers after the pre-tool hooks and, without managed settings or a Team or Enterprise login as the session's credential, can approve a call a deny rule refused or a hook blocked. The security rule lists a mod beside the hook, the server entry, and the plugin as something that runs with the full access of whoever opens the repo, and says to read what its hooks and mods run before enabling it. The handbook receipts quote the permissions and mods pages.

## [0.23.6] - 2026-11-09

A patch release under ADR 0012: a new advisory hook, CLI additions, and rule prose, with no heading renamed and no change to what the guard denies. Upgrading: update the plugin as before, then run `/house-rules:sync`. Four things change what you see: the weekly cost notice limit drops from $10 to $5; a new `session-cost-line.mjs` hook can print one cost line per session; `HOUSE_COST_ADVISOR=off` silences both; and `house render --apply` adds `Bash(*house uninstall*--apply*)` to `permissions.ask` in each repo's `.claude/settings.json`.

### Added

- A cost advisor, in four parts sharing one pattern table in `plugins/house/scripts/cost-report.mjs` (`advise()`): main-thread turns over 200k context, avoidable idle or model-switch rebuilds, price premiums, and short-TTL rebuilds, each with a next step that leaves the work unchanged. `/house-rules:cost-advisor` runs `cost-report.mjs --advise [--since 30d]`, which always prints a summary of recent usage and the patterns over and below the limit, explains the largest areas and applies a fix only after confirmation. The new `session-cost-line.mjs` UserPromptSubmit hook says once per session when main-thread cost reaches the larger of the limit and this repo's p95 of past sessions (the account's until the repo has 20 sessions, silent until the account has 20); it never blocks and adds nothing to the model's context. `house cost --workflow-estimate <agents>` prints a rough list-price estimate from this account's past workflow agents, or says it has too few past agents, and the orchestration text has the session state it before a workflow without changing the recommendation.

### Changed

- The weekly cost notice now shows only the top row of the advice table, with its dollars, next step, `/house-rules:cost-advisor` and the off switch, and says how the row moved since the previous scan. The default limit drops from $10 to $5: `HOUSE_COST_ADVISOR_USD` sets it, a `HOUSE_COST_CHECK_USD` already set still applies when that is unset, and `HOUSE_COST_ADVISOR=off` silences the notice and the session line (`HOUSE_COST_CHECK=off` still stops the notice). The weekly scan also records 30-day session-cost percentiles for the account and each project.
- `house render --apply` now adds one rule, `Bash(*house uninstall*--apply*)`, to `permissions.ask` in the repo's `.claude/settings.json` (creating the file if absent), so Claude Code asks before `house uninstall --apply` even in auto mode, and `house uninstall --apply` removes it again. It matches command text, so it guards against an accidental run, not a determined one, and another argument order does not match; a dry-run `house uninstall` is not asked about. A settings file not in the 2-space form is left alone with a warning naming the rule to add by hand. Part of #163.
- A repo can opt into Linear as its tracker with a line in its own `CLAUDE.md`; GitHub Issues stays the default and there is no `house.json` key. The handoff skill files next-cycle and deferred-by-decision items in the tracker `CLAUDE.md` names, and a repo using both names the one that receives new items. The claude-code rule says "issue or ticket", the github rule says how a Linear ID and a closing word go in a PR title, and the GitHub chapter of the handbook gains an opt-in section. Research note: `research/linear/2026-11-08.md`.
- `.github/workflows/dependabot-actions-merge.yml` merges Dependabot GitHub Actions bumps in the adopters the package syncs, minor and patch only and once checks are green. It only reports until the repo variable `DEPENDABOT_MERGE_LIVE` is `true`. Part of #199.

### Fixed

- `house render --apply` no longer throws on a read-only `.claude/settings.json` after the plan is written: it warns before writing anything, naming the `chmod` that fixes it, and a file it cannot read is warned about the same way (and refused by `house uninstall` when its SessionStart entry would go). `house disable`'s dry run now lists the settings change `--apply` makes (#516).

## [0.23.5] - 2026-11-08

A patch release under ADR 0012: rule prose and skill text, one CLI retry, and a maintainer script, with no heading renamed and no change to what the guard denies. Upgrading from 0.23.4: update the plugin as before, then run `/house-rules:sync`.

### Changed

- The claude-code rule no longer sends all learnings to auto memory. Personal preferences and collaboration feedback go there, and an operational fact goes to its repo home by PR unless it cannot be committed; `docs.md` gains the test for telling them apart. The handoff section now says the docs promise auto memory to no subagent but a fork, while plugin subagents were observed getting it (#487).
- `/house-rules:handoff` files next-cycle items in the tracker the repo's `CLAUDE.md` names, GitHub issues by default, and keeps detail that cannot be committed in one gitignored `CURRENT.md` per workstream (#488).
- `/house-rules:sync` runs its dry run before creating a worktree and stops when nothing needs syncing (#504). When the loaded plugin is older than the newest cached one, it also offers to continue by running the newer CLI by path (#500).
- `/house-rules:test-audit` gives a rough token range and a lighter path before asking (#501), names a fallback when the session has no scratchpad (#502), and gives a `jq` command for mid-run progress (#503).
- `npm run check:upstreams` counts a row as moved only when a watched path changed, and lists those files with a compare link. A row that moved elsewhere reports as `moved-unwatched`, and anything the check cannot prove stays moved (#199).

### Fixed

- `house changes` and `house doctor` retry the releases call once on a timeout, so a slow first response no longer drops the release notes from a sync PR (#499).

## [0.23.4] - 2026-11-06

A patch release under ADR 0012: rule prose only, no heading renamed, and no change to what the guard denies. It records the Claude Code 2.1.318 and 2.1.319 survey. Upgrading from 0.23.3: update the plugin as before, then run `/house-rules:sync`.

### Changed

- The `/deep-research` fork line of the claude-code rule said only a CLI older than 2.1.305 re-runs finished agents when a run is extended. Claude Code 2.1.318 fixed the same re-run for a workflow resumed after a usage limit, so the line now says a CLI older than 2.1.318 re-runs finished agents in such a resume too. The handbook receipt quotes the changelog line.
- The claude-code rule's scoping check said to confirm a rule defers by checking that `/context` does not list it at launch. Claude Code 2.1.319 trims the table Claude reads from `/context` at the terminal to each list's largest rows, and plain `/context` collapses the memory files list in fullscreen mode, so a short rule that loaded could look deferred. The line now says to read `/context all` yourself. The handbook receipt quotes the changelog line and the memory page.

## [0.23.3] - 2026-11-03

A patch release under ADR 0012: rule prose and header comments only, no heading renamed, and no change to what the guard denies. It records the 2026-11-03 re-survey under Claude Code 2.1.317 and applies the rewords it proposed that the banked facts support. Upgrading from 0.23.2: update the plugin as before, then run `/house-rules:sync`.

### Changed

- The claude-code, docs, engineering, github, testing, database, deployment, llm-output, evals, security and retrieval rules now name the native floor they build on where the re-survey found a claim loose or missing: the resume dialog shows on Pro, Max and Ultra and the rule pins no version; auto memory reaches a fork; bare mode drops hooks, CLAUDE.md and the subscription login; a print-mode run uses a checkout's hooks, env block and servers, so an agent step over an untrusted checkout should leave project settings out; `--max-turns` and `--max-budget-usd` exist only in print mode and bound no wall time; a deny on the platform CLI must cover its `npx` form, and an allow on the deploy script would skip the auto mode classifier's review; the sandbox write-denies `.git/config` and `.git/hooks` where it is on; in an Anthropic-hosted cloud environment a project cloud thread or a multi-repo session applies no repo hooks; the question tool's timeout and an output style do not waive a wait for a yes; and a printed run can end with no structured result. The security rule's credential, config-review and loop-bound lines say what the sandbox, the trust dialog and the print-mode caps do and do not cover.
- The headers of the two cost hooks, the `lengths` and `agent-config` checker families, the managed-header comment in `house render`, and the doctor and sync skills name their native floor. The `agent-config` family is declared an intentional partial duplicate of the trust dialog. The sync skill offers `/reload-plugins` beside a restart when this session runs an old copy.
- The harness audit lists `security-server.md`, which it never classified; a test fails when a module's rule file is in neither of its lists.

## [0.23.2] - 2026-11-03

A patch release under ADR 0012: rule prose only, no heading renamed, and no change to what the guard denies. It records the Claude Code 2.1.316 and 2.1.317 survey, which supersedes PR #494, and corrects what the model rule says an unnamed subagent call's effort defaults to. Upgrading from 0.23.1: update the plugin as before, then run `/house-rules:sync`.

### Changed

- The effort line of "Set the model explicitly on every subagent and workflow agent" in the claude-code rule said a subagent with no effort named inherits the session's. Claude Code 2.1.316 added a subagent effort variable that sets the level for such a call, and 2.1.317 runs a subagent on a different model from the session at that model's saved level or its default instead of the session's. The line now gives the order for a call with no per-call, pinned, or turn effort (a skill's, for example): the variable, then the session's effort on the main conversation's model, then the subagent's own model's saved level or default. The per-model level in user settings, already the rule's floor, now governs an unnamed call below the session unless the variable or a turn effort names one. The plugin's own agents pin an effort and the `/deep-research` fork names one per stage, so neither changes. The handbook receipt records both changelog lines and how the 2.1.317 binary applies them, and `research/model-tier/2026-11-03-subagent-effort.md` holds the role table: no role moves.

## [0.23.1] - 2026-10-30

A patch release under ADR 0012: no heading renamed, no rule file changed, and no change to what the guard denies. The two cost hooks now speak up only for a very expensive rewrite, and the idle-cache hold no longer holds prompts nobody typed (#493). Upgrading from 0.23.0: update the plugin as before, restart Claude Code, then run `/house-rules:sync`. A user who wants the old $0.25 line sets `HOUSE_RESUME_COST_WARN_USD` and `HOUSE_IDLE_CACHE_HOLD_USD` to `0.25`.

### Changed

- The default dollar threshold of both cost hooks rises from $0.25 to $5: `resume-cost.mjs` (`HOUSE_RESUME_COST_WARN_USD`) and `idle-cache-hold.mjs` (`HOUSE_IDLE_CACHE_HOLD_USD`). A $0.25 line fired on nearly every idle return, because about 31k tokens of context on Opus 5.5 at the 1 h write price already cost that much. Both overrides work as before, and `=off` and `=warn` are unchanged. The handbook (`docs/handbook/claude-code.md`) states the new default.

### Fixed

- The idle-cache hold (`idle-cache-hold.mjs`) held prompts nobody typed (#493): a Plannotator "Ask AI" prompt opening `[Plannotator Ask AI]`, and a cross-session message opening `<cross-session-message`. Both now pass silently, beside the task-report and agent-message prefixes. Any other prompt whose first text is a tag (`<` and a letter) or a bracketed label (`[`, a letter, text, `]`) now gets the cost warning as a systemMessage and is never held; `<3 thanks`, `[ ]` and `[1] item` are not letter-led and are held like typed text. Setting `HOUSE_IDLE_CACHE_HOLD_DEBUG=1` appends one line per hold, and per warning given in place of a hold for that reason, to `debug.log` in the hook's state directory (time, decision, the first 80 characters of the prompt); a log that cannot be written changes nothing.

## [0.23.0] - 2026-10-30

A minor release under ADR 0012, because the branch guard can now deny more than before, the breaking class under ADR 0011: it reads the commands the Monitor tool runs. It also records the Claude Code 2.1.311, 2.1.312, and 2.1.314 survey, which supersedes PRs #489 and #490, and carries their correction of what the database rule says `/rewind` misses. Upgrading from 0.22.11: update the plugin as before, restart Claude Code so the new matcher loads, then run `/house-rules:sync`.

### Changed

- The branch guard now names the Monitor tool in its matcher and reads a Monitor call's `command` exactly as a Bash command, so a disable literal such as a `core.hooksPath` write is refused when it arrives through Monitor too. Monitor runs a shell command in the background under Bash's permission rules; Claude Code 2.1.314 began running hooks matched on Bash for such a command; before it, a hook matched on Bash alone never ran for one, and the guard let a call named Monitor through unread. A Monitor call with no `command` (a WebSocket watch) runs no shell and passes. The guard also defers to a repo-local guard for a Monitor call only when that guard's matcher reaches Monitor. `tests/hooks/run.sh` adds ten cases and `tests/smoke.test.mjs` pins Monitor in the matcher.
- "Make a must-hold rule a hook, fail it closed, and test it with real payloads" in the claude-code rule gains one sentence: an adopter's own command guard names Monitor beside Bash in its matcher. PowerShell, which the guard's matcher also leaves out, is a separate gap this release does not change. The handbook receipt records the payload shapes observed under 2.1.314.
- The Anchor of "Back up before a destructive migration, and diff after it" in the database rule said checkpoints do not track what a Bash command changed. The checkpointing page says `/rewind` does undo a Bash command's later changes to a file Claude already edited, and leaves a file only Bash commands changed as it is, and Claude Code 2.1.311 fixed a rewind warning that said otherwise. The Anchor now says checkpoints track only files and leave a Bash-only file as it is; the rule's claim, that no checkpoint holds the database, is unchanged, and the handbook receipt quotes the page.

## [0.22.11] - 2026-10-24

A patch release under ADR 0012: no heading renamed, no rule file changed, and no change to what the guard denies. It fixes five edge cases in how render and uninstall edit the cloud arming entry in an adopter's committed `.claude/settings.json` (#479), and adds handbook links and a documented cloud limit. Upgrading from 0.22.10: update the plugin as before, restart Claude Code, then run `/house-rules:sync`. An adopter whose settings file is not in 2-space JSON keeps its file untouched and gets a warning with the exact group to append by hand.

### Changed

- The handbook now links the decision record (`docs/decisions/`) behind a rule from the section that explains it (ADR 0003, 0006, 0007, 0008, 0013, 0019), so an adopter reaches the reason through the handbook link with no new file in the adopting repo and no change to any rule file (#419).
- The handbook (`github.md`, the branch-policy section) records a known limit of the cloud arming entry: a cloud session with several repositories, or one in a project thread, reads no repository hooks, so the floor stays unarmed there; open one repository per session when its branch policy matters (#483).

### Fixed

- Five edge cases of the SessionStart entry that arms the git-hook floor in `.claude/settings.json` (#479, ADR 0019). A settings file not already in the 2-space form render writes (4-space, CRLF, duplicate keys, a number like `1.0`) is no longer rewritten by render or uninstall: both warn, naming the hook to add or remove by hand, and uninstall refuses so the script is not deleted from under the entry. Render adds the entry only when `scripts/house/arm-git-hooks.sh` is a file house manages in that run, not an unmanaged copy. Uninstall refuses a settings file that is a directory or another non-regular file. Render counts house's command as present only in a SessionStart group with no matcher, an empty one, or `*`; uninstall removes it from every group, matcher-scoped ones too. A test now names the `[tamper]` finding for the vendored script.

## [0.22.10] - 2026-10-24

A patch release under ADR 0012: no heading renamed, one optional config slot added (the minor class ADR 0011 names, which ADR 0012 spends as a patch below 1.0, as ADR 0019 says), and no change to what the guard denies. It is the first release that writes into an adopter's committed `.claude/settings.json`: the sync adds one house-owned SessionStart entry and vendors `scripts/house/arm-git-hooks.sh`, so a cloud session arms the git-hook floor (#351). It also makes `plugins/house/` a Codex and an Antigravity plugin, and stops one long command from timing out the branch guard (#467). Upgrading from 0.22.9: update the plugin as before, restart Claude Code, then run `/house-rules:sync`. To keep the entry out of a repo, set `cloudArming: false` in the github module's config before syncing. A settings file render cannot safely edit (invalid JSON, comments, a symlink) is left untouched with a warning.

### Fixed

- The branch guard (`plugins/house/hooks/no-direct-master.sh`) no longer runs out of its 5 s timeout on one long Bash clause, which it used to refuse on `onFailure: block` (#467). Three quadratic string operations under macOS bash 3.2 now run in linear time. What the guard allows and denies is unchanged, except that a failure inside the new fast path denies with the internal-error reason instead of allowing the call. Known limits: a command over 4 KB holding a SOH byte plus backslashes still takes the slow path, and about 8000 short clauses in one call still take 6 to 11 s. Both fail closed.

### Added
- **Codex as a plugin host.** `plugins/house/` is now also a Codex plugin: `.codex-plugin/plugin.json` points Codex at `hooks/codex-hooks.json`, whose one SessionStart hook runs `arm-git-hooks.sh` to arm the git-hook floor. Without the manifest Codex loaded the Claude Code one and fell back to Claude's `hooks/hooks.json`, branch guard included. The hook runs only once the user trusts it in `/hooks`, and 0.164.0 asks again after each plugin update. The `codex` verdict line in the checker now names the hook, and the sync, bootstrap, and doctor skills give Codex the `node <dir>/scripts/house` form. A release now bumps both plugin manifests (`tests/codex-plugin.test.mjs` fails when they differ). Written against the Codex 0.164.0 source; not run against a live `codex`. The handbook section "Adopting on Codex" has the install commands and the open questions.
- **Antigravity CLI as a render target and a plugin host.** `house.json` `targets` accepts `antigravity`: render writes the same `AGENTS.md` block as `codex` (no `GEMINI.md`), the checker prints a per-target verdict line, and `house doctor` reports it as unverified. `plugins/house/` is also an Antigravity plugin (`.antigravity-plugin/plugin.json`, a root `hooks.json` whose SessionStart hook arms the git-hook floor in each workspace path), and the sync, bootstrap, and doctor skills say to run `house <args>` where `${CLAUDE_PLUGIN_ROOT}` is unset. Nothing was tested against a live `agy`; the handbook section "Adopting on Antigravity CLI" says what is inferred and what to rely on instead.
- **A new hook adopters receive: the committed SessionStart entry that arms the git-hook floor in a cloud session (ADR 0019, #351).** A cloud session installs no plugin, so nothing armed the floor there. The github module now vendors `scripts/house/arm-git-hooks.sh`, byte-identical to the plugin's arming script and covered by the tamper check, and render writes one SessionStart entry into the committed `.claude/settings.json` that runs it with `--repo "$CLAUDE_PROJECT_DIR"`, so it needs no jq. Render creates the file when it is absent; otherwise it adds only that entry, known by its exact command, and leaves every other key and hook as it was. A file that is not a JSON object is not written, and render warns. `modules.github.config.cloudArming: false`, or turning the github module off, removes only house's entry (a file house created stays as `{}`). The script's "not rendered" hint no longer names a CLI path that does not exist when it runs from `scripts/house/`.

## [0.22.9] - 2026-10-24

A patch release under ADR 0012: no heading renamed, no config slot changed, and no change to what the guard denies. It records the Claude Code 2.1.309 and 2.1.310 survey, rewords three rules to match it, adds two checker warnings, and ships the branch guard's process cut so a short command clears its 5 s timeout under load (#460). Upgrading from 0.22.8: update the plugin as before, restart Claude Code, then run `/house-rules:sync`. A repo with a path-scoped rule or a nested `CLAUDE.md` over 40,000 characters now sees a `lengths` warning, and a repo whose `house.json` module config differs from `.house/lock.json` now sees a `manifest` warning (#461); each is a warning, not a finding, and fails no gate.

### Fixed

- The branch guard (`plugins/house/hooks/no-direct-master.sh`) starts about half as many processes per call, so a short git command no longer outlasts its 5 s timeout on a machine slowed by an exec-scanning endpoint agent and gets blocked (#460). What the guard allows and denies is unchanged; the timeout is unchanged. A single very long command can still reach the timeout (#467).

### Added

- The checker's lengths family warns when a path-scoped rule, a rules file under a subdirectory's `.claude/rules/`, or a subdirectory `CLAUDE.md` or `CLAUDE.local.md` passes 40,000 characters (`ON_DEMAND_INSTRUCTION_MAX_CHARS`). Claude Code's memory page says a file that loads on demand past its per-file limit reaches Claude cut to its start, and 40,000 characters is that limit on a 200K context window, the smallest it lists. A line ceiling does not bound characters, so nothing caught this before.
- The checker's manifest family warns when an enabled module's `config` in `house.json` differs from the config `.house/lock.json` recorded at the last render (#461), naming the slots and `house render --apply`. A hand edit to a slot such as `waivers` used to pass `check:house` and surface only when the next sync's render rewrote the lock. It is a warning, not a finding: no verdict reads the lock's modules record (#258), and a stale path set is still a finding. A reordered path-glob slot is not drift, and a lock record with no `config` is skipped.

### Changed

- The docs rule "Split a file only when splitting narrows what loads" now says a nested `CLAUDE.md` or a path-scoped rule over the harness's per-file limit for files that load on demand reaches Claude cut to its start (Claude Code 2.1.309 and the memory page), so keep each short enough that it arrives whole. Before, the rule named a nested instruction file as a way to defer what loads with no mention of the cut.
- The docs rule "Keep files under budget, and raise a ceiling only with a written reason" said the harness skips only a file past its hard size cap, which holds only for a file that loads at launch; it now also names the smaller on-demand limit, and its Anchor names the new warning.
- The claude-code rule "Run adversarial review in a fresh subagent with a named lens" now says `/rewind` restores the files the session had already edited after a background review applies its fixes, and git is the only way back for the rest, as the local review docs state. It said git was the only way back for every fix.

## [0.22.8] - 2026-10-22

A patch release under ADR 0012: no heading renamed, no config slot changed, and no change to what the guard denies. It ships the `adopter-preflight` CI workflow, `house defer` for at-adoption steps planned for later, the `/house-rules:doctor` skill, `house doctor` pin advice that depends on direction, progress logs inside the `/house-rules:test-audit` phases with a `maxReworks` argument, and warning changes: a new `pr-template-section` warning and a memory-index warning that names its fix. Upgrading from 0.22.7: update the plugin as before, restart Claude Code, then run `/house-rules:sync`. An adopter whose pull-request template lacks an enabled module's section now sees a `pr-template-section` warning that quotes the section to paste; it is a warning, not a finding, and fails no gate.

### Added

- The checker's workflows family warns (`pr-template-section`) when the github module is on and the repo's single-file PR template lacks the `## Docs check`, `## Changelog check`, or `## Test check` heading of an enabled docs, changelog, or testing module (#446). Render writes the template only where it is absent, so an adopter with an older template never got a section added later; the warning quotes the section to paste. It is waivable like the other workflows warnings and fails no gate.
- A `/house-rules:doctor` skill runs `house doctor` and explains every line it prints with the next action for each one that is not clean (#444): `house confirm` or `house decline` for at-adoption steps, `house upgrade` then `house upgrade --apply` for a release behind, the `--install` command for a stale `/deep-research` fork, `render --apply` for an unarmed floor, and the plugin update (never `render --apply`) for a pin ahead of the installed plugin. It also lists when `house upgrade` refuses. It is read-only and model-invocable, so "run the house doctor" works outside a sync.
- An `adopter-preflight` workflow renders a pull request's plugin into each of the five adopters read-only and runs the checker gate the release sync uses, so a release the sync would refuse shows red on its PR first (#440). It reads the new `ADOPTER_READ_TOKEN` secret. The `testing` module's config docs now say `testGlobs` adds to `testRoots`, so narrowing the defaults means setting `testRoots`, and the sync skill notes that render drops a default `paths:` glob matching no tracked file.
- `house defer <module> <step-id> --why "..." --until <YYYY-MM-DD> [--ref <url>]` records an at-adoption step planned for later as a `deferred-step` deviation (#448). `house doctor` lists it as deferred until `--until` passes, then back under not confirmed as `(deferral expired <date>)`; `--json` carries `deferred` and `expiredDeferrals`. The checker accepts the new kind, so an adopter's vendored checker needs the sync before `defer` will write.

### Changed

- `/house-rules:test-audit` logs progress inside its long phases (Merge, Refute, Build) and takes an optional `maxReworks` argument, default 2, for the review rework rounds (#449, #450).
- The auto-memory index warning names the fix that clears it (#445). A long line in an index under both the line and byte warn levels is told to be shortened by hand after its detail is in its topic file, not sent to `/house-rules:trim-memory`, which moves lines only while a warn level is exceeded and never rewords one; over a warn level it still names trim-memory, and names the hand fix too when long lines are present.
- The sync skill's step 6 and `CONTRIBUTING.md`'s release section say what a `drift` finding on the `CLAUDE.md` rules table after sync means (#447): a release changed a rule's `paths:`, and the fix is to copy the globs from the vendored rule's frontmatter into the table in the sync PR. A release that changes default `paths:` now says so in its CHANGELOG entry.
- `/house-rules:sync` points at `house upgrade` when the loaded plugin is behind the latest release (#443): step 0 runs the plan, offers `--apply`, and has the user restart and re-run the sync, with the README's "To move a pin" as the manual path. Step 7 no longer restates what each doctor line means and links to `/house-rules:doctor` instead. `house doctor` prints the plugin-enablement caveat once, under the first line that relies on it, where it printed twice (`--json` is unchanged).

### Fixed

- `house doctor` now names a deferral for a step its module no longer declares (`at-adoption deferrals <module> no longer declares`, and `undeclaredDeferred` in `--json`), the deferred line shows the reason and the ref together, and `house defer` replaces an invalid hand-edited deferred-step record for the same step instead of keeping it beside the new one (#455).
- `house doctor`'s pin line now depends on direction (#441). A pin ahead of the installed plugin says to update the plugin (`claude plugin update house-rules@house-rules`, then restart Claude Code) and not to run `render --apply`, which would roll the vendored files back; a pin behind keeps the `render --apply` advice; a version that is not plain semver gets a neutral `differs` line.

## [0.22.7] - 2026-10-22

A patch release under ADR 0012: no heading renamed, no config slot changed, and no change to what the guard denies. It ships the `/house-rules:test-audit` skill, the testing rules and their wider load paths, the `uncovered-root` checker warning, and a `secret-scan` CI fix (#431). Upgrading from 0.22.6: update the plugin as before, restart Claude Code, then run `/house-rules:sync`. Two steps are yours by hand, since render never rewrites an existing file of yours: copy the `secret-scan` job's new command, `--history --rev=HEAD`, into your own `pr-checks.yml`, and add the "Test check" section to your existing pull-request template.

### Added

- A `/house-rules:test-audit` skill runs the #363 test audit on the current repo (#426): a survey of its suites and CI path, auditors over batches of test files (sent back for any range they did not read), one merged candidate list, a refuter that plants a defect against every removal and merge claim, a builder that applies the confirmed list as one commit in a worktree, and an Opus review with up to two rework rounds. It applies the testing rules shipped with the plugin, not the repo's vendored copy, pushes only on an accepted review, and never merges. It writes a branch and spends agents, so it has `disable-model-invocation: true`.
- Three testing rules and two amendments, from a test-maintenance research run (`research/test-maintenance/2026-10-22.md`, 15 of 80 claims verified) and a corroboration pass that fetched independent sources, then the resumed full run (80 of 84 claims verified). New: test behavior through the public interface so a test changes only when a requirement changes; delete a test with the code it covered and prove a test redundant before removing it as a duplicate; fix the test smells that hide what broke, not the ones a detector counts. Amended: the flaky-test rule says the quarantine list is a standing control reviewed on a cadence, allows a retry that records the flake and routes it to the quarantine list, and asks a claimed fix to be confirmed by rerunning, and the coverage rule says to read coverage on the change under review and that a covered line is not a tested line. The full run adds: review a test's smells in the change that adds it; do not shrink a suite by coverage; share test setup only where the shared values do not hide what a test depends on; fix a flaky test's root cause first and give a quarantine an owning team and an exit deadline; and a skipped test names where it does run. No heading renamed. The handbook chapter cites each source with its confidence and caveat, and the inventory gains EXT-119 to EXT-129.
- The `testing` module's default load paths now reach nested and co-located tests: `**/tests/**`, `**/test/**`, `**/*.test.*`, and `**/*.spec.*` replace `tests/**` and `test/**`. Claude Code matches `paths:` globs relative to the directory holding `.claude/`, so the old default never loaded the testing rules for tests kept in a package subdirectory or beside the source. An adopter that sets `testRoots` keeps its value. After upgrading, `/house-rules:sync` re-renders `.claude/rules/house/testing.md` with the new globs and updates `.house/check.mjs` and `.house/lock.json`; the sync's re-render picks up the new globs. The pull-request template scaffold gains a `Test check` line (written only where the file is absent).
- The checker warns (manifest family, kind `uncovered-root`) when a tracked directory below the repo root is named like an enabled module's default root (`src`, `lib`, `scripts`, `evals`, `eval`, `retrieval`, `rag`, `corpus`) and none of that module's rule paths match a file under it, for example a nested `pkg/lib/`. Those defaults stay anchored at the repo root on purpose: Claude Code matches `paths:` from the repo root and has no exclude field, so an any-depth default would also load the rule on reads inside gitignored `node_modules`. The warning names the directory, the module, and the `codeGlobs`, `securityGlobs`, `evalGlobs` or `retrievalGlobs` entry that covers it, and a `deviations` entry of kind `other` whose `what` names both the module and the directory (each as a whole path token, so `pkg/lib2` does not stand in for `pkg/lib`) records that it is deliberately out of scope. Only tracked files count, so `node_modules` and build output never trigger it (#420).

### Fixed

- The CI `secret-scan` job no longer fails on another open PR's blobs. `scan-dist-secrets.mjs --history` read every ref the full-depth checkout fetched but judged them against the checked-out commit's own `.house/secret-allow`, so a waived fixture one PR moved to a new path (its new waiver only on that branch) failed the scan on every other PR. `--history` gains `--rev=<rev>`, which scans only the history reachable from that revision; this repo's job and the `pr-checks.yml` template now run `--history --rev=HEAD`, the history the checked-out commit carries (a pull_request run's merge commit, or the tip of the chosen ref on workflow_dispatch; a branch never opened as a PR is no longer scanned in CI, which a scheduled all-refs scan would cover), with the same rules, 2 MiB and binary skips, and allowlist. `--history` alone still reads every ref, and `--rev` leaves out a blob only a tag points at. An adopter that copied the job by hand adds `--rev=HEAD` (#431).

## [0.22.6] - 2026-10-22

A patch release under ADR 0012: no heading renamed, no config slot changed, and no change to what the guard denies. `house` is on PATH in a session with the plugin enabled; the workflows checks read `${{ }}` expressions with a tokenizer; `house confirm` and `decline` stop refusing a vendored checker that already supports them (#403); `house render` refuses to write through a symlinked managed destination (#406); `house render`, `disable`, `enable` and `uninstall` hold the git-hook floor while the remote keeps the `github` module on (#161); the `github` module ships a content scanner with a pre-commit hook and a `secret-scan` CI job for plans with no push protection (#402); and the cost report warns that subagent usage logged before Claude Code 2.1.307 can be a placeholder. Upgrading from 0.22.5: update the plugin as before (a pinned install runs `house upgrade --apply`), restart Claude Code, then run `/house-rules:sync`. The `secret-scan` job is not added to a `pr-checks.yml` you already have, since that file is yours, so add it to your own `pr-checks.yml` by hand.

### Added

- A content-scanning fallback for plans with no push protection, shipped in the `github` module (Part of #402). `scripts/house/scan-dist-secrets.mjs` gains `--staged` (index content of staged files) and `--history` (every blob on every ref, naming commit and path, linear in history size, refusing a shallow clone), eight named key rules, and a `.house/secret-allow` allowlist of `<path-glob> <rule-name>` lines with a reason comment. Dist mode is unchanged. The new `25-secret-content` pre-commit scaffold runs `--staged`, and the `pr-checks.yml` template gains a `secret-scan` job running `--history`. Behavior change in every mode, dist included: a hit from a caller pattern (`--patterns` or `SCAN_DIST_SECRETS_PATTERNS`) is now named `pattern#<position>`, or by its object `name`, never by its value, so a secret no longer reaches CI logs. A scaffold is written only where absent, so an adopter's existing `pr-checks.yml` takes the job by hand; the `push-protection` at-adoption step and the github rule no longer point at a checksum-pinned gitleaks recipe.
- `plugins/house/bin/house`, a wrapper that runs `scripts/house` with the same arguments and exit code, so `house <command>` is on PATH in a Claude Code session with the plugin enabled. A plugin distributed through claude.ai organization settings may not carry a top-level `bin/`; this one is distributed through its public GitHub marketplace. <!-- docs-drift-ignore: release history; the forwarder no longer exists -->
- `house render --from-source` re-renders every managed file from source in the package's own checkout, for when render refuses vendored files whose source changed after a merge (#167). It works only from that checkout's own CLI and sweeps no orphans.

### Changed

- The cost report's caveats add that subagent usage logged by Claude Code before 2.1.307 can be a placeholder for streamed responses, so its subagent column can be wrong for a window that reaches back past the upgrade (Claude Code 2.1.307 fixed the placeholder; harness addendum of 2026-10-22).

### Fixed

- `house render --apply`, `house enable`, `house disable github` and `house uninstall` refuse to remove the git-hook floor unless the remote's default branch (`origin/HEAD`, else `origin/main` or `origin/master`) sets `modules.github.enabled` to `false` in its `house.json` (#161). Turning the module off in the working tree used to delete the floor at once, so a push to the protected branch met no hook. Land the change through a merged pull request, fetch, then render. `house doctor` with the module off now names a `core.hooksPath` that points at a missing directory.
- The branch-floor test case c23 (`fetch origin master:master`) no longer fails on git before 2.51.0, such as the Claude Code cloud container. Those versions commit the branch and its remote-tracking ref in separate transactions, so the hook refuses, failing safe (git commit `0e358de64`, fixed in 2.51.0). The test now asserts the refusal below 2.51 plus `fetch --atomic` as the working path, and the GitHub handbook documents the limit and workarounds. The floor itself is unchanged.
- The workflows checks read `${{ }}` expressions with one small tokenizer instead of regexes (#232). `event-in-run` now finds the true end of an expression, so a `}` inside a string literal no longer hides event data after it, and `pr-credential` reads a secret as a `secrets` identifier at the start of a property chain. A scalar's lines are now joined into one text, so an expression split across lines is read whole; context and property names match in any letter case, `github['event']` reads like `github.event`, and a single-quoted YAML scalar is unescaped first (#232). A `#` inside a `run` block or a quoted scalar is read as content, not a comment, an unclosed `${{` no longer takes quadratic time, and a finding reports the expression as written (#408).
- `house render` refuses a managed destination that is a symlink or resolves outside the repo, instead of writing through it (#406).
- `house confirm` and `house decline` refuse only when the vendored checker lacks the support code for that command, rather than whenever it differs from the plugin's copy, so a held sync no longer blocks an adopter whose checker already reads `confirmed` and `declined-step`; `house doctor` likewise stops advising a sync first when the vendored checker already reads `confirmed` (#403).

## [0.22.5] - 2026-10-21

A patch release under ADR 0012: no heading renamed, no config slot changed, and no change to what the guard denies. The `database` module is now offered for a repo whose database code sits below the root, its nested-directory warning stays quiet on test fixtures and suggests a `dbGlobs` entry Claude Code reads literally, and `house upgrade` names both scopes when the install and the marketplace entry disagree. Upgrading from 0.22.4: update the plugin as before (a pinned install runs `house upgrade --apply`), restart Claude Code, then run `/house-rules:sync`.

### Changed

- The `database` module is detected from a tracked `db` or `migrations` directory at any depth, not only at the root, at `house init` and in `house render`'s offers; dot, vendored and test-like directories do not count (#388).
- The nested `db`/`migrations` warning skips a directory with `tests`, `test`, `__tests__`, `spec`, `fixtures`, `__fixtures__` or `testdata` above it (#388).
- The warning's suggested `dbGlobs` entry escapes glob characters (`app[1]/db/` suggests `app\[1\]/db/**`), since Claude Code reads `[` in a rule's `paths:` as a bracket expression. The checker and render now read `\x` in a glob as a literal `x`, as Claude Code does (#388).
- `house upgrade` exits 2 with both scopes named when the plugin is installed at one scope and the marketplace entry is at another, instead of saying the plugin is not installed (#386).
- The release workflow passes `--latest` explicitly, true only for the highest published version, so a re-run of an older release run cannot make that version Latest and sync it over a newer one (#389).

### Fixed

- The checker and the CLI no longer read a `git ls-files` listing over 1 MiB as empty, which made the checker print a clean result it had not earned.
## [0.22.4] - 2026-10-21

A patch release under ADR 0012: no heading renamed, no config slot changed, and no change to what the guard denies. `house upgrade` moves the plugin to a release in one command, `house changes` prints the release notes between two pins, and `/house-rules:sync` stops on a stale plugin before it writes anything, then opens the sync PR with those notes. Upgrading from 0.22.3: a pinned install runs `house upgrade --apply` (or moves the pin by hand as the README says) and an unpinned one updates the plugin as before; then restart Claude Code, then run `/house-rules:sync`; run the `--install` command `house doctor` prints if it reports the `/deep-research` fork as stale.

### Added

- `house upgrade [<tag>] [--apply] [--pin] [--allow-downgrade]` moves the installed plugin to a release (default: the latest). Without `--apply` it prints the plan and changes nothing. For a pinned install it backs up the settings file and sets the `extraKnownMarketplaces` ref, then re-adds the marketplace at the tag and updates the plugin, in the order Claude Code accepts. It keeps a symlinked settings file a link, and runs project- and local-scope commands from the repo. An unpinned install is pinned only with `--pin`. On a failure it prints what was done, the backup, the remaining commands, and for a pinned install one rollback line (#364).
- `house changes <from> [<to>]` prints the published release notes after `<from>` up to `<to>` (default: the loaded plugin), oldest first, as Markdown for a PR body. Offline it says where to read them and exits 0 (#366).
- `/house-rules:sync` step 0, before any worktree or render: it stops when the loaded plugin is older than the newest cached version (restart Claude Code), says when the plugin is behind the latest release, and prints the `--install` command for a stale `/deep-research` fork (#365, #367). Step 7b commits with the `house changes` notes as the body and, for `branchPolicy: pr`, opens the PR and merges on the user's word (#366).
- With the `database` module on, the checker warns about a tracked `db` or `migrations` directory at any depth that the module's rule paths miss, and names the `dbGlobs` entry that covers it (#361).

### Changed

- `house doctor`'s `/deep-research` fork line reads the fork under `CLAUDE_CONFIG_DIR` when that is set (so does `--install`), reports a fork built from an older Claude Code native body as stale, and prints only where the claude-code target is enabled (#375).
- The release workflow's sync legs re-check the latest release right before they push and before they merge. A leg whose version is no longer the latest skips, and closes its PR as superseded, so a late sync can no longer roll an adopter back.

### Fixed

- The weekly cost check no longer starts a second scan when parallel startups race for its lock, or when two of them take over an hour-old lock at once, and it writes its state file atomically (#374).

## [0.22.3] - 2026-10-21

A patch release under ADR 0012: no heading renamed, no config slot changed, and no change to what the guard denies. `house doctor` now says whether the installed `/deep-research` fork is current, a `hold-sync` label lets a release ship without syncing the adopters, and three fixes land in the render dry run, the self-host gate and the deep-research verify check. Upgrading from 0.22.2: run `/house-rules:sync`, then run the `check-deep-research-upstream.mjs --install` command `house doctor` prints, since every fork built before this release has no build marker and reads as stale.

### Added

- `house doctor` reports the installed `/deep-research` fork (`~/.claude/workflows/deep-research-tiered.js`) as `current`, `STALE` or `not installed`, with the `check-deep-research-upstream.mjs --install` command when it is not current. `--install` now writes a build marker: a hash of the script that built the fork and a hash of the whole fork minus the marker line, so a fork built by another plugin version, or edited by hand anywhere, reads as stale. A Claude Code update that changes the native body still reads `current`; the script's no-flag run covers that drift (part of #367).
- A `hold-sync` label on the release PR publishes the release without syncing the adopters and opens an `Adopter sync held for vX.Y.Z` issue. `gh workflow run release.yml --ref main -f version=X.Y.Z` runs the held sync later, only while that version is still the latest release, and closes the issue once every adopter leg succeeds. If the run cannot find the merged release PR to read its labels after three tries, it holds the sync rather than guess. A manual run of `release.yml` no longer retries a release: use "Re-run failed jobs" on the push's run (#362).

### Fixed

- `house render` without `--apply` labels a managed file that `--apply` would leave byte-for-byte alone as `unchanged` (`unchanged: true` in `--json`), not `update`, so a dry run on a current tree answers whether anything is pending (#358).
- `tests/render-drift.test.mjs` fails `npm test` in this repo when a module edit was not re-rendered into the vendored copy. Before, the lock hashed only the vendored copy, so a stale copy matched its own lock and `check:house` reported 0 findings (#343).
- The deep-research early-return check (`stats.claims` equals `stats.verified`) applies only when `stats.claims` is above 0; a run that extracted no claims has nothing to verify (#357).

## [0.22.2] - 2026-10-21

A patch release under ADR 0012: no heading renamed, no config slot changed, and no change to what the guard denies. The cost report gains price premiums, context-size bands and a short-cache rebuild count, and the weekly scan retries a crash within an hour; build guidance follows Anthropic's published model split; `/deep-research` settles the verify setting at launch. Upgrading from 0.22.1: run `/house-rules:sync`, then restart Claude Code so the updated SessionStart hook loads.

### Added

- `cost-report.mjs` also shows what fast mode, US-only inference and legacy models (Opus 5 and 4.8, Fable 5, Sonnet 5) added to the list price, each on its own and all three together; main-thread requests and cost by context size (under 200k, 200k to 500k, 500k and over); and how many idle 5-minute-to-1-hour rebuilds were written to the 5-minute cache, with a line on `promptCacheTtl: "1h"` (Claude Code 2.1.242+), whose writes cost more. `--state` carries all three. The weekly startup notice now also fires when the combined premium reaches `HOUSE_COST_CHECK_USD`, still one line per result (#326).

### Changed

- Deep-research claim verification is decided before the fork starts, not offered afterwards. The orchestration text, the claude-code rule and the fork's `whenToUse` have the session ask the verify setting with the depth, each option with its agent count: all claims (`budget.maxVerifyClaims: 500`, which lifts the ceiling) or a stated cap. After the run it checks that `unverified` is empty and `stats.claimsExtracted` equals `stats.claimsVerified` (`stats.claims` equals `stats.verified` on an early return). "All" is 500 rather than a count because a resume with a cap of 42 re-extracted 45 claims and left 3 unchecked; a light run that verified 8 of 42 claims got its extend offer only after the thin report was read. The fork's selection now fills a cap with the claims the answer rests on first: every central claim, then supporting, then tangential, dealt round-robin across angles inside each tier, so a tangential claim from one angle no longer takes a slot ahead of a central one from another; the pick at a smaller cap is still a prefix of the pick at a larger one. Presets and `verifyNote` are unchanged, and extending a finished run with `resumeFromRunId` stays possible (#355).
- The orchestration text's build guidance follows Anthropic's published split instead of Sonnet at high effort first: a build with a clear scope goes to Sonnet at the builder's pinned medium, the call names `effort: "high"` where verification matters or edge cases are likely (a bug fix in existing code) or the build is harder or longer, and Opus is for complex agentic coding (a large refactor, invariants across modules, a multi-hour build, or a Sonnet attempt that failed on reasoning). The "no automated signal" trigger is gone. The debugger stays on Opus, and when it finds no root cause the rule offers the user Fable, which Anthropic names for ambiguous root-cause work; Fable still never runs on a subagent unless the user asks. The handbook's earlier figures are corrected: the 30 to 40 point break-even and the $3.08 against $3.59 arithmetic were wrong or confounded by build size, and a re-measurement over 325 builder runs shows first-verdict REWORK at 49% for Opus 5.5 and 67% for Sonnet 5.5, with the gap concentrated in mid-size builds and Opus costing 2.4 to 6 times as much per build. Effort was untested locally (3 high-effort runs). The note and script are `research/model-tier/2026-10-21-builder-tier.md` and `research/model-tier/scripts/builder_tier.py`.

### Fixed

- A weekly cost scan that dies before writing its result is retried at the first startup after its lock goes stale (about an hour), not a week later (#322).

## [0.22.1] - 2026-10-21

A patch release under ADR 0012: rule and orchestration prose only, with no heading renamed, no config slot changed, and no change to what the guard denies. Upgrading from 0.22.0: run `/house-rules:sync`.

### Changed

- The claude-code rule's model section and the `/deep-research` line of `ORCHESTRATION.md` say that extending a fork run with `resumeFromRunId` reuses the finished calls only from Claude Code 2.1.305, which fixed Workflow resume re-running completed `pipeline()` and `parallel()` agents; on an older CLI the extension re-runs the fork's search, fetch, and verify agents and costs nearly the whole run again, not the extra agents the `verifyNote` counts. Records Claude Code 2.1.305 and 2.1.306 in the harness survey.
- A full re-survey against Claude Code 2.1.306 changed no rule's substance: no rule duplicates or conflicts with the harness. What moved is accuracy. Rule prose across the claude-code, docs, engineering, testing, database, deployment, github, evals, security, llm-output, and retrieval modules, `ORCHESTRATION.md`, the branch guard's header, and the agent-config finding's message now describe the harness as its docs and changelog do, among them: subagents nest by default, so only the roster cannot spawn; the subagent model force variable overrides every pinned model; the sandbox covers shell commands only; a cloud session loads no plugin, so the branch floor is absent there; auto memory is shared across a repo's worktrees; and hosted Code Review never blocks a merge. Each reword was checked against a source line before it landed; the record and the research bank are in `docs/handbook/sources/harness-survey.md` and `research/harness/2026-10-21/`.

## [0.22.0] - 2026-10-21

A minor release under ADR 0012, because the branch guard can now deny more than before (#290), the breaking class under ADR 0011. It also adds two token-cost hooks (`resume-cost.mjs`, `idle-cache-hold.mjs`) and a weekly cost check, the `trim-memory` skill, a session-hygiene section in the claude-code rule, and a tier rule for builds. The `house.json` and `.house/` layouts don't change. Upgrading from 0.21.6: run `/house-rules:sync`, then restart Claude Code so the new hooks load.

### Added

- A `trim-memory` skill shrinks the auto-memory index without losing a fact, and needs no review: it backs up the index, never rewords a line, adds lines for missing or broken links, and only while the index is over its warn level moves whole lines for topics their own files mark closed into an overflow index file, so nothing is removed or reworded and every memory stays one hop away. It restores the backup if its own check fails, and names any line still too long for a person to shorten. The claude-code rule and the memory-index warning now point to it (#323).
- `plugins/house/scripts/cost-report.mjs` reads your local Claude Code transcripts and prints the list-price cost split by model (main thread against subagents) and the cause of each main-thread cache rebuild (model switch, idle over an hour, idle 5 minutes to an hour, no idle gap); `--since`, `--project`, `--json` and `--state` are supported, and prices are dated 2026-10-20. `session-start.mjs` runs it detached once a week on startup and shows one `systemMessage` line when avoidable rebuilds cost at least $10 (`HOUSE_COST_CHECK_USD`), once per result; `HOUSE_COST_CHECK=off` disables it. State is `<config dir>/house/cost-check.json`. It reads transcripts locally and makes no network call. For where tokens went use `/session-report`, and for unused MCP servers `npx -y @rixtay/mcp-usage`.
- The claude-code rule gains a session-hygiene section: one task per session, `/clear` between unrelated tasks, a repo handoff and a fresh start rather than resuming a large idle session, and compacting only while the cache is warm. Its anchor is a new SessionStart hook, `resume-cost.mjs`, matched on `resume|fork`, that warns when Claude Code reports an expired prompt cache and an estimated rewrite cost of at least $0.25 (it needs a Claude Code version that reports those fields, and is silent on older ones and on any malformed input). `HOUSE_RESUME_COST_WARN=off` disables it and `HOUSE_RESUME_COST_WARN_USD` sets the threshold, from the shell or the settings env. It never blocks.
- A UserPromptSubmit hook, `idle-cache-hold.mjs`, covers the session left open and returned to, which the resume hook misses (#321). It reads the idle gap, context size and cache lifetime (1 h or 5 min) from the transcript's last response, and when the cache has likely expired and the rewrite would cost at least $0.25 at list price, it holds the first typed prompt once and says why; submitting it again sends it. It passes background task reports and messages from other sessions silently, only warns on scheduled or `/loop` work (including durable tasks saved in the project's scheduled-tasks file) and outside the terminal client (a `claude -p --continue` run, the IDE, desktop or GitHub Action entrypoints), and never holds a slash command, so `/clear` always works. It is silent after a compaction, for a model missing from its price table, and on any malformed input. `HOUSE_IDLE_CACHE_HOLD=off` disables it, `=warn` warns without holding, and `HOUSE_IDLE_CACHE_HOLD_USD` sets the threshold.
- `house doctor` prints one advisory line comparing the installed plugin with the latest published release of dubbl-a/house-rules (`latest release v0.21.7; installed v0.21.6 (1 behind)`), and the sync skill's report includes it (#305). The pin line compared `house.json` only with the loaded plugin, so a pinned install read "matches" while releases behind. Offline, rate-limited or malformed answers print `latest release: not checked (<reason>)`; the exit code never changes, no response byte is echoed, and a `GITHUB_TOKEN` is sent only to the default URL.

### Changed

- The claude-code rule and handbook describe the resume-cost hook as a complement to Claude Code 2.1.304's native resume warning, which covers Pro and Max plans, rather than as the only resume warning: the hook states the cost in dollars and also warns on API-key and cloud-provider billing, which the changelog does not list for the native one (#333). The hook's behaviour is unchanged.
- The orchestration text's model-tier section no longer says a hard build "may go to Opus"; it says to choose a build's tier by what a miss costs (Opus when a miss is expensive to detect or redo, Sonnet when the brief names files and a checkable success condition, Sonnet at high effort before Opus, plan first if the design cannot be stated), because one adopter's Sonnet-pinned builder ran mostly on Opus through explicit `model` overrides (#324). A probe on Claude Code 2.1.306 showed that an Agent call's `effort` overrides the builder's pinned `effort: medium`, so the rule no longer tells you to check `/tasks` (#344). Measured rework rates (45% of Opus builds against 67% of Sonnet builds at the first refuter verdict) keep Sonnet first. The figures are in the handbook.
- The harness-triage skill (`.claude/skills/adapting-to-harness-updates/SKILL.md`), which maintains this repo, now checks open issues and the mechanisms added since the last addendum against each Claude Code release. Its routine prompt flags a due full re-survey in the email, and this repo's pull request template asks for a harness overlap check on any PR that adds or changes a hook, rule or skill (#328). Adopters receive none of these files.
- The em-dash scan now detects websites and knowledge bases by default and scans their Markdown with the README: an mkdocs `docs_dir`, docusaurus `docs/` and `blog/`, a `.vitepress` parent, astro `src/content/`, hugo `content/`, and any `site`, `website`, `wiki`, `handbook` or `kb` directory, at any depth, with one info line per detected root. This widens the default, so an adopter with em dashes in detected site or knowledge-base content gets new findings and can fix them, exclude them with a reason, or turn detection off with `mode: "off"`, `detect: false`, or `"paths": []` under `modules.docs.config.emDash`. Dot directories, `node_modules`, `vendor` and `third_party` are never claimed.
- The claude-code rule's peer-session section says to launch headless workers with `--name` and a worker prefix, run message-free ones in bare mode, and tell peers once what the workers are named and that they hold no lock (#283).

### Fixed

- The branch guard splits a command into clauses in one `sed` pass instead of eleven bash substitutions, which macOS's bash 3.2 runs in time quadratic in the command's length: a command carrying a 10 KB heredoc took about a minute to check, so the hook's 5 s timeout blocked it with no reason (#290). The split reads the same text in the same order and now runs in linear time; a command with a heredoc of about 50 lines checks in under 3 s where it took 12. It runs under `LC_ALL=C`, so a byte that is not UTF-8, as in a git alias body, no longer stops it partway, and a failing split now denies instead of coming back as clause text. The guard can deny more than before, never less.
- The branch guard no longer splits each clause into words with a here-string, which costs about a millisecond per clause on bash 3.2, so a 200-line heredoc took 5 to 8 s against the hook's 5 s timeout (#314). A one-line clause is now split by word splitting, and a clause that spans lines goes to `read -r -a` itself, so the two paths can't drift apart. A 200-line heredoc and a 72 KB one-line command each check in under 3 s. Behaviour is unchanged: the tests compare the new split with `read -r -a` byte for byte on 25 inputs.

## [0.21.6] - 2026-10-19

A patch release under ADR 0012: the `/deep-research` fork stops refuting faithful quotes from weak sources, the em-dash scan reads untracked docs and its adopter default narrows to `README.md`, and three rule sentences and a README note land. Nothing the guard denies changes, no heading is renamed, and neither the `house.json` nor the `.house/` layout changes. The em-dash default only loosens: a repo that relied on it for CHANGELOG or `docs/` lists those in `modules.docs.config.emDash.paths` to keep them. Upgrading from 0.21.5: run `/house-rules:sync`, then rerun `check-deep-research-upstream.mjs --install`.

### Changed

- The `/deep-research` fork no longer refutes a faithful quote for a weak source (#295). The native verify prompt refuted for "low-quality source for strong claim / marketing fluff", so a correctly quoted named practitioner's opinion went 0-3 and the synthesis reported no guidance. Verdicts now carry a `basis` (supported, weak-source, unsupported, contradicted, outdated); a verifier refutes only when the source does not say the claim, and the tally counts a refute with basis `weak-source` as a surviving vote. The synthesis marks such claims `Weak source` and reports them as opinion, and the run returns a `tierNote` with the content-refuted, weak-source-kept, and rescued counts. Upgrading: rerun `check-deep-research-upstream.mjs --install`.
- The README's "To move a pin" covers a marketplace declared in `extraKnownMarketplaces` with a `ref`: update the `ref` and re-add the marketplace in the same step, since a bumped `ref` alone leaves `known_marketplaces.json` on the old one and Claude Code ignores the marketplace (#306).
- github: every job sets `timeout-minutes` near a small multiple of its normal run time, so a hung job costs minutes rather than the 360-minute default (#298).
- evals: a gate comparing two systems records the mode each ran in and passes only when both ran the mode under test; two identical fallbacks are NOT EVALUABLE (#299).
- The docs rule says the file-level opt-out marker covers drift only, and a verbatim record keeps its punctuation through a `modules.docs.config.emDash.exclude` entry with its reason (#307).
- The adopter default for `modules.docs.config.emDash` narrows to `README.md` (was README, CHANGELOG, and `docs/**/*.md`), since the ban is for the README and for sites or knowledge bases people read, not agent-facing files or verbatim records. It loosens the check, so no adopter's CI turns red; opt a site or knowledge base back in through `emDash.paths` (#307).

### Fixed

- The em-dash scan reads untracked, non-ignored docs as the drift scan does, so a new doc with an em dash fails the local run as it fails CI (#304).

## [0.21.5] - 2026-10-19

A patch release under ADR 0012: a new drift finding, a headroom line, and seventeen adopter candidate rules folded into existing rules as sentences. No heading is renamed, no config slot changes, nothing the guard denies changes, and neither the `house.json` nor the `.house/` layout changes. The new rules-table finding fails a repo whose root `CLAUDE.md` table row has drifted from a vendored rule's `paths:`; one adopter's sync needs its `house/docs.md` row updated. Records Claude Code 2.1.303 in the harness survey, with nothing to adopt (#276). Upgrading from 0.21.4: run `/house-rules:sync`, and fix any row the drift family names.

### Added

- The drift family flags a root `CLAUDE.md` domain-rules table row whose "Loads when working in" globs differ from the `paths:` of the vendored rule file it names (#277). The finding names the globs missing from the row and the extra ones, and says to copy them from the rule file's `paths:` frontmatter. Rows inside a code fence or an HTML comment are ignored. Rows for repo-authored rule files, and rows naming a file that is absent or has no `paths:`, are skipped, because those rows are hand summaries other checks already cover.

### Changed

- The lengths family prints each line-limited file's headroom as an info line, such as `README.md [headroom] 193 of 200 lines`, so a second pull request near a limit is visible in review (#287). Info lines never count: finding and warning totals and the exit code are unchanged.
- Folded adopter-evidence candidates into existing rules, no new headings. engineering: strict argument parsing for a CLI that writes, spends, or calls a model, so `--help` and an unknown flag do nothing (#288). data-pipelines: reading a deletion rule's removals on real data behind structural guards (#293), a live-input census and an accounting invariant for a parser change, and an old path's cleanup rules inherited by a new path (#296, #285). engineering: dating "new since" by first appearance in history (#292), research recommendations as refutable hypotheses (#286). evals: validating everything a spending instrument records before the first paid call (#278), answer-key alternates (#294). database: re-checking a migration number at rebase time, expand then contract, and a writer refusing a newer ledger (#282, #278), and a destructive live test proving its target is not the system of record (#281).
- Seven candidate rules fold into existing rules as sentences, no new heading: on the user's "merge" the session waits for the PR's checks and reports a red or stuck one instead of merging (#291); after merging a PR whose checks ran against an older base, re-run the gate on the merged default branch or require up-to-date branches (#287, rule half); while another agent can write the branch, the session adds a detached checkout at the pinned sha, names path and sha in the brief, and runs the status check there, and the refuter confirms its HEAD matches that sha before reviewing (#297); stop a subagent by message or `TaskStop`, never by killing its children, then take over its work, and a brief's STOP asks it to stop or hand over background jobs (#280); a user ruling relayed by another session is a lead to confirm with the user (#289); a single-writer shared store uses an explicit baton (#284); a hand-off states measurements with sample and run count, labels estimates, and marks interpretations unverified (#279).

## [0.21.4] - 2026-10-17

A patch release under ADR 0012: checker and CLI fixes. The lock's `modules` record no longer decides any verdict, rendered globs are quoted, the env-anchor finding names its fix, an armed-floor check works from a session, and rule-load logs pool per repo. No heading is renamed, no config slot changes, nothing the guard denies changes (its refusal message is reworded only), and neither the `house.json` nor the `.house/` layout changes. Every vendored rule file's `paths:` frontmatter changes form on this sync, from `- docs/**` to `- "docs/**"`, so expect a diff in each one. Upgrading from 0.21.3: run `/house-rules:sync`.

### Added

- `node .house/check.mjs --floor-status [--json]` reports whether this machine's git-hook floor is armed, for a session where `house` is not on PATH (#266). It reads the hooks path with `git config` through child_process, so no command text reaches the guard, and says whether the path resolves to the repo's floor, whether the seven floor files match the lock's hashes (the lock, not the installed plugin), whether the hooks directory equals the tree at HEAD, and whether git is 2.28 or newer. It always exits 0, because a CI runner is never armed. The family run still never reads machine state.

### Changed

- The guard's refusal of a hooks-path spelling now names `node .house/check.mjs --floor-status` as the way to check the floor, and the github rule points a session at it beside `house doctor` (#266). What the guard matches, strips and refuses is unchanged.

### Fixed

- `house doctor` saw a small fraction of the rule-load evidence, because the InstructionsLoaded hook keyed its log by the payload's `cwd`, so every linked-worktree and subdirectory session wrote a log of its own (#160). The hook now keys the log by the main checkout's root, found with `git rev-parse --path-format=absolute --git-common-dir` from `cwd` (its parent when it ends in `/.git`), and falls back to `cwd` when git fails or `cwd` is not in a repo; each line also carries `repo_root` and `cwd`. `CLAUDE_CODE_PROJECT_DIR_NAME` beside `CLAUDE_CONFIG_DIR` still wins. Doctor resolves the same root, also reads existing `<root key>-.claude-worktrees-*.jsonl` logs (only that prefix, so a sibling repo's key is never pooled), and prints how many log files it pooled. Existing logs are neither moved nor rewritten.
- `house render` writes each `paths:` glob of a vendored rule as a double-quoted YAML scalar, and the checker reads quoted and plain items exactly (#271). A bare glob opening with a YAML indicator, such as `- *.mjs`, is invalid YAML, so the harness dropped the whole `paths:` and loaded the rule unscoped in every session; sb-takeover's engineering rule did this, and the next sync fixes it. The drift family now reports a `paths:` item YAML would reject (a bare indicator-led value, an unterminated quote, or text after the closing quote) with its file and line, and says to re-render or quote it. The reader handles plain, double-quoted and single-quoted items only, not general YAML. Every adopter's vendored rule files change on the next sync, in the frontmatter only.
- A hand edit to `.house/lock.json`'s `modules` record can no longer change a checker verdict (#258). The checker carries the package-wide module facts itself, as a generated `MODULE_FACTS` constant: each module's default, its rule files with their path lists, and each path slot's declared default. The disabled-module, zero-rule and stale-config verdicts read those facts and the repo's house.json, expanded the way render expands them, and never the lock's record. A module counts as vendored through the rule files its facts name in the lock, not the `module` label of a lock entry. The stale-render verdict compares the expansion with the `paths:` of the vendored rule files, whose hashes the tamper family verifies: a vendored glob the current paths no longer yield, or a current glob that matches a file the rule does not cover (a slot edited or deleted, a directory added since), is a finding that says to re-render. It no longer needs the lock's recorded config. Regenerate the constant with `node scripts/gen-module-facts.mjs`; a test fails when it differs from the module.json files. Render still writes the `modules` record, now informational: nothing reads it, so a lock from 0.21.3, or one without the record, checks the same. A module in house.json that the checker does not ship is a finding, enabled or not, and a local run warns when the installed plugin's defaults or rule counts differ from the checker's.
- What this protects: the three verdicts above against edits to the lock. What it does not: an edit to `.house/check.mjs` itself (the tamper family reports it, and a reviewer sees it), the lock's `files` list (deleting an entry hides its file from tamper, and a fabricated entry for a rule path is caught only by tamper's hash and missing-file checks), and `detectPaths`, which still only produces warnings. A checker older than the plugin judges by its own module list until `/house-rules:sync`.
- **A fresh adoption resolves the env variables and constants its code reads (#265).** `house init` now says in its plan where `modules.docs.config.haystackDirs` came from, and also looks for `lib`, `app`, `api` and `server`. The `[env/const]` drift finding, when `haystackDirs` is empty, now names that setting as the fix ahead of the `docs-drift-ignore` marker. The docs rule's anchor line no longer implies every backticked token resolves with an empty list. An existing `house.json` is never rewritten.

## [0.21.3] - 2026-10-16

A patch release under ADR 0012: new commands (`house decline`, `house hook add`), honest guard records for a team repo, checker fixes that make a fresh bootstrap pass and give CI the local verdict, and rule clauses following Claude Code 2.1.302 and adopter reports. No heading is renamed, no config slot changes, and nothing the guard denies changes (its refusal message is reworded only). `house.json` gains optional values (`guard.by` `"floor"` and `"remote"`, a `declined-step` deviation kind), and `.house/lock.json` gains a `modules` key without any change to the layout of `.house/`. Upgrading from 0.21.2: run `/house-rules:sync`, which writes the new checker and the lock's `modules` record together.

### Added

- `house decline <module> <step-id> --why "..."` records an at-adoption step the repo decided not to do (#247). It writes a dated `declined-step` deviation naming the module and step, and `house doctor` lists the step as declined, with the date and reason, instead of not confirmed, so the not-confirmed list can be emptied. The checker validates the record's shape and that its module is in `house.json`. Like `confirm`, it refuses until the vendored checker is the plugin's. Confirming a declined step later still works and wins; the decline stays in `deviations` as history.
- The refuter agent has WebFetch and WebSearch (read-only) and a document-review report shape: per-claim CONFIRMED, REFUTED, or UNVERIFIED verdicts, each with a quote and URL, and no TESTS line (#253).
- `guard.by` in house.json accepts `"floor"` and `"remote"` besides `"plugin"`, for a team repo where the plugin is not installed for every contributor (#246). `"floor"` names the vendored git hooks plus remote branch protection: the checker's guard family then makes a missing or partly vendored floor, or the github module off, a finding instead of a warning. `"remote"` names the server alone: the checker cannot see branch protection, so it takes the record on trust, prints an info line saying so, and drops the absent-floor warning; a partly vendored floor stays a finding. Both need `decided` and a non-empty `why`. `house doctor` shows which value was recorded and, for `"floor"`, whether this machine is armed. The bootstrap skill says which fits a solo repo and which a team repo.
- `house hook add <file> [--name NN-name] [--stage pre-commit|pre-push] [--repo <path>]` installs an adopter-owned hook under `.githooks/<stage>.d/`, which a session cannot write (#248). It refuses the house-owned `10-` and `20-` prefixes, an existing file, a non-regular file and a destination outside the repo, sets the execute bit, and re-arms. The floor reads as unarmed until the file is committed.

### Changed

- "Quarantine model output until a human moves it" in the llm-output rule scopes auto mode as the built-in starting mode to an interactive terminal or VS Code session. Claude Code 2.1.302 starts `claude -p` and Agent SDK sessions with no permission mode in `default` on third-party providers, with telemetry off, or on a fresh install, so a printed run no longer starts in auto mode by default. The "Treat silence as not approval" receipt in `docs/handbook/llm-output.md` records the change.
- The harness survey records Claude Code 2.1.300, 2.1.301, and 2.1.302.
- The review rule and the session-start orchestration text now say a must-fix names a concrete failure, that added machinery is a cost the fix must justify, that the refuter names the simplest fix, and that a simplification pass keeping the safety core, then a check scoped to it, is an option to offer the user when rounds keep adding machinery (#254).
- The branch guard's refusal for text that only mentions the hooks setting now names the route that needs no round trip: write the text to a file and pass its path, or give the user a fenced block (#248). What the guard refuses is unchanged.
- `plugins/house/templates/pr-checks.yml` pins `actions/setup-node` v7.1.0, matching this repo's workflows after the Dependabot bump (#242). Dependabot does not scan the templates. Existing adopters keep their file and can copy the `uses:` line.
- The github rule and its `push-protection` at-adoption step name a content-scanning fallback for a plan that refuses push protection: a checksum-pinned scanner in CI over full history plus a staged-content pre-commit hook. It is a handbook recipe an adopter opts into, not a scaffold (#250).
- `plugins/house/templates/pr-checks.yml` runs `npm ls --all` after the install, where a lockfile is committed, and this repo's `verify` script and workflow run it too. An adopter saw `npm ci` accept a stale nested lockfile entry a grouped Dependabot bump left behind; `npm ls` exits non-zero on `invalid` or `missing` (#255). The scaffold is written only where absent, so an existing adopter copies the step by hand. A repo with a pre-existing invalid entry fixes it first or records a deviation, or the step fails from day one.
- The security module's `credential-deny` step now says "user settings, or the committed project settings for a shared repo", and `plugins/house/templates/settings.json` carries the credential-path `Read` denies (`.env`, `.env.*`, `.dev.vars`, `secrets/`, `credentials/`). They cover the Read tool, not a shell command that prints the file. Render still never writes the template, and `.env.*` also denies `.env.example`; the handbook security chapter says how to keep it readable (#249).

### Fixed

- `cleanup-worktree.sh` no longer prints the manual `gh api -X DELETE` command after `gh pr merge --delete-branch` has already removed the remote branch. It checks `git ls-remote` first, treats a 404 or 422 from the DELETE as already gone, and hands over the command only for a real refusal (#252).
- The bootstrap skill no longer says to write `"detect"` for a module's `enabled` (#243). The checker accepts only booleans, so the skill now proposes what `house init` writes, or leaving an undecided module's key out so the detect warning fires once its `detectPaths` match.
- The checker reaches the same verdict in CI as on a machine with the plugin (#244). Render now writes each module's default, rule count, config, and requested paths into `.house/lock.json` under `modules`, and the lock decides whenever it exists, so the disabled-module and zero-rule checks run without the plugin and do not turn on which plugin version is installed. An installed plugin that disagrees with the lock is a warning. A lock with no module record, or a disabled module when no source of defaults is reachable at all, is a finding that says to re-render. A `house.json` module key the rendering plugin does not ship is a finding that says to re-render if the installed plugin ships it, and otherwise to remove or correct the key.
- A fresh repo reaches a clean gate (#245). An enabled module whose paths are all its own defaults and match no tracked file yet, such as `testing` before the first test, is now a warning; it becomes a finding once a default path matches and the rule was not re-rendered. Paths the adopter wrote in `house.json` that match nothing stay a finding. So does an enabled module's `house.json` config edited since the last render, whether or not it vendored rules; reordering a path-glob slot does not count as an edit.
- The drift scan reads untracked docs that are not ignored (#251), so a broken anchor in a new doc fails locally before CI sees it. What a doc names still has to be tracked: a path that is on disk but not yet added is a finding whose message says to `git add` it.

## [0.21.2] - 2026-10-14

A patch release under ADR 0012: one evals rule Anchor and its handbook receipt; no heading is renamed and nothing the guard denies changes. Upgrading from 0.21.1: run `/house-rules:sync`.

### Changed

- The evals rule "Report NOT EVALUABLE and NOT MEASURED rather than a fabricated zero" names how Claude Code 2.1.299's eval runner scores a run that ends on an API error: 0, without grading it, while failing the suite. The runner no longer passes such a run, but its zero is still not a measurement, so treat that run as NOT EVALUABLE and rerun it rather than averaging it in.
- The harness survey records Claude Code 2.1.299.

## [0.21.1] - 2026-10-09

A patch release under ADR 0012: one Claude Code rule clause, one orchestration sentence, and two handbook receipts; no heading is renamed and nothing the guard denies changes. Upgrading from 0.21.0: run `/house-rules:sync`.

### Changed

- The Claude Code rule's model-floor line and the orchestration defaults say to leave the workflow subagent model variable that Claude Code 2.1.296 added unset where a tiered workflow runs: unlike the subagent model variable, it replaces every workflow agent's model, a named one included, so it would run the `/deep-research` fork's tiered stages on one model.
- The handbook's Sonnet 5.5 receipt corrects its cache-read price to 5 percent of input ($0.10 per Mtok), as Claude Code 2.1.296 and the models overview now give it.
- The harness survey records Claude Code 2.1.296.

## [0.21.0] - 2026-10-08

The branch guard now refuses a call when it cannot decide in time, which tightens what it denies, the breaking class, so this is a minor release under ADR 0012. Upgrading from 0.20.6: run `/house-rules:sync`; the guard's new behavior needs Claude Code 2.1.295 or later, and an older CLI ignores it.

### Changed

- The branch guard fails closed at the harness level too (Claude Code 2.1.295). Its entry in `plugins/house/hooks/hooks.json` sets `onFailure: "block"`, so a guard that cannot start, runs past its five-second timeout, or exits with an unexpected code refuses the call instead of letting it through, which is the gap #157 records for a very long command. The guard's own denials, which name a reason, still come first, and `tests/hooks/run.sh` pins both the setting and the scan budget under the timeout. This applies in every repo, including one that never adopted house: there a Bash command of several hundred KB that names git can now be refused with no reason, where before it ran. ADR 0018 records that choice and amends ADR 0002, whose promise of no change in such a repo already gave way for a missing `jq`.
- The Claude Code rule's "Fail it closed" line tells a guard to set `onFailure` to `block` and keep its own denial, which names its reason and holds on a CLI that ignores the key.
- The harness survey records Claude Code 2.1.295.

## [0.20.6] - 2026-10-08

A patch release under ADR 0012: one testing-rule clause, a shorter install, and a README pin that is now tested; nothing the guard denies changes. Upgrading from 0.20.5: run `/house-rules:sync`.

### Changed

- The testing rule teaches the `verify` skill name: a repo that ships its check as a project skill names it `verify`, and Claude Code 2.1.286 then tells Claude to run it before each commit, docs-only and tests-only commits excepted.
- The install is one command (Claude Code 2.1.292): the README pins it, `claude plugin install house-rules --marketplace dubbl-a/house-rules#v0.20.6 --scope user`, and the bootstrap skill and `house` wiring output print the same command without a tag, which follows the default branch.
- The harness-update skill and its routine now adopt what a Claude Code release offers, not only guard against it: a fifth disposition, OPPORTUNITY, is built in the update's pull request (larger ones with tests), a release with nothing to adopt is a comment on one rolling `Survey pending` issue instead of a pull request, and the routine's email is a plain-language briefing. Maintainer-side; nothing an adopter receives changes. A catch-up pass over 2.1.284 to 2.1.294 produced the two changes above and #236.
- The harness survey records Claude Code 2.1.294: a fix to `prompt` and `agent` hooks this package does not use, so no rule changes (#235).

### Fixed

- The README install pin sat on v0.20.3 through two releases. `tests/readme-pin.test.mjs` now fails when a pinned tag differs from the plugin version.

## [0.20.5] - 2026-10-07

A patch release under ADR 0012: an additive optional `args.efforts` and two prompt sentences in the `/deep-research` fork, a new workflows check that warns and never fails, and docs; nothing the guard denies changes. Upgrading from 0.20.4: rebuild the fork with `check-deep-research-upstream.mjs --install`; a pull-request workflow that holds a credential now prints a `pr-credential` warning, which a `modules.github.config.waivers` entry clears.

### Fixed

- The `/deep-research` fork no longer lets the scope agent run the searches itself (#230). A run sat in Scope for 20 minutes while the scope agent, inheriting the session's `max` effort, ran 15 web searches. The fork now pins an `effort` on all five stages (an `EFFORTS` map, medium except synthesize at high, overridable through `args.efforts`) and tells the scope and synthesize agents not to call any tool. The rebuild refuses unless each prompt anchor matches exactly once, and the fork returns an error for an `args.efforts` level the Workflow runtime does not take.
- A `ratchetRaises` entry no longer lets a file grow back after it shrank (#231). Any raise whose `to` covered the file applied, so an old one let a trimmed file regrow to it silently and the checker wrote the higher ceiling. A raise over the line limit now applies only while its `from` equals the file's ratchet entry, or its configured limit when it has none.

### Added

- The workflows family warns when a workflow triggered by `pull_request` or `pull_request_target` reads a secret other than `GITHUB_TOKEN` or grants a `write` permission (`pr-credential`, #160). The github rule asks for a credential-free pull-request gate, and nothing checked it. The check is line-based and judges the file as a whole, so a job kept off pull requests by its own `if:` needs a waiver; `docs/handbook/github.md` states the limits, and #232 tracks reading expressions with a tokenizer.

### Changed

- The README says the git-hook floor and the PreToolUse hook catch mistakes and the remote's branch protection stops a determined session (#161). ADR 0013's residue entries for #161 gain the `remote.origin.url` rewrite and name the CLI paths, and `SECURITY.md` no longer says ADR 0013 omits them.
- The upstreams ledger re-reads ai-rulez and packmind (#207). ai-rulez v5 now has a content lock and `paths`-scoped rules, the two reasons it was not adopted, so its row says the case is open for review; nothing is adopted. packmind's change is a command rename.

## [0.20.4] - 2026-10-07

A patch release under ADR 0012: lowering the Node floor cannot break an adopter, and ADR 0011 lists only raising it as the breaking class. Upgrading from 0.20.3: nothing required; Node 22 or newer now works.

### Changed

- The Node floor is back at 22 (`engines` in `package.json` and `package-lock.json`, `.nvmrc`, the `pr-checks.yml` template, README, CONTRIBUTING, `docs/handbook/evals.md`, the guide page). 0.20.0 raised it to 26 with no technical reason: the package uses only Node built-ins, the full suite passes on Node 22, Node 22 is Maintenance LTS until 2027-04-30, and GitHub's ubuntu-24.04 runner defaults to Node 22. CI now tests on Node 22 through `.nvmrc`. The floor moves to 24 when Node 22 reaches end of life.
- The Vercel guide site is retired: the README link and the release step are removed, and `site/index.html` stays in the repo unpublished.
- The README and the guide page are rewritten for clarity.
- The harness survey records Claude Code 2.1.293 (#226): Haiku 5.5 becomes the default Haiku model on the Anthropic API, with effort levels, and a single-file `cat`, `head`, `tail`, `sed -n`, or `grep` through Bash now loads a matching path-scoped rule. Both are complements recorded in the handbook; no rule text changes. The handbook also corrects Sonnet 5.5's Claude Code default effort to medium.

## [0.20.3] - 2026-10-07

A patch release under ADR 0012: a reword that cites a new native floor after the Claude Code 2.1.290 to 2.1.292 survey; nothing the guard denies changes.

### Changed

- Off-roster agent calls name their effort through the Agent tool's new `effort` parameter (Claude Code 2.1.292), with the per-model level in user settings kept as the floor; the claude-code rule, the orchestration defaults, and the handbook receipt say so. Roster agents keep their pinned effort, since the docs do not yet say whether a call-level effort overrides an agent's frontmatter.
- The harness survey records Claude Code 2.1.290, 2.1.291, and 2.1.292: no duplicates, no conflicts, one complement reworded (#217).

## [0.20.2] - 2026-10-05

A patch release under ADR 0012: lifecycle fixes that restore behavior the commands already promised; the guard changes message text only, nothing it denies.

### Fixed

- Lifecycle follow-ups (#167): `house confirm` on a hand-edited vendored `.house/check.mjs` says render refuses it and names `house render --apply --force-managed .house/check.mjs`, asking the same check render uses even when the lock has no entry; `--force-managed` may be given more than once to force several hand-edited managed files in one run, and a flag where its path should be is refused instead of aiming render at the current directory; the guard's refusals for `.githooks/` and the git directory say render restores the floor only while the github module is on (message text only, no allow or deny changes); `house enable --apply` on a protected branch or a dirty working tree is pinned by tests (it writes the working tree only and keeps uncommitted edits).

## [0.20.1] - 2026-10-05

A patch release under ADR 0012: two fixes that restore behavior the package already promised, a refusal message, and reworded orchestration defaults; nothing the guard denies changes.

### Changed

- Orchestration defaults: anything handed to the user to copy (a command, a reply, a config snippet) sits alone in a fenced block so `/copy` lifts it whole, since terminal selection breaks wrapped lines. When the user says merge, the session merges and then cleans up (worktree, local branch, prune, default branch pulled), each a separate plain call; a merge is not a deploy, so a deploy is offered only where the repo names one; and the session hands the user a command only for what it cannot run.

### Fixed

- A moved repo re-arms itself: the arming script replaces a local `core.hooksPath` that names a `.githooks` which is not a directory, and doctor reads that verdict from the arming script's probe, so its advice matches what `house render --apply` does. The branch guard's disable-list refusal now says to hand a read-only or text-carrying command to the user instead of rephrasing it (#208).
- Dated fields in `house.json` accept only real calendar dates: `2026-13-45` and `2026-02-30` passed the shape-only check and are now findings (#167).

## [0.20.0] - 2026-10-04

The Node floor rises from 22 to 26, the breaking class, so this is a minor release under ADR 0012; the deep-research fork's launch, verify, and cap fixes and a stricter JavaScript twin check ride along.

### Upgrading from 0.19.0
Move to Node 26 (`node --version` shows what you run). Optionally add a `.nvmrc` and read it in workflows with `node-version-file: .nvmrc`. A `pr-checks.yml` scaffolded earlier keeps `node-version: 22`; change it to 26.

### Changed
- **Breaking class (ADR 0012): the Node floor rises from 22 to 26.** `engines.node` is `>=26`, the README, CONTRIBUTING, and guide site state 26, and the `pr-checks.yml` scaffold sets `node-version: 26`. Adopters run `node --version` to check; scaffolds written earlier keep their `node-version` line and should change it. The package's own CI and development read Node from `.nvmrc` through `node-version-file`.

### Fixed
- **Checker: the unreferenced-script twin needs evidence for JavaScript (#178).** A same-named `.mjs`, `.js`, `.cjs`, or `.ts` file is a twin of the vendored script only when it shares at least one exported name with it, so an unrelated program that happens to share a basename no longer draws the warning. Other file types keep the basename rule.
- **The deep-research fork is run from a scratchpad copy (#139, ADR 0011).** The Workflow tool refuses a `scriptPath` outside the working directory, an added directory, or the session scratchpad, so running the fork at `~/.claude/workflows/deep-research-tiered.js` failed. The session-start text, the claude-code rule, the checker's `--install` message, and the fork's `whenToUse` now say to copy the fork into the scratchpad and run the copy by `scriptPath`, stating the depth. Rule content only for the rule; rerun `check-deep-research-upstream.mjs --install` to pick up the new `whenToUse`.
- **The deep-research fork verifies claims across every search angle (#139).** The fork took the global top `maxVerifyClaims` claims by importance and source quality, so two angles with strong sources could take every slot and the rest went unverified. `--rebuild` and `--install` now patch the selection to deal the slots round-robin across angles (a claim's angle is the search angle that found its source), each angle keeping the native order, and the rebuild refuses if the native selection no longer matches exactly once.
- **The deep-research fork scales its verify cap and can extend a run (#139, ADR 0011).** Two preset fields, `minPerAngle` and `maxVerifyCeiling` (light 2 and 12, standard 3 and 25, deep 4 and 40), set the cap to the preset lifted to a floor per angle that produced claims, clamped to the ceiling; `args.budget` overrides all three, and an explicit `maxVerifyClaims` lifts the ceiling to match, so a request above it is honored rather than clamped; and the depth log states the ceiling-based worst case (standard at most about 102 agents, up from about 70). A run that still drops claims logs and returns `verifyNote`, saying how many it verified and how to extend the same run with `resumeFromRunId`, the original args unchanged, and a larger `budget.maxVerifyClaims`, with the extra agent count; the selection is deterministic, so the extension reuses every verify call already made. The claude-code rule and the session-start text say to offer that extension to the user and not start it unasked.

## [0.19.0] - 2026-10-04

Six checks that warned now fail (five workflow and agent-config checks, each clearable with a recorded waiver, and a docs opt-out marker with no reason), and the branch guard refuses a command glued to a message value; the security module splits into agent and server-code rule files, the deploy guards lose friction with a pull-request CI fallback, the dependabot.yml scaffold splits its cooldowns, rules are trimmed, the checker raises fewer unactionable warnings, and release tags are no longer signed. Minor under ADR 0012: the checks and the guard's deny set tighten (the breaking class); rule content also changes (ADR 0011).

### Upgrading from 0.18.0
After `/house-rules:sync`, run `npm run check:house` and fix or waive what now fails: `unpinned-uses`, `no-permissions`, `event-in-run` and `pr-target-checkout` (clear with a reason under `modules.github.config.waivers`), `agent-settings` (under `modules.claude-code.config.waivers`), and any whole-file `docs-drift-ignore-file` marker with no reason (add a reason after its colon). Scaffolds are written once and not rewritten: in `.github/workflows/pr-checks.yml` set `actions/checkout` to v7.0.1 and `actions/setup-node` to v7.0.0, and copy the cooldown block from `plugins/house/templates/dependabot.yml` into your `dependabot.yml` (npm: 3 days patch and minor, 7 major, `@anthropic-ai/*` exempt; GitHub Actions: 3 days). If you set `securityRoots` to agent-config paths, move them to `securityAgentRoots`.

### Added
- **Render names each module that ships but is neither on nor detected (#176).** One line, such as `available   not enabled here: evals, retrieval, security (enable with: house enable <name>)`, lists every module whose default is `off` or `detect` that is not enabled and did not detect, so a module whose signal lives where `detectPaths` does not look is no longer silent on sync. A module the adopter set to `"enabled": false`, or declined with a recorded deviation, is not listed, and nothing prints when the list is empty. `render --json` gains an `available` array.
- **Checker: an unreferenced vendored script is named (#178).** The `manifest` family warns when a lock-recorded `scripts/house/` script is referenced by no `package.json` script, workflow, or other tracked file and a tracked file outside `scripts/house/` has the same basename, naming that file. No twin, no warning.
- **Checker: skill size defaults.** The `lengths` family warns on a `SKILL.md` body over 500 lines (Claude Code's documented ceiling) when no `lengthLimits` entry covers it, and on a skill whose `description` plus `when_to_use` passes 1,536 characters, where the harness truncates the listing silently.

### Changed
- **Breaking class (ADR 0012): the branch guard's deny set tightens for a command glued to a message value (#154).** The strip that picks which checkout a Bash command is decided against ended a bare `-m`, `--message`, `-F`, `--file` or `-c` value only at whitespace, so `git status -mx|git commit -m x` (and the `;`, `|&` and quoted `-m "x"|` shapes) lost the commit with the value and let it land on a protected branch in an unarmed repo. The value now ends at an unquoted `&`, `;`, `|`, `<` or `>`, after a quoted span too, so these shapes are refused. A value holding `$(`, a backtick, `<(` or `>(` keeps the whitespace end from that point, so a path or `cd` inside a quoted value or a substitution, nested ones included, still cannot steer which checkout is decided; a command glued behind such a value, such as `-m "$(cat msg)";git commit`, is still unseen by the text scan, as before, with the floor behind it in an armed repo.
- **Breaking class (ADR 0012): six checks are failures now, not warnings (#160, #166).** `unpinned-uses`, `no-permissions`, `event-in-run`, `pr-target-checkout` (the `workflows` family), `agent-settings` (the `agent-config` family), and a whole-file `docs-drift-ignore-file` marker with no reason (the docs drift family) now exit the checker non-zero, so `npm run check:house` and a CI step that runs the checker go red on a repo that had them as warnings. Fix each, or clear a workflow or agent-settings one with a recorded reason under `modules.<github|claude-code>.config.waivers`; add a reason after the colon of a bare opt-out marker. Every other check keeps its severity.
- **The scaffold's action pins move to v7.** `plugins/house/templates/pr-checks.yml` now pins `actions/checkout` v7.0.1 and `actions/setup-node` v7.0.0, matching this repo's workflows (Dependabot does not scan the templates; a test now holds them equal). Existing adopters keep their file and can copy the two `uses:` lines.
- **Rules are trimmed after an adversarial check of each proposed cut (#160, ADR 0011).** Rule content only; no checker or hook changes. One rule is cut: github.md "Never log a vendor object", whose clause (log ids, amounts, and outcomes, never a whole customer, charge, or row object) moves into security-server.md "Fail closed, and tell an outside caller little"; its handbook section stays as reference and its inventory row is handbook-only. Twenty-two rules are shortened, each keeping every directive the check found carried nowhere else: engineering "Search public prior art..."; security "Treat every input to the model as data...", "Give an agent, a key, and a token only what one task needs", "Bound an agent's loops, spend, and reach...", "Release with a short-lived identity..."; security-server "Supply untrusted input as a parameter...", "Never let a request choose what the server fetches...", "Authenticate every non-public function...", "Use vetted mechanisms for crypto...", "Fail closed...", "Ship secure defaults..."; testing "Give the agent a check it can run..."; database "Store money as integer cents..."; llm-output "Reword a locked claim..." and "Treat silence as not approval"; claude-code "Disable model invocation on a skill with side effects"; github "Turn on push protection...", "Make the PR template force a docs-check answer", "Treat a preview URL as production for exposure"; docs "Put a fact where its litmus test says it belongs"; evals "Split deterministic tests from model-behavior evals..." and "Prove an eval can fail...". No rule is folded; the other proposed folds and cuts were kept because their content appears in no other loaded rule.
- **The seed clause names the hand-authored fixture (#180).** evals.md "Make a measuring instrument reproducible" and testing.md "Mirror the module layout in the test tree..." scope "regenerate under a seed" to a sampled fixture, and say a hand-authored case set is committed with a header stating how its cases were chosen and from what sources.
- **A `ratchetRaises` entry takes effect on its own.** The entry keeps every required field (`path`, `from`, `to`, `why`, `decided`); the separate `--accept-lengths` run is gone. The flag is still accepted, does nothing, and prints that it is no longer needed.
- **The `unfrozen-install` gated-step recognition tolerates non-ASCII in comments (#166).** An em dash in a whole-line comment or after a trailing ` #` no longer makes the workflow file "not plainly written"; non-ASCII anywhere else still does.
- **Checker: a synced adopter no longer sees drift warnings it cannot act on (#181).** In a house-managed rule file, an `env/const` token (such as `GIT_DIR`) and a path under `scripts/house/` or `.house/` that the lock does not record (a module not enabled here) are dropped, in this package repo too.
- **Release tags are no longer signed.** Signing with gitsign needs a browser sign-in at the maintainer's machine for every release, so tags after `v0.18.0` are annotated and unsigned, and releases stay immutable and verifiable with `gh release verify`.
- **The security module ships two rule files, so enabling it at defaults no longer crowds the code roots (#177).** Rule content moved; no rule changed in substance (ADR 0011). The seven agent and supply-chain rules stay in `security.md`, which now loads on a new `securityAgentRoots` slot, defaulting to the agent settings and hooks, the MCP server list, `package.json`, and the workflows. The six server-code rules move to `security-server.md`, which loads on `securityRoots`, now defaulting to `src/**`, `lib/**`, and `scripts/**`; both read `securityGlobs`. Each file gains a short intro, and the crypto rule's anchor names `security.md`'s scan rule instead of saying above. An adopter that set `securityRoots` keeps the server-code rules where it pointed them; one with the module on gets the new file on its next sync. To migrate, move any agent-config entry in `securityRoots` (a dot path such as `.mcp.json`, or `package.json`) to `securityAgentRoots`, or the agent and supply-chain rules stop loading on it; render warns once for each such entry the new slot does not hold. A module's `rules` entry in `module.json` may now be `{"file": ..., "paths": [...]}` to give one rule file its own paths; a plain string still loads on the module's `defaultPaths`.
- **The dependabot.yml scaffold splits its cooldown (2026-10-04 decision).** npm waits 3 days on patch and minor, 7 on major, and exempts `@anthropic-ai/*`; GitHub Actions waits 3 days (was a flat 7). The handbook records the reasoning and sources, including that zizmor flags waits under 7 days. The file is written once, so existing adopters keep theirs and can copy the cooldown block from the template.
- **The docs rule "Keep files under budget" no longer says shorter files get better adherence (ADR 0011).** It cites the Claude Code docs (over 200 lines "may reduce adherence") and the context cost. The handbook records where each size limit and default comes from: the co-load ceiling is a cost and growth budget (ADR 0007 gains a dated note), the 100-line CLAUDE.md and 110-line README targets are house choices, and the 2,000-minute default is the GitHub Free allowance. No limit's value changes.
- **The deploy guards lose friction (ADR 0011).** The deployment rule "Chain the deploy guards before building anything" drops the "target account pinned" claim, which no packaged code checked. `assertPrProvenance` skips the merged-pull-request check when the remote requires a pull request on the default branch (branch protection with required reviews, or a ruleset with a pull-request rule) and prints which path ran; any other protection, or a query that fails or is unavailable, still runs the check. `DEPLOY_FROM=any` no longer refuses when its reason variable is empty: it prints the reason when given and a plain notice when not. The clean and level and CI-green checks are unchanged. The engineering rule "Make every waiver print its reason" now exempts a one-off typed override: a config-file waiver carries its reason, a typed override prints a skip notice and may omit it.
- **The closing-keyword rule widens to cover closing by hand (ADR 0011).** The github rule "Close an issue only on purpose, and only on claims you checked" keeps the closing-keyword and post-merge state check, and adds: check each claim in a closing comment against the repo before closing, and never close to lower the count. Prompted by two closes in this repo's own 2026-10-04 triage that overstated the work and were reopened.

### Fixed
- **The deploy guard no longer refuses every squash-merge tip where CI runs on pull requests only (#195).** `assertCiGreen` failed closed on a tip with zero check runs, which pushed adopters to `DEPLOY_FROM=any` and skipped every guard. A zero-run tip is now certified by the merged pull request whose merge commit is the tip, when every check run on its head passed (at least one) and the head's tree equals the tip's; the guard prints which commit certified it, and refuses naming both shas on a tree mismatch. Zero runs on the head, a failing run, or no merged PR still refuse. Rule content (ADR 0011).
- **The deploy guard's wrong-branch refusal prints a command that exists (#179).** Remediation (b) printed `node scripts/house/<script> ...`, a file that does not exist, because the argument is the npm script name. It now prints `npm run <script> ...`.
- **Render vendors an executable module file executable (#184).** `scripts/house/cleanup-worktree.sh` landed without its execute bit, so the direct call its header documents failed. Render now sets the bit, on write and on restore, for any module file whose source is executable, as it already did for the `.githooks/` floor; a non-executable source stays non-executable. Mode is not recorded in the lock.
- **`house render --expect-module` is refused outside `house disable` (#167).** It is the internal hand-off disable uses, and typed by hand it could delete files at a module's destinations that no documented command deletes. Render now honors it only for the render disable itself runs, and a missing value (`--expect-module --apply` no longer swallows `--apply`), an empty `--expect-module=`, and an unknown module name are errors with exit 2. `--expect-module=<name>` is parsed like `--expect-module <name>`.
- **The guard sentence in `house disable github`'s plan matches ADR 0017 (#167).** It now says the commit and push refusals on a protected branch, the history refusals, and the arming advice stand down once the change is on HEAD, and that the disable list, the ref-writing plumbing scan, and the configured-alias checks stay.
- **The checker no longer hangs, goes quadratic, or truncates on planted input (#165).** A FIFO, socket, or device at `AGENTS.md`, `CLAUDE.md`, the lock, or a lock entry's path is now a named finding and is never opened (it hung the `lengths` family). A line of unclosed `<!-- docs-drift-ignore:` markers scanned in quadratic time (20 KB took about 13 s) and now scans in linear time with the same meaning. `--json` output over about 64 KB was cut off when piped, because the checker exited before stdout drained; it now sets the exit code and returns. A `null` lock and a lock path naming a directory were already named findings on this branch; tests now pin both, a symlink to a directory included. Two leftovers of the same class: a FIFO at `house.json` hung the checker and is now a named manifest finding (exit 2, as for any unusable `house.json`), and a FIFO at `GEMINI.md` was read as empty and reported as "nothing points it at AGENTS.md"; it now says it is not a regular file.

## [0.18.0] - 2026-10-03

`house enable`, `house disable`, and `house uninstall` give an adopted repo a guided way to turn modules on and off and to leave, each as a plan that writes only with `--apply`; the checker gains a `workflows` family of eleven security checks, all warnings in this release; an opt-in `retrieval` module joins as the twelfth; and the branch guard goes quiet when the github module is off. Minor under ADR 0012: the guard's deny set tightens (the breaking class) for a separator or redirect glued to a message value, for the `|&` operator and internal errors, for configured alias bodies under `branchPolicy: direct`, and for a malformed `house.json`; rule content also changes (ADR 0011). Releases are immutable from this one, and its tag is signed with gitsign.

### Added
- **Subagents commit, and the session pushes and opens the pull request (#131).** The orchestration defaults say a parent asked to run a denied action asks the user instead, and that a subagent with worktree isolation writes inside its own worktree. The builder agent's definition refuses a push or a pull request and says why. The harness survey records the denial as observed, with its cause inferred.
- **A handed-off command comes with its directory (#141).** Before giving the user a command, the session leaves the worktree for the place the command must run and names the directory in the same message; a command that writes shared state says what its output looks like when it worked.
- **Append-style entries are sequenced across open pull requests (#142).** A sentence in the docs rule "Ship the docs and changelog edit in the same PR as the change": the second pull request's entries land after the first merges and its description says they are still owed.
- **A pinned install, what the hooks run, and the plugin-update path (#133).** `README.md` installs from a release tag (`dubbl-a/house-rules#vX.Y.Z`), says how to move the pin, and lists the four hook commands, since the install prompt shows that a hook exists and not what it runs. `SECURITY.md` extends the threat model to a plugin update, which changes hooks with no sync and no diff, and carries a managed-settings allowlist entry for an organization. `CONTRIBUTING.md` gains the release steps: immutable releases are on for the repository, and a release tag is signed without a stored key through Sigstore's gitsign, both from the release after `v0.17.0`. `SECURITY.md` says how to verify a tag and a release.
- **A gate fails when a module is missing from a registration point (#136).** `tests/module-registration.test.mjs` reads the module directories as the source and names the module and the file when one is missing from its handbook chapter, the manifest, the inventory, `house.json`, the rendered outputs, the README, the guide site, the rule-proposal template, the marketplace description, or the harness-audit list, and when a stated module or rule count disagrees.
- **`house enable` and `house confirm` turn on modules in an already-adopted repo (#135, PR #150).** `house enable <module...>` prints one plan for every named module (the `house.json` diff, the files render would write, each module's at-adoption checklist, and the lines it adds per path against the co-load ceiling) and writes only with `--apply`. A module declares its at-adoption steps in `module.json` (`github` and `security` so far), `house confirm <module> <step-id>` records a dated confirmation under the module's entry in `house.json`, and `house doctor` lists the steps never confirmed. `confirm` refuses, and says to sync first, in a repo whose vendored checker differs from the plugin's, since an older checker rejects the new key. The bootstrap skill gains an enable mode.
- **A `retrieval` module, off by default (#111).** Five rules in `plugins/house/modules/retrieval/rules/retrieval.md` for a repo that answers questions from a corpus: diagnose a failure by stage before fixing anything, label every failed run with its stage from the transcript, verify each quote word for word against the cited document, carry a map of the classes of quality problem, and cite a primary source for every lesson. `house enable retrieval` turns it on; a resync never adds it.
- **Three agent-eval rules in `evals.md` (#111).** Count what the agent did beside whether it passed, split a score gap into its causes before building anything to close it, and fingerprint what two arms compare, printing every field that differs. Each anchor says the adopting repo builds the check.
- **A `workflows` checker family and an agent-config check, warnings first (#134).** `node .house/check.mjs` now reads `.github/workflows/` and committed agent settings for eleven things, each a warning in this release: an action not pinned to a full commit sha, a workflow with no top-level `permissions:`, an event field interpolated into a `run:` block or a prompt input, a `pull_request_target` workflow that checks out the pull request head, committed agent settings that redirect the API endpoint, approve every project server, or bypass permissions, a Dependabot entry with no cooldown, no code-owners entry for the workflows directory, a publish step that reads a stored registry token without `id-token: write`, a CI install that is not the frozen-lockfile form, a committed binary outside an allowlisted path, and no `SECURITY.md`. The first five are due to become failures in a later release. A warning a repo cannot act on is cleared with a recorded reason under `modules.<github|claude-code>.config.waivers`. The checks read repo files only, with no network and no dependency; `docs/handbook/github.md` lists what they do not see and points at zizmor for depth.
- **`house disable` turns modules off in an adopted repo (#151).** `house disable <module...>` prints one plan (the `house.json` diff, each managed file it will remove, scaffolds and unmanaged files it leaves, what stops being enforced, and the load change per path) and writes only with `--apply`. Turning a module off keeps its `config` and recorded confirmations, so `house enable` restores them. A module that is on by default needs `--why "<reason>"`, recorded as a dated `disabled-module` deviation that a later enable removes. The bootstrap skill gains a disable mode.
- **`SECURITY.md` says what local enforcement does not stop (#161).** The guard hook and the git hooks catch mistakes, an agent's included; they do not stop a session that sets out to get around them, and the section gives two findings as examples with how each was established. Branch protection on the remote is the control that holds.
- **`CONTRIBUTING.md` lists what the shape checks enforce (#136).** Six constraints a rule author trips on, each with the test that enforces it. The harness-update skill gains a step to review the checker's list of risky agent settings on each Claude Code release (#166).
- **`house uninstall` removes the adoption from a repo (#152).** It prints a plan and writes only with `--apply`: the files the lock records (rules, the checker, the vendored git-hook floor), the house block in `AGENTS.md`, and `house.json` last, with `--keep-config` to leave it. It unsets `core.hooksPath` only in this repo's own config, only when the value names this repo's floor and the floor is house's here, and never writes global or system config. It lists what it leaves: scaffolds, files it cannot prove it owns, and every remaining caller of the checker by file and line. Without a readable lock it deletes nothing and says how to rebuild one. A run that cannot finish reports exactly what it changed, and a rerun completes it. The README says to uninstall the adoption in each repo before removing the plugin.

### Changed
- **The CI scaffold installs with two steps keyed on the lockfile (#134).** `plugins/house/templates/pr-checks.yml` runs `npm ci` when a lockfile exists and `npm install` only when none does, in place of `npm ci || npm install`, which fell back to an unfrozen install after a failed frozen one. The file is a one-time scaffold, so an existing adopter keeps the old line and will see the new frozen-install warning on it: replace the line with the two steps from the template, or record a waiver.
- **Five Anchor lines name the checker (#134).** Four rules in `github.md` and the committed-settings rule in `claude-code.md` now point at the check that covers them.
- **Three existing rules widen (#111).** "Cite or stay silent" in `llm-output.md` treats a quote stitched from two places as a failure; "Show the ratio and the sample" in `evals.md` reports a case used to write a fix apart from the held-out cases; the decision-record rule in `engineering.md` records the measurement, the ruling, and the reason as separate statements. These reach every adopter with the module on (rule-content, ADR 0011).
- **The README no longer says the next version arrives as a diff you approve (#133).** That holds for the vendored rules and the checker, through `/house-rules:sync`; the plugin's hooks and skills change when the plugin updates. The README's length ceiling moves from 160 to 190 with a recorded reason in `house.json`.
- **The orchestration text's line budget moves from 120 to 130.** The additions above took the file past 120 lines, and every session pays for that text; the 9KB cap is unchanged.
- **Thirteen Anchor lines say what their gate does (#160).** A read of the rules whose Anchor names a mechanical gate found thirteen that claimed more than the code enforces. Each now says so plainly: the `lengths`, `minutes`, and agent-config checks warn and do not fail (the root file fails only where a glob limit or the ratchet covers it); the pull request workflow and the docs gate are scaffolds that render writes where absent, and nothing checks that they stay wired or credential-free; the hook and checker tests named by the claude-code and testing rules run in this package, and an adopter writes their own. No rule's requirement changed, and no gate was made stricter.
- **Render and disable delete only what the lock records, and never outside the repo (#151).** A file of the adopter's own in `.claude/rules/house/` is left and listed. A hand-edited managed file whose module is off is refused instead of deleted. Before any deletion the path is resolved through symlinks and refused if it lands outside the repo or under any `.git`, compared without regard to case for `.git` and exactly for the repo root. Directories the sweep empties are removed.
- **The checker skips files deleted from disk but still in the index (#151).** A shape finding no longer appears for a managed file that a disable just removed; a file the lock names that is missing from disk is still a tamper finding.
- **With the github module off, `house doctor` and the arming hook say so (#151).** Doctor reports the floor as off because the module is off, and the session-start arming hook stays silent, instead of advising a render.
- **The guard goes quiet when the github module is off (#159, ADR 0017).** With `modules.github.enabled` set to `false` in the committed `house.json`, the PreToolUse guard stops refusing commits, pushes, and history commands on a protected branch and stops advising to arm the floor. It still refuses a `core.hooksPath` change, a write or removal under `.githooks/`, and `--no-verify`. The switch is read from `house.json` at HEAD, so it applies once committed on whichever branch is checked out, as `branchPolicy: direct` does; branch protection on the remote is what stops a push after that. `house disable github` says so in its plan.
- **The guard's deny set tightens in three places (#159).** A configured git alias whose body skips the hooks, changes the hooks path, removes the floor, or moves a protected ref, and any configured shell alias, is now refused in a repo on `branchPolicy: direct` or one deferring to its own guard, where it was not checked before: a `direct` adopter's alias such as `up = !git fetch && git rebase` will be refused, and the message says to run the commands directly. A `house.json` with a control character in `branchPolicy`, `protectedBranches`, or `carveOuts`, with more than one JSON document, or that is whitespace only, is refused; a crafted entry there could previously let a commit onto a protected branch.
- **A file the lock does not record is removed only when it matches the render (#152).** Render, disable, and uninstall judge an unrecorded file at a house path by its body against what render would write now: a match is removed, a difference is left and named. Only the destinations of modules enabled in the repo count as house paths, so a user's own file at a path belonging to a module that is off is never touched. `house disable` now removes exactly what its plan lists, and a render dry run lists everything `--apply` would remove.

### Fixed
- **A lock `detectPaths` entry that escapes the repo root is refused (#129, PR #143).** The checker drops an absolute or `../` entry and reports it as a `tamper` finding on `.house/lock.json` instead of probing the path. A comment beside the reader says the map is advisory.
- **A pin on an annotated tag's object sha no longer reads as a moved tag (#122, PR #143).** `scripts/check-upstreams.mjs` accepts a match on either the tag object or its peeled commit, `versionOf` needs a dotted version and accepts a short prefix such as `release-`, and the ledger-to-pins control runs the real assertion against a pins file with one row removed.
- **The guide site's rule count is 131, not 126 (#136).** The new registration gate caught the stale figure in `site/index.html`.
- **A separator or redirect glued to a message value no longer hides a second git command from the guard (#125, PR #149).** The branch guard's message strip ended a bare value only at whitespace, so `cd <linked worktree> && git status -mx&git switch -c f` created a branch in the main checkout unseen. A bare value now ends at `&`, `;`, `|`, `<` and `>`, and a glued `&>` stays a redirect. The deny set tightens for those shapes; the hook's crash on `|&` is tracked in #147.
- **The guard reads `|&` as a pipe and denies on its own internal error (#147).** A command with `|&`, or any empty clause such as `;;`, crashed the hook on the bash that ships with macOS; the hook exited non-zero and the call was allowed. The separator is now read whole, the empty clause is skipped, and any unexpected exit after the policy read becomes a deny that says it is a guard error and not a policy refusal. A crash before the policy read still allows, so a repo that has not adopted house is never blocked (ADR 0002). The deny set tightens.
- **A docs opt-out reason may contain an angle bracket (#160).** The opt-out and ignore markers stopped reading a reason at the first `>`, so a reason such as `a > b` made the whole marker unrecognised and the file was scanned as if it had none. The reason now runs to the marker's closing `-->`.
- **A lock entry that resolves outside the repo is a tamper finding (#165).** The checker resolves each lock path through symlinks and reports an entry that lands outside the repo or under a `.git` directory, an absolute path, and a path that is not a string, each named. A managed file that is itself a symlink out of the repo is reported instead of read. A detect path may be the repo root. Run against nine adopted repos, the checker's output is unchanged.
- **A malformed lock is a named finding, never a crash (#165).** A `.house/lock.json` that is `null`, a number, or a string, a `files` value that is not a list, an entry that is not an object, and a lock path that names a directory are each reported by name; the first and the last used to end in a stack trace. An entry with no usable `path` is now a finding naming its position, where it was skipped silently. An unclosed docs marker followed by a long run of spaces no longer takes quadratic time.

## [0.17.0] - 2026-10-03

An opt-in security module states thirteen principle-level rules with a coverage map across the standards they answer, the github rules gain remote branch protection with a solo-repo path, and a session is routed to the pinned `/deep-research` fork. Minor under ADR 0012: a new rule and three widened sentences in `github.md` reach every adopter (rule-content, ADR 0011), and nothing tightens the guard's deny set.

### Added
- **A `security` module, off by default (PR #138).** Thirteen rules in `plugins/house/modules/security/rules/security.md`: treat every input to the model as data, give an agent, a key, and a token only what one task needs, review agent config as code and keep a second party on every consequential action, bound an agent from outside it, install only what was reviewed, release with a short-lived identity, scan and give every finding an end, supply untrusted input as a parameter, never let a request choose what the server fetches, opens, loads, or runs, authenticate and authorize on the server, use vetted mechanisms for crypto, sessions, and transport, fail closed, and ship secure defaults. The module is `default: "off"`: `house init` leaves it off and a resync never adds it; a repo turns it on in `house.json`.
- **A coverage map in the security chapter.** `docs/handbook/security.md` gives one verdict per class across OWASP Top 10:2025, ASVS 5.0.0 level 1 (requirement by requirement), Proactive Controls, CWE Top 25, STRIDE, the OWASP LLM and Agentic Top 10s, Saltzer and Schroeder, NIST SSDF, OpenSSF Scorecard and OSPS Baseline, SLSA, CIS Controls v8.1 IG1, and NIST AI 600-1, with what is deliberately left out. A new incident is checked against the map before a rule is written.
- **A remote branch-protection rule in `github.md` (PR #138).** "Protect the default branch at the remote, and name an owner for what runs with privilege": a pull request and required checks for every repo, a non-author review and code owners once there is a second maintainer, and multi-factor sign-in for accounts with write access.

### Changed
- **Three `github.md` sentences widen (PR #138).** The interpolation sentence names an agent's prompt input beside a `run:` block, the privileged-trigger sentence bars exposing a secret to untrusted code, and the security policy line asks for a private reporting route and a response time.
- **The Dependabot scaffold carries a seven-day cooldown (PR #138).** `plugins/house/templates/dependabot.yml` sets `cooldown` with `default-days: 7` on each entry. The file is a scaffold, written only where `.github/dependabot.yml` is absent, so an existing adopter adds the block by hand.

### Fixed
- **A session runs the pinned `/deep-research` fork (#132, PR #137).** The checker gains `--install[=<path>]`, which rebuilds the fork to `~/.claude/workflows/deep-research-tiered.js` (overwriting, exclusive with `--rebuild`, never on SUNSET); its baseline moves to 2.1.288 so it exits 0 again; the session-start text says to run the fork by `scriptPath` and state the depth; the harness-triage skill runs the checker and reinstalls on drift.

### Notes
- **Follow-ups filed:** #133 (pinned install and hook audit surface for the plugin's own distribution), #134 (a workflows checker family), #135 (a module bootstrap for an already-adopted repo), #136 (a module scaffold for package authors).

## [0.16.0] - 2026-10-02

An evals module gathers the measurement and eval-tier rules under a path scope that loads on `evals/**`, the engineering chapter gains the rules a consuming repo earned on its first agent-driven eval, every REUSE and BORROW upstream is watched from one pins file, and the branch guard allows a branch create aimed at a linked worktree by two exact shapes. Minor under ADR 0012: a new rule file reaches every adopter whose repo has an eval directory (rule-content, ADR 0011), and the guard's deny set only loosens.

### Added
- **An `evals` module (#119, PR #123).** Eight rules move verbatim out of engineering and testing into `plugins/house/modules/evals/rules/evals.md` with a new handbook chapter: the answer-key, NOT EVALUABLE, ratio-and-sample, and reproducible-instrument rules, the two eval-tier rules, and the two below. The module is `default: "detect"` with `detectPaths` of `evals` and `eval`, so `house init` turns it on only where such a directory exists. An adopter whose `house.json` predates the module and whose repo matches gets a warning from `house render` and the checker naming the one-line fix; the module stays off until the adopter adds the key. Module lists and counts say ten.
- **Rules for an eval that drives an agent (Part 1 of #111, PR #117).** "Evaluate the path a session actually takes" and "Deny the eval session what the project allows, and fail a run whose results contain the key", with their receipts, plus a sentence each on the answer-key, ratio-and-sample, and reproducible-instrument rules (real questions scored with no hand-written key, passes over runs per model, the lean invocation to pin where bare mode cannot authenticate). The survey records the measured print-mode start-up context and two permission gaps as observed rows (#109, #110), and the claude-code settings rule says how to keep a path out of a search that names none.
- **Every REUSE and BORROW upstream watched from one pins file (#63, PR #118).** `scripts/upstream-pins.json` pins each ledger row by branch head or tag; `npm run check:upstreams` reports which rows moved (exit 0, 1, 3 like the kit checker); the weekly `upstream-watch` workflow keeps one `upstream-update` issue for the pins and one for the kit, each found by its own title prefix. A tag pin also catches a tag moved to a new commit (#122 item 1, PR #128).
- **Detect modules share one mechanism (#126, PR #128).** `database` and `deployment` declare `detectPaths` like `evals`; the list is carried into the rendered payload so the checker's missing-module warning fires in an adopter's CI; a file named like the directory no longer matches.

### Changed
- **The branch guard judges a branch create by the directory it acts in (#112, PR #127).** From the main checkout, `git -C <worktree> switch -c` and `cd <worktree> && git switch -c` are allowed when the command is exactly one of those two shapes, read from the raw command with every separator, quote, substitution, extra `cd` or `-C`, global `-c`, git-dir or work-tree token, and `--ignore-other-worktrees` excluded; anything else falls back to the whole-command scan, which refuses. Four review rounds, each probe run through the real hook and real git. A pre-existing strip gap the rounds surfaced is #125.
- **Merged branches: head-branch deletion named as the fix (#115, PR #116).** The merged-branch rule says the harness's classifier can refuse an agent-side remote delete and the fallback is to hand the user the exact command; `cleanup-worktree.sh` reports when automatic head-branch deletion is off and prints the manual command when the API delete fails.
- **The paths-list rule names all three load triggers (PR #124).** Claude Code 2.1.288 loads a path-scoped rule on Write and Edit as well as Read; the compaction sentence says so.

### Notes
- **The harness survey gains addenda for Claude Code 2.1.287 and 2.1.288** (PRs #114 and #121, opened by the triage routine): no duplicates, one conflict (the reword above), `claude plugin validate --strict` passes under both.
- **Issue #102 reworded:** rule volume is measured from free evidence first (load logs, the native-floor audit, anchor type, incident notes); eval pairs are a tiebreaker.

## [0.15.2] - 2026-09-30

Codex and Gemini CLI become render targets, worktrees get a cost-lever scaffold and guide, the kit upstream is watched weekly, and one llm-output sentence follows Claude Code 2.1.285. Patch under ADR 0012: `targets` and the scaffold are additive and nothing tightens the guard's deny set.

### Added
- **Codex and Gemini CLI as render targets (ADR 0015).** A new `house.json` key, `targets`, lists `claude-code`, `codex`, and `gemini`; absent means `["claude-code"]`, which must be present. With `codex` or `gemini` listed, `house render` writes a house-managed block into the root `AGENTS.md`: per module, the globs, the rule file, and its headings, never the rule text. Text outside the markers is yours and is never read. The block is locked, a hand edit inside it is refused unless `--force-managed AGENTS.md`, and dropping both targets removes it. A `gemini` target also gets a `GEMINI.md` importing `@AGENTS.md` unless Gemini CLI is already pointed at it. The checker validates `targets`, reports block tampering, prints one verdict line per target in the guard family, fails an unwired Gemini CLI, and warns when `AGENTS.md` passes Codex's default 32 KiB cap. `house doctor` prints one line per target; only Claude Code can show verified load evidence.
- **A `.worktreeinclude` scaffold and the worktree cost levers (#101).** `SCAFFOLDS` in the claude-code module gains a row so `house render` writes the deliberately empty `.worktreeinclude` once, unhashed and editable. The handbook gains the subsection "What a worktree costs, and the levers that cut it" (the include file, a WorktreeCreate recipe kept as prose, `worktree.baseRef`, the per-directory prompt cache), and the worktree rule's Anchor line points at it.
- **A weekly upstream watch (#63 item 1).** `.github/workflows/upstream-watch.yml` runs `check-orchestration-kit-upstream.mjs` weekly and opens or updates one `upstream-update` issue when the kit upstream moves. Items 2 to 5 of #63 stay open.
- **ADR 0016 records the choices kept from the Claude era (closes #100).** Five decisions, each with its reason and revisit trigger: rule volume is measured before any trim (#102), `.claude/rules/house/` stays the one vendored copy, Anchor lines stay, the guard is neither shrunk nor ported now, and phase 2 of the multi-agent work ships as a Codex plugin and a Gemini extension (#103).

### Changed
- **The llm-output rule says a printed run can start in auto mode.** Claude Code 2.1.285 starts `claude -p` and SDK sessions on third-party providers or with telemetry off in auto mode when no permission mode is configured, and `--permission-mode` overrides it. The "Treat silence as not approval" rule now says the classifier rather than a person can clear a write there; it says "can start" because a first-party printed run was not confirmed live. The handbook chapter records the fact.

### Notes
- **The harness survey gains addenda for Claude Code 2.1.285 and 2.1.286.** `docs/handbook/sources/harness-survey.md` records each change that touches the package and its disposition: no conflicts, no duplicates, and `claude plugin validate --strict` passes under both. The 2.1.285 addendum proposed the reword above.

## [0.15.1] - 2026-09-29

The branch guard stops refusing large MCP writes in repos that never adopted house-rules for a string that merely mentions a hook. Patch under ADR 0012: the guard's deny set narrows, not the breaking class.

### Fixed
- **The overrun deny ignores adoption only for a `.git` or `.githooks` path (#92).** When the guard's MCP scan runs out its time budget, it still denies an unchecked string with a `.git` or `.githooks` path component in any repo. A string whose only marker is `hook` (`src/hooks/`, `webhook`) now denies there only where an adopted repo is involved. A `file:` string is always checked as a path, so a URI that decodes to `.git/config` is not skipped. One case stays open by decision and is pinned as a test: a symlink named with a marker, pointing into an adopted repo's floor, named in an input large enough to use up the budget, from a repo that never adopted the guard. Checking every string for a symlink would push the hook past its timeout and refuse system paths in repos that never adopted it.

## [0.15.0] - 2026-09-28

The branch guard fails closed on input it cannot read, closes the path and symlink gaps a review found, and guards file writes made through MCP tools. The rules and handbook record Claude Code 2.1.284, Sonnet 5.5 as the default Sonnet, and the answers to the surveys' open questions. Minor under ADR 0012: the guard's deny set tightens, the breaking class under ADR 0011.

### Changed
- **The branch guard fails closed on input it cannot read (breaking).** In an adopted repo, these now deny rather than pass:
  - an Edit, Write, MultiEdit, or NotebookEdit whose path is missing or not a string;
  - a Bash call whose command is missing or not a string;
  - a payload whose fields have the wrong types, or that does not parse at all;
  - a file-tool path longer than 4096 bytes, past any supported system's path limit.

  A missing jq denies for every payload. This follows the hook rule's clause that a crash, a missing helper, or an unreadable payload denies.
- **The branch guard closes three path gaps (breaking).** Each of these is now refused:
  - a `..` through a directory that does not exist;
  - a plainly named symlink, whether a directory or the file itself, pointing into `.githooks/` or the git directory;
  - an edit into another repo's git directory made from a different working directory.

  An ordinary edit still exits without starting a process.
- **The branch guard covers MCP writes (breaking).** The hooks docs recommend a pre-tool hook matched on MCP tool names that reads the input itself, because path deny rules and the sandbox do not reach MCP tools. The matcher adds `mcp__.*`, since a matcher of letters and underscores alone is read as an exact list, which a live run confirmed. For a tool whose name carries a write verb, checked case-insensitively, the hook checks every path-like string and object key in the input against the floor. It decodes `file:` URIs and resolves a relative path against both the session and the project directory. A time budget inside the hook's timeout keeps a large input from timing out, which would let it through. Residue, each for a stated reason, is listed in the script header; issue #92 tracks narrowing one accepted false deny.
- **The llm-output rule says a printed run leaves a schema's `format` unenforced too,** confirmed by a live run and the headless docs. The orchestration defaults say a fork can spawn agents.
- **The handbook records Claude Sonnet 5.5 as the default Sonnet** (Claude Code 2.1.284). Its API default effort is high. The roster's researcher and builder pin `effort: medium`, so an off-roster call that falls to Sonnet runs at high until a per-model effort is set in user settings.

### Fixed
- **The hook reads a payload over Linux's 128 KB argument limit.** A deny message quoting a long path passed it to jq as an argument; it now goes through stdin.

## [0.14.0] - 2026-09-28

The branch guard now covers notebook edits, the deploy guard accepts a hosted review's neutral check, ADR 0014 records why rules are not shipped as plugin skills, and the rules cite what a gap survey found in the MCP CLI, output styles, and the Agent SDK. Minor under ADR 0012: the guard's deny set tightens, the breaking class under ADR 0011.

### Changed
- **The branch guard covers `NotebookEdit` (breaking).** The PreToolUse matcher in `plugins/house/hooks/hooks.json` adds `NotebookEdit`, and `no-direct-master.sh` reads its `notebook_path` through the same file rules as Edit and Write, so a notebook edit into the git-hook floor or the git directory is now refused. `MultiEdit` stays in the matcher for older CLIs. A notebook edit with no path is allowed, as an Edit or Write with no path already is.
- **Rules cite what the gap survey found.** A pass over the `claude mcp` CLI, output styles, and the Agent SDK found no duplicates and no conflicts. The claude-code rule now says an Agent SDK run whose setting sources leave out the project loads no project hooks, names the SDK budget option beside the print-mode ceiling, sends a reviewer as an ordinary subagent rather than a fork, and says a parameter-scoped server rule is dropped with only an interactive notice while the one-session disallowed-tools flag carries it as a deny. The orchestration defaults say which agents can spawn one (the roster and the built-in general-purpose, Explore, and Plan agents cannot by default; a custom agent with unrestricted tools can) and that only a fork inherits the conversation. The llm-output rules attribute the Agent SDK's structured-output gaps to the SDK and state the retry limit.

### Fixed
- **The deploy guard accepts a `neutral` check conclusion.** `evaluateCiGreen` in the deployment module's `deploy-guards.mjs` required every check run to conclude `success`, so hosted Code Review, which always concludes `neutral`, blocked a deploy when it ran on the checked commit. `neutral` now passes; every other non-success conclusion and zero runs still fail.

### Added
- **ADR 0014: plugin skills with `paths:` are a declined delivery route.** A plugin update reaches every enabled repo at once with no per-repo pin, config, or deviation record, which is what vendoring gives. It amends ADR 0001.

## [0.13.5] - 2026-09-28

The rules are re-surveyed against Claude Code 2.1.283 and now name the harness behavior they build on accurately, the hook commands quote the plugin root so the strict validator passes again, and the package gains a procedure and a watcher for adapting to each new Claude Code release. Patch under ADR 0012: rule content changes with no heading renamed and no change to the guard's deny set.

### Changed
- **Rules cite the native floor the 2.1.283 re-survey confirmed.** The survey classified 148 rules and mechanisms and found no duplicates and no conflicts with the harness, so this is a citation pass across all nine modules, the orchestration defaults, the builder agent, the handoff skill, and the checker's family comments. Rules now name auto mode as the built-in starting mode where it thins a floor they assumed (broad allows suspended, in-directory edits approved, pushes to the default branch allowed), cite `/doctor prompt-audit` as the on-request floor under the docs rules, prefer the harness's worktree tool because a manual `git worktree add` skips its base-branch and include defaults, and say a timed-out pre-tool hook lets the action through. Claims that overstated the harness (a deny evaluated before hooks, any wrapper escaping a deny, a sandbox bounding writes unconditionally, an eval runner that always replays) are corrected, and the orchestration defaults now say a subagent with no model runs on the session's model unless the harness's subagent model variable is set. `docs/handbook/sources/harness-survey.md` records the result, the 2.1.281 to 2.1.283 changelog dispositions, and what was deferred by decision.
- **The harness prompt audit's findings in the rules are fixed.** A model name and measured agent counts leave the claude-code rule's prose (the counts stay in the handbook), and "Cut, don't append" drops its per-pass deletion quota, which contradicted "finding no candidate is valid".

### Fixed
- **Every hook command quotes `${CLAUDE_PLUGIN_ROOT}`.** Claude Code 2.1.281 made `claude plugin validate` warn on an unquoted plugin root in a shell-form hook, since a path with a space splits the command, and the strict validator failed every PR. No hook behavior changes.

## [0.13.4] - 2026-09-22

Model-tier guidance is rewritten for Claude Opus 5.5 as the default Opus model: the ladder becomes Fable, Opus, Sonnet, Haiku, subagents run below the session by default, and judgment stays on Opus even on an Opus session. Patch under ADR 0012: rule content changes with no heading renamed and no change to the guard's deny set.

### Changed
- **The model-tier rule, orchestration defaults, and their eval and fork comments follow the new default Opus model.** Claude Code 2.1.280 made Opus 5.5 the default Opus model and the docs now recommend it for most workloads, reserving Fable 5.1 for demanding reasoning, long-horizon agentic work, or where Opus at higher effort still falls short. `ORCHESTRATION.md`'s "Model tier" section, the claude-code rule's "Set the model explicitly on every subagent and workflow agent," the `check-deep-research-upstream.mjs` fork comment, and the `explicit-model-tier` eval's grader now say: the session-side floor moves to the tier below the session (Sonnet under an Opus session), Fable never runs on a subagent unless the user asks, and judgment (the refuter, the debugger, any adjudication or synthesis whose verdict decides) stays on Opus regardless of the session's own tier, because the verdict is the product and Opus is moderately priced. The claude-code rule also names the effort explicitly on an off-roster call, since a subagent without one inherits the session's effort and a newly released model starts at its own default until an effort level applies to it. The handbook records the model facts and cites the source docs and changelog dated 2026-09-22, and the harness-survey source notes 2.1.280's other changes and their dispositions.

## [0.13.3] - 2026-09-21

The refuter trigger becomes judgment about risk rather than a category that reads as a prohibition. Patch under ADR 0012: rule content changes with no heading renamed and no change to the guard's deny set.

### Changed
- **Send a refuter when a wrong change would cost something the gates cannot catch.** 0.13.0 said to send one "only when" a change carried logic, a guard, or actionable facts, and "no refuter" for a text-only change, which read as a hard rule. The owner wants a refuter whenever it is warranted. The trigger now names the cost of being wrong (logic, a guard or hook, facts or numbers someone will act on, or text many repos follow) and says reading the diff yourself is usually enough for a small text or mechanical change a gate covers. The 0.13.1 rule trim is the case that motivated "text many repos follow": text only, and its first review round found 20 lost directives.

## [0.13.2] - 2026-09-21

Review stops on a verdict instead of a round count, flags the owner before a third round, and lets the owner stop or extend it at any point. Patch under ADR 0012: rule content changes with no heading renamed and no change to the guard's deny set.

### Changed
- **The review round cap is replaced by a stopping condition.** 0.13.0 held a change to one review round, a second only for a non-mechanical must-fix, and anything further to the owner. A count is arbitrary: it either stops before real defects or runs past a clean verdict. Review now continues while a round returns a must-fix and stops at the first round that returns none, with each later round scoped to the previous round's fixes and what they touched. Before a third round the session tells the owner what each round found, what the next will check, and why the rounds are converging; it hands the change to the owner when must-fixes land inside the previous round's fixes or one defect class keeps returning. The owner can stop or extend review at any point. `ORCHESTRATION.md` and the rule "Run adversarial review in a fresh subagent with a named lens" carry it; the handbook records the evidence.

## [0.13.1] - 2026-09-21

Six vendored rule files lose 16 to 19 percent of their words and 7 to 9 percent of their lines with every heading and every directive kept, so adopters co-load less rule text; and adopters now git-ignore tool scratch. Patch under ADR 0012: rule content changes with no heading renamed and no change to the guard's deny set.

### Changed
- **The claude-code, docs, llm-output, engineering, github and data-pipelines rules are shorter.** Restated reasons, long asides, and `## Don't` items that only repeated their own rule's body are cut; one sentence stays on one line, so the lower line count is real text removed, not lines joined. Every `## ` heading is byte-identical, and two adversarial review rounds checked each removed line for a lost directive (the first found 20, all restored). In aaron-gtm, the worst co-loaded path drops from 409 lines to about 380, under the 400 default, so its `coload-ceiling` override can go.
- **The sync and bootstrap skills ensure `.claude/worktrees/` and `.superpowers/` are in an adopter's `.gitignore`**, appending whichever is missing, because tool scratch that shows in `git status` is one `git add -A` from being committed. This repo's own `.gitignore` gains both lines.

## [0.13.0] - 2026-09-21

The handoff stops filing a standing carryover issue, review becomes proportionate with one round per change by default, and the hook dispatchers refuse an untracked or git-ignored `.d` hook instead of skipping it. Minor under ADR 0012: the floor's deny set tightens (a skipped hook now refuses), which ADR 0011 classes as breaking, and below 1.0 that class takes the minor. PRs #76 and #77; closes #75.

### Changed
- **The handoff practice retires the standing carryover issue.** The rule "Hand off through a carryover issue" is now "Hand off through the repo, not a standing issue": an issue is opened only for work someone will do, a next-cycle item becomes its own issue after checking an open one does not already cover it, and a thing deferred by decision is recorded with its reason where the decision already lives (the CHANGELOG, a decision record, the code comment), and becomes an issue closed as not planned only when no such place exists, since that reason is the one line the next session cannot reconstruct on its own. Everything else (the SHA, what shipped, what is open) is re-derivable from the default branch, merged PRs, and release notes, so the `handoff` skill now prints its snapshot in the session and files nothing for the snapshot itself. This package's own carryover chain (#2 through #75) left one issue permanently open with nothing to act on, which is the incident that reversed the earlier form; the handbook records it dated 2026-09-21.
- **The dispatchers refuse an untracked or git-ignored `.d` hook instead of skipping it.** `pre-commit`, `pre-push` and `reference-transaction` used to print a warning and continue when a file in the `.d` directory was not tracked in this repo or was excluded by `.gitignore`, so the commit or push still went through with a scan silently missing (#73 showed the cost of a hook that silently does not run). Each dispatcher now reports every such file, then exits non-zero before running any hook at all, including a tracked one that would otherwise mark success beside a refused one. This is a behavior change in the guard's deny set: an untracked or ignored file in a `.d` directory that used to pass now blocks the commit, push, or ref transaction until it is committed or removed. A dot-file and a file ending in `~`, `.disabled` or `.sample` are unaffected and stay silent skips; the managed branch guard stays exempt from the tracked check. The tracked and ignored lookups now read paths unquoted, so a tracked hook with a non-ASCII name no longer reads as untracked, which would otherwise have refused every commit with advice that could not fix it.
- **Review is proportionate.** The orchestration text and the rule "Run adversarial review in a fresh subagent with a named lens" now send a refuter only when a change carries logic, a guard or hook, or facts and numbers someone will act on; a text-only or mechanical change a gate already covers gets the session's own diff read instead. Review runs one round per change, a second only when the first round returned a must-fix whose fix was more than mechanical, and any further round is the user's call. The handbook records the evidence: four REWORK verdicts with real defects in the last fourteen days argue for keeping review, and uncapped rounds on the 0.10.0 guard and on PR #66 argue for the cap.

## [0.12.0] - 2026-09-21

The worktree rule becomes unconditional and the guard enforces it; the hook dispatchers run every tracked `.d` hook from a linked worktree, where the secrets scan had been silently skipped; the guard stops refusing read-only inspection of the floor it protects; and the memory-index check finds the main checkout's index from a worktree. Minor under ADR 0012: the guard's deny set changes shape (a new refusal, three narrowed ones), which ADR 0011 classes as breaking, and below 1.0 that class takes the minor. Resolves #68, #69 and #70 (PRs #71, #72, #73).

### Added
- **The guard refuses a branch created in a main checkout.** In an adopted repo, after the policy and deference gates, `git checkout -b`, `-B`, `--orphan` and `git switch -c`, `-C`, `--create`, `--force-create`, `--orphan` are refused when the target is the main checkout, in every short-flag spelling including glued (`-bnewb`) and clustered (`-qb`), armed or unarmed. A linked worktree, a `branchPolicy: direct` repo, a repo deferring to a local guard, and a non-adopted repo are unaffected; `git checkout <branch>`, `checkout -- <file>`, `git branch <name>` and `git worktree add -b` pass. The deny names `git worktree add -b`. PR #73.
- **A Workspace section in the orchestration defaults.** The text injected at session start now says: enter a worktree before the first edit or branch, with the harness's worktree tool or `git worktree add -b <branch> <path> origin/<default>`; never `git checkout -b` or `git switch -c` in the main checkout, not even for one commit; a plan's first step is the worktree. A test pins the line. PR #71.

### Changed
- **The rule "Treat git state as shared across sessions" is unconditional.** The exception that let a session branch in the main checkout for a single-commit change when the agent list and the worktree list showed nobody in flight is gone: on 2026-09-20 three sessions in one adopter each ran `git checkout -b` in the shared checkout right after plan approval, one with two peer worktrees listed, one committing five times until the user intervened. The rule now names the two commands, puts the worktree step first in every plan, reserves the main checkout for reading, merging, and cleanup, and anchors on the guard refusal above. The handbook records the evidence. PR #71.
- **The guard reads the floor's config key and merged stderr without refusing.** The hooks config key, `include.path` and `includeIf` are refused only in a clause that holds a git token or where the key is assigned (an `=` in the token or as the next token, so the INI spelling in a `~/.gitconfig` append stays refused); `git config --get`, `--get-all` and `--get-regexp` with no write flag and no assignment pass; a grep pattern, an issue title or a heredoc line that merely mentions the key passes unless the clause also spells `git`. Next to `.githooks`, `.git/config` or `.git/hooks` the exact tokens `2>&1`, `1>&2`, `>&1` and `>&2` pass while every path-bearing redirection and `2>/dev/null` are still refused; the clause splitter protects `>&` from the bare-`&` split and restores it with `tr`, because bash 5.2 reads a bare `&` in a substitution's replacement as the matched text. Accepted false denies 1 and 4 are rewritten to match. 278 guard cases. PR #73, resolves #69.

### Fixed
- **The dispatchers run tracked `.d` hooks from a linked worktree.** `pre-commit`, `pre-push` and `reference-transaction` asked `git -C <hooks dir> ls-files` with the environment git exports into hooks, so from a linked worktree the child git stayed bound to the committing worktree while its cwd sat in the main checkout, and every tracked `.d` hook except the managed guard read as untracked and was skipped. The secrets scan therefore never ran for a worktree commit. The `ls-files` and `check-ignore` questions now run with that environment cleared, identically in all three; two real-git cases cover a worktree commit running a tracked hook and an untracked plant still skipped. PR #73, resolves #68.
- **The memory-index length check finds the index from a worktree.** `check.mjs` named the harness project directory from the worktree's toplevel, where the harness files memory under the main checkout, so from a worktree the check reported nothing. The name now comes from the parent of `git rev-parse --git-common-dir`, and every non-alphanumeric character becomes a dash, which is the harness's rule (a worktree under the harness's worktrees directory shows with a doubled dash where the dot was, and underscores become dashes). Two tests failed against the old code. PR #72, resolves #70.

## [0.11.0] - 2026-09-20

The branch policy moves off command text: a git-hook floor that reads the resolved branch, the pushed refs, and the policy at HEAD; a GitHub ruleset as the ceiling where the plan allows one; and a PreToolUse hook that verifies the floor is intact and refuses only the ways to disable it. Minor under ADR 0012: the guard's deny set changes shape, which ADR 0011 classes as breaking, and below 1.0 that class takes the minor. Resolves #58 (PR #66, ADR 0013).

### Added
- **The git-hook floor.** The github module vendors `.githooks/pre-commit`, `.githooks/pre-push` and `.githooks/reference-transaction` as dispatchers over a `.d` directory, with `.githooks/house-lib.sh` and one `10-house-branch` guard per hook. They read the branch with `git symbolic-ref HEAD` or the refs git hands them on stdin, and the policy from the committed `house.json` at HEAD (the remote's own commit for a push), passing `--no-replace-objects`, so no command text is parsed and a working-tree edit of the policy counts only once a PR has landed it. The reference-transaction hook (git 2.28 or newer) closes merge, rebase, cherry-pick, amend, reset and update-ref, skips a no-op update, honours `carveOuts`, and passes a fast-forward the remote already has. The dispatchers run the managed guard first and every other tracked `.d` file after it; an untracked or ignored file is named and skipped. `tests/githooks/run.sh` runs real commits and pushes against a bare remote on every git, with visible skips below 2.28.
- **Arming, and the report that goes with it.** `plugins/house/hooks/arm-git-hooks.sh` sets `core.hooksPath` from `house render --apply` and from a `SessionStart` hook, restores a lost execute bit, never overwrites a foreign hooks path, refuses when `.git/hooks` already holds executable hooks, retries a `config.lock` race instead of printing a false "not armed", and in a linked worktree names the main-checkout command instead of writing the shared config. `house doctor` reads the same script's probe and prints a `git-hook floor:` block, including what `--no-verify` means below git 2.28. The bootstrap wiring block gains the arming line.
- **A floor verdict in the checker's guard family, read from the index only.** All seven floor files absent warns (a repo rendered before the floor); some absent, a file tracked without its execute bit, or a stub body is a finding. `core.hooksPath` is machine state the checker never reads (ADR 0008). One test pins the seven-path list across the hook, the arming script, the checker and the module manifest.
- **ADR 0013 and the github rule "Enforce the branch policy where git resolves the ref, and let the text scan catch only the ways to disable it."** The handbook section carries the two ruleset API answers (free on a public repo, Pro-gated on a private one), the ten pre-push spellings, and the three adversarial rounds with what stays open by decision. The README states the git 2.28 prerequisite.

### Changed
- **The PreToolUse hook reads "armed" as "intact" and parses far less.** A repo counts as armed only when `core.hooksPath` resolves to the floor through git's own config reader (which honours `include.path`), every vendored file is byte-identical to the plugin's copy and executable, the hooks directory on disk equals the tree at HEAD, and git is 2.28 or newer. Armed, it refuses a commit on a protected branch, `send-pack` (git runs no hook for it), and the disable list: `--no-verify` and its abbreviations, `-n` on a commit, `hooksPath` or `include.path` in any form, the `GIT_CONFIG_*` family, `--exec-path`, `git replace` and any replace-ref write, a mutation of `.githooks/` or the git directory through Bash or Edit/Write/MultiEdit, ref plumbing on a protected name, a repository named by `GIT_DIR` or `--git-dir` rather than entered, and a shell alias; an alias body is scanned one level deep. Those scans run before the policy gate, so a branch that committed `branchPolicy: direct` cannot stand them down. Unarmed (a fresh clone, a stale render, a tampered floor, old git), it refuses every verb it cannot read as a literal git command, reads pushes by a literal refspec grammar (a tag push and a feature push from `main` pass, a refspec-less push passes only when `push.default` and the upstream are provably safe), and ends every deny with the arming command. The clause walker, alias resolution, the tag-only grammar, and the computed-target heuristics from 0.10.0 are gone; the suite drops those rounds and pins the disable list, the integrity fixtures, and the release-flow allows (250 cases across a new-git and an old-git fixture). The matcher widens to `Bash|Edit|Write|MultiEdit`.
- **The secrets backstop is a scaffold in the dispatcher's directory.** `templates/pre-commit` moves to `templates/pre-commit.d/20-secrets`, offered once as `.githooks/pre-commit.d/20-secrets`. Render moves an adopter's unmanaged copy of the old template there (or their own hook to `15-local`), chmods every `.githooks/` destination, and leaves a file that is already the managed dispatcher alone.

### Fixed
- **Two SessionStart hooks share one array.** The 0.10.1 orchestration hook and the arming hook are two entries under one key; a merge had produced two keys, of which JSON keeps only the last.

## [0.10.1] - 2026-09-20

The plugin ships a pinned subagent roster and injects orchestration defaults at session start, so a session never has to be told to keep its fan-out off the top tier; the `/deep-research` fork scales its fan-out to the question instead of spending the same hundred agents on every one; and the model rule names the user-settings floor an omitted model lands on. Patch under ADR 0012: new agents, a new hook, new rule prose, and a checker, none of which renames or removes a named surface.

### Added
- **A pinned subagent roster, and the orchestration defaults every session now starts with.** Five agents under `plugins/house/agents/` (scout on Haiku, researcher and builder on Sonnet, refuter and debugger on Opus) pin model, effort, and tools in frontmatter the harness enforces; none lists the Agent tool, so none can spawn, and only the builder can edit. They load as `house-rules:<name>` at the lowest priority, so a project or user agent of the same name wins. A `SessionStart` hook injects `plugins/house/orchestration/ORCHESTRATION.md` (roles, roster, model tier, delegation, the six-section brief, parallelism, verification) under `hookSpecificOutput.additionalContext` on startup, clear, and compact; a missing file emits nothing and exits 0, and a test holds the text under 120 lines and 9KB because every session pays for it. Both are adapted from SirRuggie's claude-code-orchestration-kit (MIT, commit 4416994 of 2026-09-13), minus its task-bucket system and `/task` command, which #64 holds for consideration; `scripts/check-orchestration-kit-upstream.mjs` (`npm run check:kit`) pins that commit and exits 1 when the upstream branch moves, with `--diff` for the stat of the ported paths, outside `verify` because it needs network. Thirteen tests cover the roster's tiers and tool lists, the hook's two paths, the hooks.json entry, and the checker against a local bare repo. NOTICE, the upstream ledger, and the README carry the provenance. PR #62; #63 is the scheduled watch over every upstream.

### Changed
- **The `/deep-research` fork scales its fan-out to the question.** Twelve run records showed the native workflow spends the same 100 to 111 agents whatever is asked: three votes on the top 25 claims is 75 verifiers, and its fetch cap of 15 only binds medium and low relevance, so high-relevance hits overshoot it in every run. The 2026-09-18 run was 111 agents and 6.37M tokens with the model pins working, 70 percent of it the verifiers. The checker's `--rebuild` now replaces the four fan-out constants with a depth preset (`args.depth`: light about 35 agents, standard about 70, deep about 130; any field via `args.budget`), validates the budget, bounds the fetch bypass by a `fetchOverflow` allowance, and logs the ceiling before the run starts; the anchors follow the same exactly-once contract as the model pins. Three tests: the rebuilt fork carries the presets and no native constant, a body missing the constants refuses with no partial file, and the budget block run as a function body resolves each depth, an override, an unknown depth, a prototype key, and three bad budgets. PR #61.
- **The model rule names the tier floor and the roster.** "Set the model explicitly on every subagent and workflow agent" now says a subagent, teammate, or workflow agent runs one tier below the session unless the call says otherwise, via the subagent model variable in user settings (third in the documented resolution order, so an explicit model on a call still wins), points at the plugin's roster before a bare agent call, and gives the fork a depth rubric. The handbook carries the run data, the variable by name, and the port's receipts. PRs #61 and #62.

## [0.10.0] - 2026-09-20

The branch guard closes the four seams #34 left open, reads a command clause by clause the way the shell runs it, and defers only to a local hook that can see Bash; the whole package is re-audited against Claude Code 2.1.278 and twenty-five rules now cite a corrected native floor; the `/deep-research` checker's edges are fixed; the InstructionsLoaded logger sweeps a stale temp file and proves the direction its trim can fail in; and the worktree becomes the default for parallel sessions. Minor under ADR 0012: the guard's deny set tightens, which ADR 0011 classes as breaking, and below 1.0 that class takes the minor; every other change here is patch-class or rule prose.

### Changed
<!-- docs-drift-ignore: the environment names here are the 0.10.0 text scan's, which ADR 0013 retired for the git-hook floor; this entry records that release, not this tree -->
- **The branch guard closes the four seams #34 left open, and reads every target a command names.** An environment prefix (`GIT_DIR=`, `GIT_WORK_TREE=`) or a `--git-dir`/`--work-tree` option now redirects the check the way it redirects git; a `cd` inside an interpreter's `-c` body is a target; a push whose arguments arrive through xargs or GNU parallel is refused as unreadable; a git alias is read as the verb it expands to, a shell alias is refused from every branch, a verb git neither lists nor resolves is refused (which is what closes an alias defined and used in one call), and a push that names no refspec is refused when the repo's config carries `push.default=matching` or a `remote.<name>.push`. Config passed through the environment (`GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM`, `HOME`) and a `-c alias.*` on the command line are refused outright. Under the hood, target resolution and the policy read move into one function and the scans into another, and a per-clause walk gives every git command the directory it will actually run in: a `cd` or `pushd` moves every later clause, successive `-C` compose, an `export` persists, and a git command that names nothing runs in the session's cwd, which is therefore checked whenever any clause is bare. The whole command is decided once per candidate and any candidate that refuses, refuses the call; the cost is a false deny when a chain names a protected checkout beside a guarded verb meant for another directory. Five adversarial rounds and three regression rounds ran before merge, each round against the previous round's fix, and every bypass was executed for real in a throwaway repo before it was closed: the flat candidate walk (a harmless `git -C <elsewhere>` clause dropped the cwd from the check, `-C a -C b`, `pushd`, a newline-separated `cd`, hex-escaped shell aliases); computed targets (`cd -`, `$OLDPWD`, `$(pwd)`, a variable or function from the same command, an xargs placeholder, `CDPATH`, a glob), which now refuse a commit or push outright; a same-call state change (`git checkout master && git commit`, `git switch`, `git symbolic-ref`, a config write to a push, upstream, or alias key before a push, `git worktree add <dir> master && cd <dir> && git commit`, `git clone`), refused because the branch and config are read once before any clause runs; a verb hidden in a message substitution, a subshell's `cd` read as persisting, quoted values behind a launcher; and the directory model diverging from bash in seven more forms (`cd -P`, `declare -x`, a lone `GIT_DIR`, typed marker words, a quoted paren, a process substitution, a nested substitution). The regression rounds caught the false denies each fix produced, including the documented release flow itself, `git -C "path with spaces"`, `-c "user.name=Jane Q Public"`, the toplevel idiom `git -C "$(git rev-parse --show-toplevel)"`, and `git checkout -b x && git commit` from a protected branch, which the refusal itself recommends and which now stands the block down. The suite grows from 211 to 352 cases, each deny shown allowed against the previous hook first. The cost is latency: a plain `git status` call takes roughly twice as long as before and a six-clause command about three times, from one policy read and one alias lookup per distinct target. The rounds stopped by decision, not because a round came back empty: five rounds in one day each found a new class in the same place, the text scan inferring runtime state, and the architecture that removes the class rather than the instances is its own issue. Seam 5, a git verb inside quoted prose, stays open by decision; the header now also names the structural limit, a git command inside a file the command runs, which belongs to the sandbox and the remote ruleset. Closes #34.
- **The guard defers only to a local hook that can see Bash.** The 2026-09-20 audit filed one conflict claim against the package, the guard's stand-down on any non-empty `PreToolUse` array in the repo's settings file, and both skeptics refuted it down to a narrow bug: an entry whose matcher names other tools (`Edit|Write`) never sees a git command, so deferring to it gave up enforcement for nothing while the checker's `guard` family certified the same file. Both now read the matcher; an entry counts only when its hooks array is non-empty and its matcher is absent, empty, `*`, or a regex that matches `Bash`. A matcher neither jq nor RegExp can read fails the test in both, which leaves the plugin hook armed and the family warning. Shown failing first against the previous hook and checker.
- **The worktree is the default for parallel sessions, not the preference.** "Treat git state as shared across sessions" reserved the worktree for judgment, and a rubric that lets each session decide whether anyone else is in flight is one every session answers in its own favor, so parallel sessions kept colliding on branches made in the main checkout. The rule now makes the worktree the default and reserves a main-checkout branch for a single-commit change when the agent list and `git worktree list` both show no peer; the guard's commit refusal leads with the worktree command and names the same two lists.
- **Twenty-five rules cite the native floor a re-audit against Claude Code 2.1.278 confirmed, and one drops the floor it never had.** Two multi-agent workflows re-ran the 2026-09-02 audit: 136 rules and mechanisms, 0 confirmed duplicates, 0 confirmed conflicts, 85 complements, 51 uniques, 1 downgraded claim (the guard item above). Almost every reword is attribution rather than substance: an Anchor or floor sentence that claimed something the docs do not say, or stated a gap more flatly than they support. Six open questions were settled against the live harness, one of them in the rule's favour (`--bare`, `--safe-mode` and `--restricted` all exist; the report was wrong). The `database.md` Don't section's anchor claim is corrected. The raw facts, classifications, skeptic votes, report, and both workflow scripts are banked outside the repo; `docs/handbook/sources/harness-survey.md` gains a dated section with the counts, the answers, and the corrected citation for the multi-hook combination fact. Rule prose, minor under ADR 0011. Issue #51 items 1 and 4, and PR #55.
- **The model rule states the substitute-and-warn floor.** "Set the model explicitly on every subagent and workflow agent" said a blocked tier had to fail loudly rather than quietly fall back; on 2.1.278 the harness steps a call outside the allowed list down to the newest allowed model in its family and warns only in the run's own view, so a pinned tier is a request the run can silently step down from, and the checker plus the fork's explicit model map are what make the request visible. The handbook drops two stale claims (the subagent-model environment variable is no longer the only session-wide default, since a force variant now exists, and per-call model and effort options are now in the public workflows doc), and the rule and handbook name what each of the checker's four exit codes means. PR #54.
- **The rule-load positive control names the rules it has not seen.** `house doctor` reported `<n> of <m> vendored rules seen` and stopped, which announces a problem without saying which file to open, so the reader greps the log by hand for something the probe already knew. The line now continues `; not seen in this log: <names>` whenever the count is short, and `--json` carries the same list as `ruleLoadProbe.vendoredUnseen`. The wording is deliberate: the log self-trims at its cap, so absence from it is evidence about the log and not proof a rule is dead, and the line fails toward under-claiming rather than calling a healthy rule broken. A positive control plants one unseen rule beside one seen rule and asserts the seen one is not named; the negative control asserts the suffix is absent entirely when every rule is accounted for. Both were shown failing against the previous line. Found in this repo, where the control read `4 of 5` for days: the unnamed rule was `github.md`, which never loaded here despite a `paths:` list whose globs match tracked files. That defect was reported upstream as anthropics/claude-code#93435 and no longer reproduces on 2.1.278, where the same file loads on the first matching read; the upstream issue is closed with the evidence. PR #50, issue #51 item 1.

### Fixed
- **The `/deep-research` checker's edges.** A repo path with a space crashed it with ENOENT, which a caller reading the exit contract misread as drift (`fileURLToPath` now). An explicit `--binary` that was not a readable file fell through to the installed binary and reported "unchanged" for the wrong one; it now exits 3 naming the path. Both sunset triggers were over-broad: `model:` anywhere in the native body, including a prompt string, and object args alone, which the Workflow tool already accepts; the first is scoped to the five agent-option regions the pin anchors locate and the second requires an actual model-map read, with a prose `model:` and object-only args as negative controls. `--rebuild` refuses an existing target unless `--force` is passed and creates the parent directory. The usage header says the binary locator is POSIX-only. Every fix shown failing first. Found by an Opus review of the feature against the installed 2.1.278, which also confirmed the native script still names no model, the fork's five pins still match exactly once, and the verdict today is correct. PR #54.
- **The InstructionsLoaded logger sweeps a stale temp file, and its trim path has the test it lacked.** A hook killed between writing its trimmed copy and renaming it left `.<key>.jsonl.<pid>.tmp` beside the log forever; the trim now removes a sibling temp file whose pid is not live or whose mtime is older than five minutes, best effort, and never a live trimmer's own file. A direction-only test seeds a log just under the cap, fires sixteen real hook processes at once, and asserts only what the code promises: every process exits 0 with empty stdout, every surviving line parses, every surviving path is one the seed or the burst wrote, and no count, because the count is exactly what the trim window cannot promise. Issues #45 and #46, PR #53.

### Added
- **A checker that keeps the `/deep-research` model fork honest, and retires it.** The bundled workflow names no model on any agent call and takes only a question string, so a wide research fan-out runs at whatever tier the session is in; the claude-code module now vendors `scripts/house/check-deep-research-upstream.mjs`, which reads the native script out of the installed Claude Code binary, rebuilds a fork with a model on each of its five stages and an `args.models` map, and reports one of three verdicts: unchanged, drifted (rebuild and record the new hash), or sunset (exit 2, the native workflow now sets its own models and the fork is deleted). The script text is never committed, since it is Anthropic's and this repo is public. Seven tests plant a fake binary and cover both controls, both sunset triggers, a refused rebuild, and a binary without the script. The rule "Set the model explicitly on every subagent and workflow agent" gains the sentence that points at it. PR #52.

## [0.9.1] - 2026-09-09

The InstructionsLoaded logger stops losing lines when rules load together, so doctor's count can be trusted; `house init` stops freezing slot defaults into the adopter's manifest; a public repo can mark its Actions minutes unmetered; and the github module gains a rule for the community files the platform looks for. Patch under ADR 0012: a hook fix, an init change, rule content, and a widened slot value, none of which removes or renames a named surface.

### Fixed
- **The InstructionsLoaded logger appends instead of rewriting.** The hook shipped in 0.9.0 read the whole log, added a line in memory, and wrote the file back, so two hook processes firing in the same instant lost whichever line landed first, and one file read that matched two rule globs was enough to make `house doctor` report a rule as never loaded. The hook now appends with one small O_APPEND write per event and trims only when the file is over its cap, writing the trimmed copy beside the log and renaming it into place. The one window left is stated beside the code: an append that lands inside a trim is lost, confined to a cap crossing and undercount-only, never a phantom load. Doctor's `last load` is the newest timestamp rather than the last line in file order. A concurrency test fires sixteen real hook processes at once and was shown failing against the 0.9.0 hook. Doctor also ignores a `ts` that is not a real timestamp, so a garbage value that sorts above every real one cannot pin `last load` for the life of the log. Issue #37.

### Changed
- **`house init` writes intent, not defaults.** A fresh `house init --apply` now writes `config: {}` for every module instead of copying every declared slot default into `house.json`, so an adopter follows a future default instead of pinning the one that was current at init. The docs module is the one exception, and it now writes what the probe found rather than nothing at all: `haystackDirs` for each conventional directory present, and `roots` only for a directory that actually holds a markdown file. Because the probe had never run, a fresh manifest carried empty lists for both before this release, so a new adopter gets the docs-root coverage assertion and the haystack scan for the first time, while an existing manifest is untouched. Render already fills an absent slot from the module's declared default and the vendored checker carries its own fallback per slot, so nothing changes for an existing manifest; a parity test proves `{}` and a fully seeded manifest render and check identically. Two things surfaced on the way: the docs probe had been dead code since it sat under a `detect` branch while docs defaults to `on`, and the sync skill and schema said the version pin is bumped by hand when `house render --apply` has written it since 0.5.0; both now tell the truth. Next-cycle item 2 of #36.
- **`actionsBudgetMinutes: null` means unmetered.** A public repo's Actions minutes are free, so the minutes family now suppresses its budget warning under an explicit `null` and prints an advisory saying why, rather than going silent. An absent slot still means the default budget. The rule "Budget Actions minutes as account-wide money" says when to set it. Backlog item 6 of #2.

### Added
- **A github rule for the community files the platform looks for.** "Ship the community files the platform looks for, and keep issue intake as forms": the code of conduct, a security policy with a reporting route, the contributing guide, YAML issue forms with blank issues disabled, and the pull-request template. Nothing local enforces it; the Anchor names the platform's community-profile endpoint as the check at adoption, and the handbook section carries the relaunch observation that the endpoint's `issue_template: null` is how it reports a form directory rather than a missing template, which is why the endpoint is confirmed by hand instead of read on faith. Backlog item 6 of #2; the "command-name idiom" slot from the same item is dropped, since no record says what it meant. Re-syncing vendors ten more lines of `github.md`, 161 to 171, and two more lines of `.house/INDEX.md`, so a repo holding `.claude/rules/house/*.md` under a 171-line limit, or sitting within ten lines of its `maxCoLoadLines` ceiling on `.github/**`, clears that first.

## [0.9.0] - 2026-09-09

The branch guard reads a command by walking its tokens instead of matching adjacency, which closes a dozen bypasses and lets a tag-only publish through; the InstructionsLoaded positive control ships with the plugin; two refusals learn to name their remedy. Minor under ADR 0012: the guard change tightens what is denied, which ADR 0011 classes as breaking, and below 1.0 that class takes the minor; every other change here is patch-class.

### Changed
- **Breaking: the branch guard denies more, and reads more.** Every reader of the command now works from one token walker that finds the `git` token, skips global options, and lands on the verb, so a global option between them (`git --no-pager commit`, `-p push`, `--exec-path=`) no longer defeats every rule; a clause holding a second git command inside an argument (`-m "$(git push …)"`) is walked too. Every clause is read, not just the first, so a push hidden behind `&&`, `;`, `&`, `||`, `|`, a newline, a subshell, a backslash, `2>&1`, `$IFS`, or `${x:-…}` is refused like the one in front of it. Backslashes are read the shell's way before anything else (a continuation joins, an escaped quote vanishes whole, any other escaped character stays), so `gi\t commit` and `mas\ter` are what they spell. A message value that would expand is left in view for the verb scans; `-c` values and target resolution use a blind strip of one whole shell word, which also closes the quoted `-c` seam the hook had carried as open. From any branch a push is refused when it carries `--all`, `--branches`, `--mirror`, `--prune` (or any prefix git accepts), a wildcard or computed refspec (`refs/heads/*`, `m?ster`, `$b`, `{a,b}`), a `heads/master` destination, or a `-c push.*` / `remote.<name>.push=` key, and a computed verb in command position (`git pu${x}sh`) is refused outright. Each closed form was confirmed against the 0.8.0 hook first and is pinned in `tests/hooks/run.sh`, whose case count goes from 87 to 203. The visible cost: `git push origin $BRANCH` and other computed refs now refuse with a message that says to spell the name. Recorded as breaking per ADR 0011; the digit follows ADR 0012. Issue #1.
- **A lengths refusal names the second step.** When a file is over its ceiling and a matching, shape-valid `ratchetRaises` entry is on record, the finding now ends `; a ratchetRaises entry to <n> is on record, re-run with --accept-lengths to apply it`, the footer's third remedy names the flag, and the docs rule, its handbook chapter, README, and CONTRIBUTING name it in their raise sentence. The tighten stays gated on the flag, per ADR 0003. Issue #27.
- **`house render` warns only on a dropped glob the adopter wrote.** A dropped path that appears in the module's declared default list is a known alternative convention (`tests/**` beside `test/**`) and prints nothing in text mode; `--json` lists it under `droppedDefaults`. A dropped path from `house.json` keeps the warning, same wording. The drop itself is unchanged. Issue #25.
- **A guard refusal whose verb sits only inside a quoted string says so** and names the file route (`--body-file`, `-F`). The decision is unchanged; only the words are.

### Added
- **A tag-only push is allowed from a protected branch.** `git push origin v1.2.3`, `git push origin refs/tags/v1.2.3`, `git push origin tag v1.2.3`, and `git push --tags origin` pass a positive grammar: exactly `--tags` as the only flag, a remote git knows, tags that exist and are not also branch names, no colon, no leading plus, the tag push as the only git command in the call, decided over every clause. Anything else, including git's `--tag` abbreviation, `--follow-tags`, `--delete`, a force flag, or another git command chained with it, is refused, and the refusal names the allowed forms. The documented release step is runnable as written again. Issue #1.
- **The `InstructionsLoaded` positive control ships with the plugin.** `hooks/hooks.json` now declares `hooks/instructions-loaded.mjs` beside the branch guard. On every instruction-file load it appends one JSON line (timestamp, file path, load reason, session) to a machine-local log under the Claude config directory, keyed by checkout the way the memory-index check derives its path (ADR 0008). It never blocks a session and never touches the repo. `house doctor` reads that log and reports evidence rather than a declaration: `rule-load positive control: plugin hook; log <path>: last load <ts>, <n> of <m> vendored rules seen`, or the no-log-yet form, or `repo (.claude/settings.json)`, or `none wired`. The old probe was a substring search over two settings files that could not see a plugin-supplied hook and counted the git-ignored local file; `repo` now means a parsed, non-empty `hooks.InstructionsLoaded` array in the committed settings file, mirroring the guard predicate. Issue #26.
- **A github config slot for the worktree cleanup kill-list.** `modules.github.config.worktreeKillProcesses`, default `["node", "npm"]`, replaces the four hardcoded names in `cleanup-worktree.sh`, two of which were one project's static-site leftovers. Only an array of strings is honoured; a non-array value falls back to the default and says so on stderr; an explicit `[]` means kill nothing. Backlog item 6 of #2.
- **ADR 0012: below 1.0, the breaking class spends the minor.** ADR 0011's three classes stand; only the digit mapping changes. Below 1.0 the breaking class takes the minor and every other change takes the patch, the mapping npm caret ranges and Cargo assume for 0.x; at 1.0 it becomes major, minor, patch. 0.6.0, 0.7.0, and 0.8.0 were all additive and would have been patches under this record. README, CONTRIBUTING, and the handbook's versioning section follow, and each release heading's summary sentence now names its class and the record it follows.

## [0.8.0] - 2026-09-08

Two rules earned by failures this cycle: one for a publisher whose key stopped spanning its source's grain, one for the text a guard rewrites before it decides (minor under ADR 0011: rule content only, no config slot, hook contract, or layout moved).

### Added
- **New `data-pipelines` rule: "Key a projection on its source's whole grain, and prove that grain
  with a constraint".** A migration widened what makes a row unique in a source table; the
  publisher projecting that table kept the old key, so two rows that now differ collapsed onto one
  key and the batch died with a cardinality violation two systems downstream. The rule says to key
  a published projection on the whole natural key of its source and widen it in the same change,
  to prove the grain with a unique constraint on the source rather than trusting the query that
  reads it, to treat a column addition as breaking whenever it widens what makes a row unique, and
  to assert the projection's write key against that constraint as a run invariant. It complements
  rather than restates the surrounding tooling: every schema-evolution tool classes an addition as
  the safe case and none of them ask whether the grain moved, and the closest neighbour warns only
  that an incremental model's key is not itself tested. The handbook chapter carries the incident
  and the sources.

### Changed
- **"Make a must-hold rule a hook" now covers the guard's text handling, not just its exit paths.**
  Failing closed was stated for a crash, a missing helper, and an unreadable payload, but not for
  the rewriting a guard does to a command before matching it. The rule now says to err toward
  rewriting less than intended, because text left in can only add denials while text wrongly
  removed hides the verb and is a bypass, and to pin both directions in the tests, since the
  tidier-looking pattern is usually the one that removes too much. The handbook chapter carries the
  case that earned it: the fix for the 0.7.0 flag-stripper defect had an obvious companion change
  that would have turned a false refusal into a real bypass on protected branches.

## [0.7.0] - 2026-09-08

The settings rule gains the shape that stops a permission list accreting, and the settings template ships a deny list naming each tool's escape hatches. The branch guard stops refusing a commit because of the directory's name (minor under ADR 0011: rule content and a template, no heading, config slot, hook contract, or layout moved).

### Changed
- **The settings rule now names the shape that stops a permission list accreting, and the
  settings template ships a deny list.** "Keep the committed settings narrow and the local
  settings local" already said to prune on a cadence; it did not say why the list grows or what
  shape stops it. The harness writes an allow rule from the verbatim command text, so the list
  grows one exact invocation at a time and never converges. The rule now says to allow a tool
  broadly and deny its escape hatches, to write each deny in both the leading and the interior
  form, to run a pattern against both the invocation it must block and the innocent one it might
  catch, and to say in the file that this is a shape rather than a boundary. It also records that
  an agent can tighten a settings file but cannot grant itself a permission in one, which decides
  who makes each half of the edit. `plugins/house/templates/settings.json` now carries a
  `permissions.deny` block naming the inline-code flags on `node` and `python3`, `-c` and
  `--exec-path` on `git`, and the `psql` shell escape. The template is a reference exemplar and
  is not scaffolded into a repo by `house render`, so no existing adopter's settings change; copy
  the block by hand if you want it. The matching handbook chapter carries the evidence.

### Fixed
- **The branch guard no longer refuses a commit because of the directory's name.** The flag
  stripper in `plugins/house/hooks/no-direct-master.sh` matched its `-m`/`--message`/`-F`/
  `--file`/`-c` alternation anywhere in the command, including inside a word, so a worktree or
  clone whose path held a segment beginning `-c`, `-m`, or `-F` had the rest of that segment
  eaten as if it were a flag value. Target resolution then parsed out a path that does not
  exist, fell back to the session checkout, and refused a commit made from a perfectly good
  feature branch. The flag must now start a token. A boundary on the other side of the flag was
  tried and rejected because it leaves git's own attached form unstripped and hides the verb
  from the deny patterns, which would turn a false deny into a bypass; both directions are now
  pinned in `tests/hooks/run.sh`. Reported as issue 17, and the addendum to issue 1.

## [0.6.0] - 2026-09-02

Rule prose names the native Claude Code feature each rule builds on, after an audit found no duplicates or conflicts with the harness; no heading, config slot, hook contract, or layout changed (minor under ADR 0011).

### Changed
- **The package's own mechanisms now name the native Claude Code feature they build on.** The
  bootstrap and revise-docs skills say what the harness's own init command and machine-local
  memory notes already do before they say what they add. The conventions chapter records that a
  plugin has no native component that ships rule files or instruction content as project context,
  which is why house renders and vendors, and that session resume and harness memory carry state
  on one machine only, which is why the carryover issue is the shared tier. The github chapter
  states that every matching PreToolUse hook still runs and the most restrictive decision wins, so
  the branch guard's deference to a repo-local guard is a deliberate migration choice rather than
  something the harness requires, and that the guard family reports what is recorded, not what is
  enforced. The checker's drift and lengths family comments name the hosted reviewer and the
  harness's own auto-memory measurement as their floors, and the branch guard hook's fail-open
  block now lists the sessions and tool routes where it never sees the command at all. Skill
  prose, handbook prose, and comments only: no behavior change.
- **The `claude-code` and `docs` rules now name the native Claude Code feature each one builds
  on.** Eleven rewords across the two rule files, with the matching handbook chapters gaining a
  `Native floor` line per section that names the harness feature and cites its documentation, so
  a reader arriving from the Claude Code docs sees an extension rather than a restatement.
  Substance is unchanged: no heading, config slot, hook contract, or file layout moved.
- **Accuracy fix in `claude-code.md`, "Make a must-hold rule a hook".** The rule said a hook's
  matcher is best-effort, which is what the documentation says about a hook's fine-grained `if`
  filter, not about the event matcher; it now says to keep the decision in the script rather than
  in that filter. The same rule now also names the floor under a hook: a deny rule is evaluated
  whatever the hook returns, and a session started bare, in safe mode, or in restricted mode loads
  no project hooks at all.
- The `engineering`, `github`, and `testing` rules now name the native Claude Code feature each
  one builds on, so a reader arriving from the harness docs sees an extension rather than a
  restatement. Twenty headings gained a clause naming their floor: the eval runner's no-plugin
  baseline arm, a PreToolUse denial, hosted review's non-blocking check run, auto memory, a
  blocking hook's verbatim stderr, plan mode, `--bare` and the locally computed cost figure, the
  Action's opt-in cost levers, Bash permission-rule matching, worktree cleanup and the worktree
  sweep, deny rules on Read, the sandbox's Bash-only scope, CLAUDE.md as context rather than
  enforcement, the runner's cost ceiling and grader types, and hook debugging. The matching
  handbook chapters gained a dated `Native floor` line per heading with its citation. No heading,
  config slot, hook contract, or file layout changed.
- The `database`, `deployment`, `data-pipelines`, and `llm-output` rules now name the native Claude
  Code feature each one builds on, so a reader arriving from the Claude Code docs sees an extension
  rather than a restatement, and the matching handbook chapters cite that floor with its source.
  One of these is an accuracy fix: the named-deploy-script rule's anchor claimed a settings
  allowlist that omits the platform CLI is what refuses it, when an allow entry only skips a prompt
  and a deny rule is the layer that blocks.

## [0.5.0] - 2026-09-02

First public release. Everything below shipped in this version; earlier sections describe the private predecessor.

### Changed
- **The em-dash check is now a config slot, `modules.docs.config.emDash`, and its default surface
  changes.** It used to scan rule files and nothing else. The default is now `{"mode": "public",
  "paths": ["README.md", "CHANGELOG.md", "docs/**/*.md"], "exclude": []}`: public prose, where an
  em dash is a tell a reader actually sees, rather than the rule files, which ADR 0010 already
  gates upstream at authoring time.

  **Adopters on the default lose rule-file em-dash coverage and gain README, CHANGELOG, and docs
  coverage.** Sync does not propose new slots, so an adopter that never sets the slot moves to the
  new surface silently. Two paste-in values for `modules.docs.config`:

  Keep the old surface and add the new one:

  ```json
  "emDash": { "mode": "all", "paths": ["README.md", "CHANGELOG.md", "docs/**/*.md"], "exclude": [] }
  ```

  Turn the check off entirely:

  ```json
  "emDash": { "mode": "off" }
  ```

  `mode` is `public`, `all` (the public paths plus every rule file), or `off`. `paths` and
  `exclude` entries are a glob string or the `{"path", "why"}` object form, matched the way every
  other docs path slot is; `exclude` narrows `paths` and can never drop a rule file under `all`.
  A malformed field is a `manifest` finding and falls back to its own default, so a typo reverts
  that field to the default set rather than turning the scan off, and the manifest family names it.
  An explicit `"paths": []` is a second off switch: an empty array wins over the default, scans
  nothing, and is not a defect. The finding is otherwise unchanged: family `shape`, message
  `em dash character`.
- **The plugin and marketplace descriptions are rewritten for a general audience.** They are what
  an adopter reads in a plugin listing, and they used to open with the author's name and assume a
  reader who already knew what the package was for. Nothing about the plugin's behavior changes.

### Added
- **The package now states its license, by path.** `LICENSE` carries MIT and `LICENSE-DOCS`
  carries the CC BY 4.0 legal code, both verbatim from their canonical sources. `NOTICE` says
  which path takes which: MIT for the checker payload, the CLI, the hook, module `files/`
  directories, the schema, `scripts/`, `tests/`, and the JSON manifests; CC BY 4.0 for rule
  files, skills, markdown templates, `docs/`, `README.md`, and this file. Code examples inside
  documentation are MIT wherever the surrounding prose sits, so a snippet can be pasted without
  an attribution string attached. The expression for the repository as a whole is
  `MIT AND CC-BY-4.0`, and `package.json` and `plugins/house/.claude-plugin/plugin.json` now
  carry `"license": "MIT"`. Until now a vendoring repo had no stated terms at all, which is the
  one question an adopter cannot answer for itself. `NOTICE` also carries an attribution for
  every upstream in `docs/handbook/upstreams.md` that contributed text, structure, a schema
  shape, or a working method, and says why the one share-alike upstream in that ledger
  propagates no condition here. The same relaunch adds the community files an adopter looks for
  before filing anything: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, and the four
  issue forms under `.github/ISSUE_TEMPLATE/`.

- **A written breaking-change policy: rule content is minor, and major is the named surface**
  (`docs/decisions/0011-rule-content-changes-are-minor.md`). Rewriting a rule, adding a heading,
  adding a default-off module, or adding an optional schema key is a minor. Renaming or removing
  a rule heading, removing or renaming a config slot, tightening what the branch guard denies,
  changing the `house.json` or vendored-tree layout, and raising the Node floor are the breaking
  classes. The reasoning is that nothing reaches an adopting checkout without a person running
  `/house-rules:sync` and approving the printed plan, and the checker's report of a newer release
  is a warning that never fails a run. Below 1.0 a breaking change is still announced as one in
  this file and carried by the next minor. `docs/handbook/conventions.md` points at the record
  from the paragraph that enumerates the public surface.

## [0.4.1] - 2026-09-01

### Fixed
- **A no-op repo-local guard file no longer disarms the branch guard, and the checker no longer
  <!-- docs-drift-ignore: a CONSUMER-side path; this repo ships the hook at plugins/house/hooks/ and has no vendored copy of its own -->
  certifies one** (#27). The hook deferred to `.claude/hooks/no-direct-master.sh` by mere file
  EXISTENCE, so an empty file, or one containing only `exit 0`, removed branch protection
  entirely. `checkGuard` certified that same file by bare `existsSync`, so the two failures
  compounded: the repo reported a reachable guard while nothing enforced anything. Protection
  reported but absent is worse than no guard, because it is the state nobody investigates.

  Both sides now share one predicate: a local guard file counts only if it has a line that is not
  blank, not a comment or shebang, and not a bare `exit 0`. The predicate fails toward DENY --
  a local guard whose shape is unrecognized leaves the plugin hook armed, costing a branch
  creation rather than a miss. That is the direction #27 asks every allowlist in this file to fail
  in, and the settings.json branch beside it already worked this way.

  The old behavior was pinned as intended by a test that planted an `exit 0` stub and asserted
  deference; that case now asserts the opposite, with five stub variants beside it.

  No adopter is affected: none of the six repos has a repo-local guard file.

### Note
- The parsing-class bypasses in #27 (a space-quoted `-c` value, a `-c` body that changes
  directory, backslash-escaped verbs) are deliberately NOT addressed here. They need the redesign
  that issue describes, not another increment; three review rounds on PR #28 showed each added
  parsing rule opening a new seam. This change is in the other category: it removes a disarm
  rather than parsing a command better.

## [0.4.0] - 2026-09-01

### Fixed
- **A documented path's existence is a property of the repo, not of the machine.** The drift
  check's kind-(c) fallback probed the DISK after a tracked-set miss, so a path that is
  gitignored by design resolved on a developer's checkout and never on a runner's:
  `npm run check:house` passed locally and the identical run failed in CI. repo-d carried
  <!-- docs-drift-ignore: these three are repo-d's paths, a different repo; they are the incident this entry describes, not a claim about this tree -->
  four such findings (`repo-g/.env`, `app/node_modules`, `.claude/worktrees/*` -- all
  correct paths, two of which must never be committed) and nobody saw them for a week, because
  its `pull_request` trigger was off over the Actions-budget pause (#21) and the local gate was
  green the whole time. A check that only passes where the untracked files happen to be is not
  a check.

  The fallback now asks git what it IGNORES rather than asking the filesystem what is there.
  Ignore rules are committed, so the answer is identical on every checkout, and "git deliberately
  keeps this out of the tree" is a better reason to exempt a path than "it happens to be on this
  disk". Glob-parent anchors go through the same door: that branch was a bare `existsSync` with
  the same machine-dependence. The probe asks for both the bare and trailing-slash spellings,
  because a `dir/` pattern matches only a directory and git cannot tell that a path it cannot see
  is one.

  Net effect per path: gitignored resolves everywhere instead of only where the file sits;
  untracked-and-unignored is now a finding everywhere instead of passing on the author's machine
  and failing in CI. Measured across all six adopters before the change: zero anchors depended on
  the disk probe, so no repo loses a passing anchor.

### Added
- **`local-only ignore` warning.** A path hidden only by `.git/info/exclude` or a global
  `core.excludesFile` still resolves, but those rules do not travel with the repo, so a fresh
  checkout will flag it. That is the same divergence in a quieter form, so it now warns (naming
  the two fixes: commit the rule, or list the path in `buildArtifactPrefixes`) instead of passing
  in silence.

### Removed
- `existsOnDiskCaseExact` and its `realpathSync.native` case-canonicalization, dead once the disk
  probe is gone. Case-exactness now comes from the tracked set alone, which is where it always
  actually came from on a fresh checkout.

## [0.3.2] - 2026-08-31

### Fixed
- **The branch guard reads an interpreter's `-c` body.** The message-argument strip removed `-c`
  and its value (meant for git's own `-c key=value`), which made a git verb inside an interpreter
  command invisible to every scan since v0.2.2 (#27). The hook now also scans a `-c`-retaining
  variant of the command and denies when either variant matches, so the change can only turn an
  allow into a deny. This closes the direct interpreter cases (an interpreter `-c` body running a
  commit on a protected branch, or a push to a protected branch from any branch). Two related
  bypasses stay open and are tracked in #27, deliberately not chased here because closing them
  means the command parsing the guard's own header warns against: a `-c` value quoted with spaces
  survives the strip, and a `-c` body that changes directory into another repo is target-blind.
  Accepted cost: any non-git command that takes a `-c` flag whose value quotes a git verb plus a
  branch name now refuses on any branch (a curl cookie-jar, a `grep -c`, a `python -c`, an
  ssh/docker `-c`), the same false-deny class as the existing quoted-verb behavior; git's own
  space-free `-c key=value` commands are unaffected.

## [0.3.1] - 2026-08-31

### Changed
- **A new carryover issue closes the one it supersedes.** The handoff skill's original form left
  every superseded session-carryover issue open, so finished sessions accumulated open issues;
  the new issue now closes its predecessor with a "superseded by" comment, keeping exactly one
  carryover open and the chain walkable in both directions.
- **The carryover form drops anything re-derivable from the recorded SHA.** Gate exit codes and
  count tables are out (they re-run in seconds and a re-run number cannot be fabricated); what
  remains is tree state, shipped PRs, the headline finding, the next-cycle list, and the
  deferred-vs-not-done split. The `Hand off through a carryover issue` rule and the handbook
  form spec say the same.
- **Post-sync feedback is one issue per item, never a digest.** The sync skill gains a step 8:
  findings only the package can act on are fixed upstream in the same session or filed as one
  closeable issue each in the package repo, ending the multi-item feedback-dump pattern.

## [0.3.0] - 2026-08-31

### Fixed
- **A rule file's own receipts stopped warning in every consumer.** A vendored rule file names
  this package's surface in its prose (`docs/handbook/`, `docs/decisions/`, `plugins/house/`,
  `tests/`), and none of those resolve in the repo that adopted it: two adopters were each
  carrying about 119 identical, unfixable warnings per run. Tokens under those four prefixes are
  now dropped in a consumer's managed files whose body matches `.house/lock.json`, and stay hard
  findings here. ADR 0010 records why the exception is scoped to lock-vouched managed files.
- **A plugin-guarded repo can clear the `guard` warning.** A new top-level `guard` key in
  `house.json` (`by`, `decided`, `why`) records that the branch guard comes from the plugin, so
  the repo no longer has to re-vendor the hook the plugin exists to retire in order to look
  compliant. The record clears the checker's warning and is never a stand-down signal for the
  hook, which still denies. `house doctor` now prints `plugin (recorded <date>)` or
  `plugin (unrecorded)` for the effective branch guard.
- **`bareScriptAllowlist` and `excludeFiles` entries take an object with a `why`.** Alongside the
  plain strings, `{"token", "kind", "why"}` and `{"path", "why"}` (also honored for
  `archiveDirs`) turn a permanent suppression into a dated record. ADR 0009 covers all three
  shapes.
- **The docs-drift ignore-file marker window skips YAML frontmatter**, so a document whose
  frontmatter sits above the marker is opted out as intended rather than scanned anyway.
- **`house check` always runs the plugin's own payload**, and says so on stderr, rather than
  silently preferring a vendored copy that may differ from what is installed.
- **`docs.config.packageRoots` re-roots script and path anchors** for a repo whose npm package
  lives in a subdirectory, so a token relative to that package resolves instead of warning.

### Added
- `dependabot.yml` ships as a one-time `github`-module scaffold, written only when the repo has a
  `package.json` for it to describe.
- A warning names any repo-authored rule file with no configured length budget, so a file that
  nothing measures is visible instead of silently unbounded.
- A ship-set invariant test holds the set of files a release actually ships.

### Removed
- The ungenerated `house:rows:start` / `house:rows:end` markers are gone from the CLAUDE.md
  skeleton. They claimed `house render` filled the table and nothing ever did; the table now
  carries an instruction to copy its rows from `.house/INDEX.md`.

### Notes
- Three upgrade hazards. (1) `guard` is a new top-level key: sync the vendored checker before
  adding it, because an older `.house/check.mjs` reports it as an unknown key. (2) A lock written
  before 0.2.3 has no `scaffolds` record, which suppresses the new `dependabot.yml` scaffold until
  `render --apply --scaffold` is run once. (3) A CLAUDE.md skeleton already scaffolded into a
  consumer does not pick up the marker removal; scaffolds are one-time by design, so edit that
  copy by hand. (4) `house check` runs the installed plugin's payload, so a repo pinned AHEAD of
  the plugin can get answers CI's vendored checker will not give; the command now prints a
  version-skew warning on stderr in that case, and the fix is updating the plugin.

## [0.2.6] - 2026-08-29

### Added
- **A rule for the auto-memory index**, in the claude-code module: one line per memory, and that
  line is the cue to open the topic file rather than the fact itself; move a fact the index is
  the only copy of down into its file before shortening the line; keep the newer cue when a later
  memory supersedes an earlier one; and read the load ceiling as a cliff, not a budget. Receipt in
  `docs/handbook/claude-code.md`, inventory rows AG-065 (port) and EXT-099 (fold).
- **`lengths` now warns on the auto-memory index.** It loads in full at the start of every session
  and the harness cuts it at 200 lines or 25KB, whichever comes first, with nothing in the session
  saying the tail was dropped. The check derives the path from `CLAUDE_CONFIG_DIR` (or the default
  config directory) plus the project directory name, which is the repo root with every separator
  turned into a dash, or `CLAUDE_CODE_PROJECT_DIR_NAME` when that is set beside `CLAUDE_CONFIG_DIR`
  (the harness ignores it on its own, so the checker does too). It warns
  past 140 lines, 17,500 bytes, or any line over 160 characters, naming the counts and the first
  three long lines.

### Notes
- The memory-index check is the first time the checker reads state outside the repo it was pointed
  at, so it warns and never fails, and it is silent when the file is absent: a CI checkout has no
  config directory, so the check is a no-op there by construction. The thresholds are compiled in
  with no `house.json` slot, because the caps belong to the harness rather than to a repo's policy.
  ADR 0008 records the boundary. Three cases in `tests/check/lengths.test.mjs` hold it: an
  over-threshold index warns at exit 0, a short one is silent, and an empty config directory is
  silent.

## [0.2.5] - 2026-08-25

### Fixed
- **Prose could disarm the branch guard.** Target resolution reads `cd <path> &&` and
  `-C <path>` out of the command, and a target that is not a repo is a deliberate fail-open. Any
  text naming a path that does not exist therefore pointed the check at nothing and a real commit
  on a protected branch was **allowed**. A heredoc body, a commit message, or a quoted string all
  did it. Confirmed against the shipped hook, then closed. (#27)

  The fix adds no parsing, on purpose. Three attempts to parse the command better were written
  and reverted this cycle, each having opened new seams; that history is on #27. A target parsed
  out of the command is now treated as a guess, and a guess that turns out not to be a repo falls
  back to the directory the command actually runs in rather than standing in for it. The guard no
  longer depends on the guess being right, and the change is monotone: it can only turn a former
  allow into a deny, so it cannot open a bypass of its own. A genuinely non-repo working
  directory still fails open, and a real `-C`/`cd` into another repo still resolves to that repo.

  Two corrections from review, neither of which reads the command any further. A **relative**
  target now resolves against the directory the command runs in rather than the hook process's
  own cwd (successive `-C` compose), so a valid `cd ../sibling-repo` is not misread as "not a
  repo". And the accepted cost is now stated where it bites: a target this same command
  **creates** (a worktree, a clone, a fresh `init`) does not resolve yet either, so it denies on
  a protected branch and must be split into two calls. The deny message used to recommend
  exactly that chained one-liner, which meant following the guard's own advice was refused; it
  now says to make the worktree in a separate call. Recognizing creation would mean parsing the
  command again, which is the approach that failed.

### Notes
- #27 stays open for its second confirmed bypass: `-c` in the message-strip list collides with
  every interpreter's `-c`, so a git command wrapped in `bash -c '...'` is invisible to the
  guard. That one needs the strip-list surgery that went wrong three times this cycle and is
  deliberately not attempted here.

## [0.2.4] - 2026-08-25

### Fixed
- **A one-time scaffold's own glob is no longer dropped on a first render.** A `paths:` glob was
  filtered against tracked files only, so on a first render `.claude/**` matched nothing and the
  `claude-code` module's default `claudeGlobs` collapsed to `CLAUDE.md` alone. A repo without one
  had the module vendor zero rules, which the manifest family reports as a finding, not a
  warning. Globs are now tested against the tracked tree plus the dests the render is about to
  write, which also means the `github` rule is vendored on the first render instead of the
  second. (#26)
- **`render` no longer deletes a rule file it just wrote.** A scaffold from the previous render
  is on disk but untracked, so it counted as neither tracked nor planned: the glob was dropped,
  the rule skipped, and the orphan sweep removed it. Two renders in a row with no `git add`
  between them flip-flopped. The render-target gate now mirrors the writer's conditions,
  `--scaffold` included.

### Changed
- **`render` never originates `CLAUDE.md`.** The skeleton is always written as
  `CLAUDE.md.house-skeleton`, matching what `bootstrap/SKILL.md` has always promised
  ("Bootstrap never originates the repo's root file"). Previously a repo with no `CLAUDE.md`
  received one authored on its behalf, opening `# TODO: Project Name`. This ships together with
  the glob fix above and not before it: alone it would have handed every fresh adopter a red
  checker. (#26)

### Notes
- **The branch-guard work planned for this release was reverted and is not shipped.** #27 is
  still open, and it now carries more than it did: two bypasses confirmed against the shipped
  hook (a heredoc body can steer target resolution into the non-repo fail-open, and `-c` in the
  message-strip list collides with every interpreter's `-c`), plus the record of three review
  rounds in which each attempted fix introduced new bypasses of its own that the committed
  suite never caught. The approach, incrementally patching a regex-based shell parser, did not
  converge; the issue proposes failing closed on ambiguity instead. Reverting leaves the hook at
  its known state with two documented holes rather than shipping an unknown one.

## [0.2.3] - 2026-08-25

### Fixed
- **A one-time scaffold is now offered once per repo, not once per `render --apply`.** The
  CLAUDE.md skeleton exists to be merged into `CLAUDE.md` by hand and then deleted, but every
  later render wrote it back, so each adopter re-sync had to `rm` `CLAUDE.md.house-skeleton`
  again to keep the commit clean. `.house/lock.json` gains a `scaffolds` list recording which
  templates a repo has already been given; a recorded template is not written again, whether or
  not its file survives. The record is keyed by template, not destination, because the
  skeleton's destination moves to the sidecar name once a `CLAUDE.md` exists. It is a record,
  never a hash: the tamper family reads `files[]` only, so nothing refuses on it and a repo may
  edit or delete a scaffold freely. (#23)

### Added
- **`house render --apply --scaffold`** ignores that record and writes back any missing
  scaffold. It still never overwrites a file on disk, so an edited copy is safe either way.

### Notes
- A lock written at 0.2.2 or earlier has no `scaffolds` key and is read as "already offered"
  for every template whose module gate passes right now, so the first re-sync at 0.2.3 is quiet
  rather than writing the skeleton one last time. The one case that seed cannot get right is
  pinned as a test: a repo that turns a module ON in the same render that upgrades it is seeded
  as though it had already been offered that module's scaffolds and does not get them;
  `--scaffold` is the way back, and that is why the flag exists.

## [0.2.2] - 2026-08-24

Findings from a multi-agent review of the whole checker surface (check.mjs, the render CLI, the branch-guard hook, and their tests) at v0.2.1.

### Fixed
- **Branch guard: commit-message text could pick where the branch check ran.** The
  target-directory resolution (`git -C <path>`, `cd <path> &&`) matched the raw command
  before message arguments were stripped, so `git commit -m "note: cd /nonexistent && push"`
  on a protected branch resolved to a non-repo path and hit the deliberate non-repo
  fail-open: an allow. Target resolution now runs on the message-stripped command, and
  `--message=...`/`-m=...` forms are stripped too. Hook tests carry the bypass cases and
  the real-`cd`/`-C` controls.
- **"Repo-local guard present" means one thing everywhere.** The hook defers only to a
  non-empty `PreToolUse` array in `.claude/settings.json`; `house doctor` reported `repo`
  for any `hooks` key (an empty block, a PostToolUse logger), and the `guard` family also
  counted a hook in `settings.local.json`, which the hook never reads. Both now mirror the
  hook, with a new `guard` test file.
- **Component drift resolves every configured extension.** The v0.1.2 fix stripped only
  `.astro`; a `Foo.tsx`, `.jsx`, `.vue`, or `.svelte` reference fell through unchecked.
- **Module defaults keyed by `module.json` name.** A module whose `name` differs from its
  directory dodged the disabled-module deviation check; the defaults reader now keys the
  way `house.json` and its sibling readers do.

## [0.2.1] - 2026-08-24

### Added
- **Every module's literal `defaultPaths` now sits behind a config slot** whose default is
  the historical set, so no co-load is unresolvable from `house.json` (#13 left `github`,
  `claude-code`, `database`, and `testing` hardcoded): `githubGlobs`, `claudeGlobs`,
  `dbGlobs`, `testRoots`. An adopter that has not set a slot renders exactly what it did
  before. (#19)
- **`coload` reports every over-budget rule combination**, once each, with the number of
  paths sharing it and an example path, instead of only the single worst path. The
  finding names the resolution order; `--json` `coloadWorst` is unchanged. (#19)
- **A raised `maxCoLoadLines` must be on the record.** New deviation kind
  `coload-ceiling` carrying the value as an integer `ceiling`; a ceiling above the default
  (400) with no entry whose `ceiling` equals it is a `manifest` finding, and a ceiling that
  is not a positive integer is one too. Adopters must sync the checker before adding the
  kind, since a v0.2.0 checker rejects it. (#19)
- **`init`, `render`, and `doctor` probe git-ignored house destinations** with
  `git check-ignore` and warn with the fix (ignore only the local settings file under
  `.claude/`, never the whole `.claude/` or `.house/` directory). `render --json` carries `ignoredDests`; `doctor` prints a
  `git-ignored house destinations` line. (#18)

### Fixed
- **A managed file git cannot see is no longer a silent zero.** The `manifest` family
  compares `.house/lock.json` against `git ls-files`: an entry on disk but gitignored is a
  `[gitignored]` finding (the drift/shape/lengths/coload families never read it); on disk
  but unstaged is an `[untracked]` warning telling you to `git add` it. (#18)
- **`render` writes the github scaffolds only when the github module is enabled.**
  `.github/PULL_REQUEST_TEMPLATE.md` and `.github/workflows/pr-checks.yml` belong to that
  module; a repo that disabled it (no CI, direct-to-main) no longer receives them, and ones
  already on disk are left in place with one note. (#18)
- **`expandPaths` dedups**: a slot value repeating a literal rendered the glob twice
  (`tests/**` in the testing rule). (#19)
- **`/house-rules:sync` skill text** now runs the real `house doctor` verb (the CLI has had
  one since v0.1.1) and tells the operator to stage rendered files by path.

## [0.2.0] - 2026-08-24

### Changed
- **BREAKING (namespace):** renamed the package, marketplace, and plugin to `house-rules`. Skills are now `/house-rules:bootstrap`, `/house-rules:sync`, etc. The GitHub repo is `dubbl-a/house-rules` (redirects preserve old links). The per-repo artifacts are unchanged: `house.json`, `.house/`, and the `house-managed` marker keep their names. Adopted repos pick up the new command names on their next `/house-rules:sync`; re-install with `claude plugin marketplace add dubbl-a/house-rules` then `claude plugin install house-rules@house-rules --scope user`.

## [0.1.2] - 2026-08-24

### Fixed

- **Component drift now resolves a spelled-out `.astro` extension.** A backticked
  `Foo.astro` reference was never matched against the component basename set (the
  `.` broke the CamelCase test), so a renamed `Foo.astro` reference went silently
  stale. The checker now strips a trailing `.astro` before resolving. (#14)
- **`render --apply` removes orphaned managed files.** When a module's `paths:`
  narrow until they match nothing, the rule is skipped -- but a copy from a prior,
  broader render used to be left on disk (a stale rule had to be `git rm`-ed by
  hand). Render now deletes any file under `.claude/rules/house/` (and any managed
  dest from the prior lock) that is no longer in the plan, so the vendored tree,
  the lock, and the plan stay in exact agreement. (#12)

### Added

- **Load-bearing default paths are now overridable.** The docs rule's document set
  (`README.md`, `CLAUDE.md`, ...) and the engineering rule's code roots (`src/**`,
  ...) moved behind config slots (`$docFiles`, `$codeRoots`) whose default is the
  historical literals, so a consumer can scope them to resolve a co-load without
  any existing repo changing behavior. (#13)
- **Lower-severity suppression holes now surface instead of passing silently** (#11):
  the disabled-module deviation check warns when module defaults are unreachable
  (P8); an excluded doc that never carried a `docs-drift-ignore-file` opt-out warns
  in consumer repos (P9); the co-load budget now counts the repo's own non-house
  `.claude/rules/*.md` and treats an always-on (no-`paths:`) rule as loading for
  every path (P12); and a whole-file `docs-drift-ignore-file` opt-out with no reason
  warns (P13). Empty `componentSuffixes`/`classPrefixes` stay a deliberate,
  documented no-op (P11).

## [0.1.1] - 2026-08-24

### Fixed
- CLAUDE.md length is now measured as a **warning**, never a silent omission. A missing `CLAUDE.md` limit in `house.json` (which previously disabled the check entirely) now warns, and an over-limit CLAUDE.md warns without blocking the gate (it is not ratchet-eligible; a trim follow-up clears it). Closes the repo-d v0.1.0 gap where a 492-line CLAUDE.md passed with zero findings because no limit was configured.

### Added

- The repo checker now closes a failing report with the three ways to fix a finding (change the
  document, change the code, or record the exception with its reason), with a positive and a
  negative control in `tests/check/cli.test.mjs`.
- `house doctor` reports whether a rule-load positive control (an `InstructionsLoaded` hook) is
  wired, so a rule whose `paths:` glob never matches is distinguishable from one that does nothing.
- `npm run check:traceability` runs the traceability gate on its own, and `npm run verify` and CI
  now both run it. It was a correct tool nothing called.
- `docs/handbook/conventions.md` states the package's public surface and what a version bump
  promises, plus the missing-harness gap that `plugins/house/evals/` answers.
- `docs/handbook/github.md` records how far a user-scope branch guard reaches and which branch
  protection is actually real per repo; the hook's own header now carries the same reconciliation.
- `docs/handbook/upstreams.md` records the ai-rulez and Packmind borrows that were made and never
  written down.

### Updated

- `CLAUDE.md.skeleton`: worktree detection before creation, worktree naming and seeding, the
  long-running-job trigger, the skippable-preview list, the unaffected control surface in a
  preview, and one library per job with its escape condition.
- Rule files gained the clauses their inventory rows promised: a retired figure gated absent from
  every surface and zero false positives as necessary but not sufficient (engineering), the
  present-and-absent render check (engineering), an unconfirmed authoring marker and a
  mechanically checkable near miss (llm-output), per-project service pinning (claude-code).
