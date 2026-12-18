<!-- docs-drift-ignore-file: a verbatim model reply, kept as returned on 2026-12-17 -->
## 1. The answer in five lines

I would take **711 more words out** on high-confidence grounds, keeping every instruction and every rule heading.
**Always-loaded text: 17 of 2,602 words (0.65%)**, all from orchestration. I would leave the 1,324-word heading list intact for now.
**On-demand text: 694 of 24,456 words (2.84%)**, taking the package to 23,762 words.
Of those 694, **273 come from anchors** and 90 from HTML comments whose actual context cost is uncertain.
The larger opportunity is changing when procedures arrive. I would test that before commissioning another general prose trim.

## 2. Ranked moves

I read all 15 source files, the generated list and orchestration in full at `3a37ca6`. I counted whitespace-separated words, including Markdown, against replacement drafts held in memory. The savings below are additive. Confidence concerns preservation of the written instructions. I made no assumptions about what Claude would infer.

Rule filenames below are relative to `plugins/house/modules/*/rules/`, with unique basenames. `O` means `plugins/house/orchestration/ORCHESTRATION.md`. `L` means `.claude/rules/house/all-rules.md`.

| Move | Files and lines | Ground | Words saved | Loads | Strongest case for keeping it | Confidence |
|---|---|---|---:|---|---|---|
| Shorten the recurring `Don't` anchors | Twelve locations in §3, move A | Editorial explanation of inheritance | 106 | Demand | The longer version reminds authors that every prohibition needs a positive counterpart | High |
| Shorten source comments | All 15 rule files, line 1 | Maintainer metadata | 90 | Demand | Helps someone recognise a copied source file outside its normal location | High |
| Shorten handbook pointers | All 15 locations in §3, move B | Reference metadata, retaining destination and lookup method | 90 | Demand | A new adopter may need the ownership of the handbook spelled out | High |
| Remove introductory inventories | `deployment.md:4`, `evals.md:4`, `github.md:5`, `retrieval.md:4` | Descriptions of the following headings | 84 | Demand | Introductions orient readers who open a file manually | High |
| Remove first sentence of each introduction | `claude-code-hooks.md:4`, `claude-code-sessions.md:4`, `claude-code.md:4`, `engineering.md:4` | Contents summaries | 63 | Demand | Gives a quick overview of the division between files | High |
| Shorten three docs anchors | `docs.md:21,32,59` | Enforcement descriptions, with every condition retained | 63 | Demand | Longer explanations make the boundaries of the checks easier to follow | High |
| Shorten the coverage-map explanation in both files | `security.md:5`, `security-server.md:5` | Editorial philosophy and reference metadata | 38 | Demand | Explains why these rules are principles rather than incident-specific remedies | High |
| Shorten three engineering anchors | `engineering.md:41,83,95` | Enforcement descriptions and repeated rationale | 38 | Demand | Examples help a reader translate an enforcement name into an implementation | High |
| Shorten three length and shape anchors | `claude-code.md:12,20,43` | Tool descriptions | 36 | Demand | Warning versus failure, and the two memory ceilings, are easy to overlook | High |
| Delete “Each rule names what enforces it” and its longer variant | `docs.md:4`, `github.md:6`, `testing.md:4` | Description of the file format | 30 | Demand | Encourages readers to look for the enforcement line | High |
| Shorten repeated explanations that the package ships no scorer, report or quote checker | `retrieval.md:12,18,23` | Package inventory, retaining local responsibility | 21 | Demand | An adopter might otherwise assume those tools already exist | High |
| Shorten injection and roster introductions | `O:3,26–27` | Delivery metadata | 17 | Always | Identifies the origin of the instructions and how to discover the agents | High |
| Leave the deletion study in the handbook | `testing.md:72`, `docs/handbook/testing.md:86–90` | Historical evidence | 14 | Demand | The empirical observation makes the distinction between obsolete and redundant tests persuasive | High |
| Delete “Each exists because a pipeline failed quietly and the failure surfaced elsewhere.” | `data-pipelines.md:5` | Historical motivation | 12 | Demand | Explains the emphasis on silent failures | High |
| Remove “and this package's own `verify` runs its suites behind” | `testing.md:24` | Maintainer implementation example | 9 | Demand | Gives adopters a working example to copy | High |

For the inventory cuts, delete the indicated sentences outright, except `retrieval.md:4`, which becomes “For repos answering questions from a corpus.” Keep every sibling-file reference and loading condition.

The security introduction becomes “The handbook’s coverage map lists each rule’s standards and deliberate exclusions.” The testing sentence becomes “Delete a test in the same change that removes the code it covered, because nothing is left for it to guard.”

**What an anchor must carry.** Keep the check or artifact, the condition it tests, the consequence of failure, its scope, and anything the session must supply itself. Keep an exception or workaround wherever acting without it would be dangerous. Move historical motivation, tool provenance and evidence of effectiveness to the handbook.

For example, `engineering.md:41` can read:

> Anchor: data-pipelines’ `retro.mjs` rejects missing why or remedy and exits nonzero for hard violations. No check without that module.

And `docs.md:21` can read:

> Anchor: none (because fact placement requires judgment beyond length checks).

I would retain the existing anchor requirement. The checker requires an anchor per block, special syntax for `none`, and a maximum of three such entries (`plugins/house/payload/check.mjs:1800–1818`). The 4,620 anchor words contain considerably more operational information than their label suggests.

**Check-backed cuts.** I found no further instruction I would remove on this ground across all adopters. The strongest candidate is skill-name equality (`claude-code.md:38–43`). The checker rejects mismatches for tracked skills with a parsed name and directory (`plugins/house/payload/check.mjs:1977–1986`). The existing rule already concentrates that instruction in the heading and checker description. Keep both. Workflow enforcement admits waivers (`plugins/house/payload/check.mjs:3709–3720`), as does agent configuration (`:3962–3963`).

**Cross-file duplication.** I found genuine duplicates, but none I would remove unconditionally.

- `testing.md:97` and `evals.md:46` repeat seeded fixture regeneration and hand-authored provenance. Their default paths differ (`plugins/house/modules/testing/module.json:15–25`, `plugins/house/modules/evals/module.json:15–22`).
- `retrieval.md:22` and `llm-output.md:41` repeat whole-passage quotation matching. `retrieval.md:5` explicitly explains their independent enablement.
- `claude-code-sessions.md:21–24` and `O:99–107` overlap heavily. Orchestration can be disabled or absent (`plugins/house/hooks/session-start.mjs:151–160`). The sessions rule also carries additional review conditions.

The apparently wasteful repetition is sometimes the mechanism that delivers the instruction.

## 3. The three moves I would make first

I would start with the two largest repeated editorial patterns and the one saving that reaches every plugin-enabled session.

### A. Standardise the twelve inherited anchors — 106 words

Replace each of the following complete lines.

- `claude-code-hooks.md:31`, `claude-code-sessions.md:83`, `claude-code.md:54`, `github.md:139`

  > Anchor: each prohibition above is the negative of a rule in this file; that rule names the enforcement.

- `data-pipelines.md:99`

  > Anchor: every prohibition here inverts a rule above and is enforced by that rule's anchor.

- `engineering.md:118`, `evals.md:86`, `retrieval.md:41`, `security-server.md:47`, `security.md:64`, `testing.md:116`

  > Anchor: each prohibition is the negative of a rule above and inherits that rule's enforcement.

- `llm-output.md:82`

  > Anchor: each line restates a rule above, enforced by that rule's own anchor.

Use the same replacement everywhere.

```text
Anchor: each prohibition inherits its rule's enforcement.
```

Leave the three other `Don't` anchors alone. `database.md:64`, `deployment.md:62` and `docs.md:74` carry specific enforcement information.

### B. Shorten both pieces of introductory metadata — 180 words

At line 1 of every file listed below, replace:

```html
<!-- house source rule file; vendored into consuming repos by /house-rules:sync -->
```

with:

```html
<!-- Source vendored by /house-rules:sync -->
```

The renderer separately supplies the managed-file warning, source path and integrity hash (`plugins/house/scripts/house:1879–1888`).

At the following locations, preserve the existing handbook pathname exactly.

- `claude-code-hooks.md:6`, `claude-code-sessions.md:5`, `claude-code.md:5`
- `data-pipelines.md:6`, `database.md:4`, `deployment.md:5`
- `docs.md:5`, `engineering.md:5`, `evals.md:5`, `github.md:7`
- `llm-output.md:6`, `retrieval.md:6`, `security-server.md:8`, `security.md:7`, `testing.md:5`

Replace the following template, where `PATH` is the existing pathname.

```text
Each rule's background and evidence is under the same heading in the house-rules package's `PATH`.
```

with:

```text
Background and evidence under matching headings in house-rules’ `PATH`.
```

### C. Remove delivery narration from orchestration — 17 words

Delete only this sentence from `O:3`, preserving the conflict rule immediately following it.

> Injected into every session by the house-rules plugin.

Replace the opening of `O:26–27`:

> Pinned agents ship with the plugin as `house-rules:<name>`, and each one's description says when to use it. Each pins its model, effort, and tools:

with:

> Each plugin agent (`house-rules:<name>`) describes when to use it and pins model, effort and tools:

Keep the entire model assignment list, editing restriction and effort override.

For all three changes, require an independent comparison, render the package, compare the generated headings and first-line index entries, and run the existing checks. I verified in memory that the proposed cuts preserve all 136 headings, all 151 anchors and the 96 headings in this checkout's list. I did not run the build.

## 4. Structural options

These are **outside the 711-word estimate**. Each needs a Sonnet test.

| Option | Potential saving | Risk and cheapest useful test |
|---|---|---|
| Put the six-section briefing procedure in a plugin reference, retaining an explicit read-before-delegation instruction (`O:72–89`) | 145 words replaced by a roughly 10-word cue. **135 always-loaded words** saved before any subsequent read | The first agent may be dispatched without the brief. Compare actual first dispatches on an unprompted research task, grading every required field and prohibition. |
| Move rule-authoring detail into `plugins/house/skills/revise-docs/SKILL.md:57–76` from `docs.md:25–26,28–29` | 169 words replaced by a 13-word route. **156 on demand** on unrelated documentation work | A direct rule edit can bypass the skill. Test a README edit, a new rule and an archive-backed correction, including plugin-absent delivery. Keep the general punctuation rule in place. |
| Consolidate handoff format and routing into `plugins/house/skills/wrap-up/SKILL.md:270–308`, shortening `claude-code-sessions.md:64` | 89 words replaced by approximately 24. **65 on demand** | The skill requires explicit invocation (`:4,26–27`). Test a continuing investigation without asking for wrap-up, across PR, Linear and no-PR cases. Reading instructions must never authorize the skill's writes. |
| Separate skill authoring from general Claude configuration (`claude-code.md:30–49`, `plugins/house/modules/claude-code/module.json:17–35`) | **397 gross on-demand words** on matches that avoid the new file, less routing and file overhead | A session deciding whether to create a skill needs the rule before any skill file exists. Retain the decision and hazard cues. Test creation from scratch and modification outside `.claude/skills/`. |

I would investigate the briefing procedure first. Its potential saving reaches sessions that touch no rule file. Count the extra reads and tool costs before deciding whether the change pays.

## 5. Needs a test

**Shorter headings.** These are my first three experiments, with estimated savings on this checkout's always-loaded list and again in the corresponding body when loaded.

| Existing heading location | Proposed heading | Saving | Strongest objection |
|---|---|---:|---|
| `L:113`, `testing.md:70` | Delete tests with removed code and prove redundancy before deduplicating | 9 | “Prove” may cease to evoke the specific covering-test requirement. |
| `L:29`, `docs.md:34` | Keep files under budget. Cut when adding, trim on schedule, split only to narrow loads, justify ceiling increases in writing | 8 | The shortened schedule and ceiling language may weaken the fixed cadence and written-reason requirements. |
| `L:38`, `engineering.md:31` | Validate bodies before writing. Status codes cannot verify content | 6 | “Bodies” is less specific outside the HTTP example. |

**Same-file merge.** Combine `claude-code.md:30,38` under “Make procedures skills, not rules. Keep bodies short, references one level deep and names matching directories.” Retain both bodies and both enforcement statements. Saves 10 words in `L:8–9` and 10 on demand. The procedure-versus-rule decision may become less visible.

For each, **needs a Sonnet test**. Compare old and proposed native lists on an unprompted task requiring the least obvious clause. Use repeated runs, a planted failing control and grading of the actual edit. Stop on a demonstrated regression. A clean handful of runs alone cannot establish equivalence.

**Branch-policy implementation.** `github.md:132` contains 87 words, much of which describes the package's own hook. Its implementation lives in `plugins/house/hooks/no-direct-master.sh:13–61`. Moving the implementation inventory to the handbook could save about 55 on-demand words. The counterargument is strong. The inventory explains refusals adopters encounter, and the sandbox and cloud qualifications influence decisions. First compare the hook's actual refusal messages with every omitted case. Any uncovered operational fact stays.

**Rules leaving the list.** None yet. Test the community-files heading first (`L:83`, 15 words), because adoption already supplies part of it (`plugins/house/modules/github/module.json:19–24`). Use an existing adopted repo fixture missing its security policy and issue forms. Bootstrap alone does not cover later maintenance.

## 6. Where to stop

I would stop after the editorial cuts and the first successful delivery experiment.

- Protect `github.md:39,44,50,132–134`, `security.md:18,24–33`, `database.md:10,57` and `deployment.md:16–20`. Their length buys exceptions, fallback behaviour and distinctions between apparent and actual protection.
- Keep the setup-skill discovery instructions in `claude-code-hooks.md:5` and `claude-code-sessions.md:14–15`. A reference in the handbook cannot substitute for a session receiving them.
- Leave specialist bodies substantively intact. The historical load sample recorded only one automatic retrieval of several specialist files and none of database or retrieval across 92 sessions, with important measurement limitations (`research/rule-organization/2026-12-16-consolidation.md:17–32`).
- Protect heading cues even when the associated body rarely loads. Sonnet passed 40 of 50 tasks with the shipped list against 14 with scoped bodies alone (`research/ablation/2026-12-15-native-load.md:85–96`). The separate detail experiment scored 78 against 60 after shortening on Opus (`:98–115`).

Finally, make each future addition show its word delta separately for startup and on-demand text. The current render rewrites the co-load byte record on every application (`plugins/house/scripts/house:2737–2759`), and the list is excluded from that record (`plugins/house/payload/check.mjs:2404`). Neither protects these savings against regrowth.

**My recommendation is to spend the next measurement budget on delivery.** The remaining safe editorial savings are small, especially in the text every session pays for. No files were edited and no model trial was run.