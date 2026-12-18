<!-- docs-drift-ignore-file: a verbatim model reply, kept as returned on 2026-12-17 -->
## 1. Verdict on the draft

The draft would produce a useful critique of the reasoning behind the cuts, but it could give the maintainers false confidence that the cuts themselves were safe. I would make the review an audit of what changed, what evidence supported each kind of change, and whether the remaining instructions reach the sessions that need them.

## 2. Problems with the draft, most costly first

1. **It asks for an assurance the evidence cannot give.** No review of this checkout can establish that no adopter session loses a needed instruction. The native experiment covered five deliberately responsive rules, short sessions and no house plugin (`research/ablation/2026-12-15-native-load.md:71-77`). Ask which losses can be demonstrated, which protections can be verified and which risks remain unmeasured.

2. **It supplies the result without requiring a comparison with the original.** A missing instruction is particularly hard to notice in polished prose. For example, the old anchoring rule explicitly required verifying a claimed technology change against code (`v0.27.0:plugins/house/modules/docs/rules/docs.md:10`). The current paragraph lacks that sentence (`plugins/house/modules/docs/rules/docs.md:7-13`). Require a before-and-after account of each sampled obligation, including any surviving equivalent elsewhere.

3. **It omits the experiment most directly implicated in the shipped cuts.** The six trims cite 15/15 passes (`CHANGELOG.md:35`). Those pool ten Opus runs and five Sonnet runs, with only Opus receiving the unprompted variant (`research/ablation/2026-12-15.md:11-23,32-33`). Moreover, the anchoring prompt supplies a path its grader accepts (`research/ablation/cases/anchor-a-claim/task.md:7-9`, `plugins/house/evals/anchor-a-claim/graders/names-a-resolvable-token.md:3-5`). Audit whether each removed instruction was actually tested.

4. **The three layers omit delivery and maintenance.** A merge can preserve every sentence while changing who receives it. The renderer excludes the entire Claude Code module from the other agents’ block (`plugins/house/scripts/house:1154-1160`), relevant to the cross-module merge (`CHANGELOG.md:33`). Add a fourth layer covering rendering, discovery, enforcement, upgrades and regrowth.

5. **It conflates package size, session cost and upkeep.** The headings escape the co-load budget (`plugins/house/payload/check.mjs:2404`). The newer 92-session count mostly predates their deployment and misses voluntary reads (`research/rule-organization/2026-12-16-consolidation.md:17-32`). Require separate estimates for fixed, conditional and on-demand text, and separate evidence of maintenance savings.

6. **“Aligned” is simultaneously too restrictive and too permissive.** The fifth ground still requires every model (`research/rule-organization/2026-12-16-consolidation.md:46-56`), while ADR 0024 permits proposals on Sonnet evidence (`docs/decisions/0024-keep-claude-code-setup-detail-in-a-skill.md:35`). Conversely, confirming a citation cannot establish that a replacement skill will be opened. Separate factual validity, policy eligibility and authorization to implement.

7. **The independence safeguards are weak.** The supplied research opens with its own verdict (`research/rule-writing/2026-12-15.md:5-13`). An unrestricted sample lets a critic choose easy examples, and a refutation brief rewards plausible objections. Require a preliminary assessment from diffs and raw evidence before reading conclusions, mandatory coverage by change type, and the strongest counterargument to each finding.

8. **“Current practice” invites superficial comparisons.** An opened quotation establishes what a source says. It cannot establish that its advice transfers to this package. Separate documented harness behavior, vendor recommendations, empirical findings and conventions observed elsewhere. Require an explanation of applicability and contrary evidence.

## 3. What to keep

- Keep the three original distinctions. A defective grader and a defective rule need different remedies.
- Keep the read-only, pinned checkout and independent choice of examples within required categories.
- Keep source verification, explicit dissent and a separate section for challenges to owner rulings.
- Keep small, independently reviewed changes and owner-controlled releases.

## 4. The plan I would run

**Scope and materials**

Use one fresh Astra review at `3a37ca6`. Compare `v0.26.1` to `v0.27.0` for delivery, then `v0.27.0` to `v0.28.0` for shrinking, then HEAD for subsequent changes (`CHANGELOG.md:9-19,52-54`).

Keep the draft’s files, with these changes. I confirmed the following paths exist.

- Read the whole consolidation note, particularly its rejected merges and restored instruction (`research/rule-organization/2026-12-16-consolidation.md:74,90`). Add `research/rule-organization/2026-12-16-claude-code-setup.md:4-30` for the disposition of removed text.
- Add `research/ablation/2026-12-14.md:5-18` and `research/ablation/2026-12-15.md:5-33`. Inspect selected prompts, graders and recorded runs through `research/ablation/scripts/build-fixtures.mjs:57-74`, `research/ablation/scripts/run.mjs:2-15`, `research/ablation/scripts/grade.mjs:2-15` and `research/ablation/detail-cases/targets.json:2-10`.
- Add `house.json:14-46`, `plugins/house/scripts/house:1073-1111`, `plugins/house/hooks/session-start.mjs:154`, `plugins/house/payload/check.mjs:2404`, `tests/check/consumer-render.test.mjs:179-189` and `.github/workflows/adopter-preflight.yml:81-93`.
- Add both missing parts of the maintenance story and the second relocated procedure — `plugins/house/skills/revise-docs/SKILL.md:19-34`, `.claude/skills/adapting-to-harness-updates/references/dispositions.md:16-22` and `plugins/house/skills/run-deep-research/SKILL.md:2-9`.
- Demote `research/rule-loads/2026-10-17.md:7-25` to historical context. Retain ADR 0016 only for surviving decisions and history (`docs/decisions/0016-keep-the-claude-era-choices-measure-rule-volume-ship-phase-2-natively.md:8`).

**Questions, in order**

1. Which obligations, exceptions, reasons and discovery cues disappeared or changed meaning? Examine all six substantive trims, five merges and both skill moves. Sample the remaining categories and include an unchanged comparison.
2. Does each retained instruction arrive before the relevant decision, including new files, no-file actions, disabled modules, list off, plugin absent and non-Claude targets?
3. Would each proposed substitute actually prevent or correct the same mistake in those configurations?
4. Did the experiments test the removed detail, with a discriminating task and grader? Reconcile corrections, contamination, outstanding reruns and selection effects.
5. What evidence distinguishes the shipped incremental cuts from the experimental wholesale rewrite?
6. What savings survive accounting for headings, session-start text, skill discovery, retrieval and future updates?
7. Which current external recommendations materially change a decision here? Open primary sources and record URLs, quotations and applicability.
8. What would falsify the method’s assumptions most cheaply?

**Rulings I would challenge**

Keep Sonnet as a screening floor. Challenge any inference that its success establishes safety across models or that success without rules predicts success with shortened rules. The detail experiment reports six tasks where short scored below absent (`research/ablation/2026-12-15-native-load.md:112-117`). Retain the other rulings, interpreting zero added risk as a decision preference with explicit residual uncertainty.

**Output and disposition**

Return up to twelve findings, ranked by consequence and exposure, with the draft’s fields plus observed fact, inference, counterevidence and affected configurations. Include a coverage ledger, unsuccessful attempts to refute, unresolved questions and ruling challenges.

One review is enough to generate leads. Have a maintainer independently reconstruct each important comparison. For consequential behavioral uncertainties, commission targeted, blinded, matched old-versus-new Claude trials with unprompted tasks, controls, verified loads and predetermined stopping criteria. Add an absent arm when testing redundancy. Spend on those trials before another general critique.

A verified defect may justify a corrective PR. A plausible risk earns investigation. Apply the five grounds only to instruction removal, reconciled with current rulings. No cut, new gate, policy change or release follows solely from this review.

## 5. What I could not check in this run

I read selected passages, implementation paths, experiment records and an example historical rule. I did not read every rule, diff, grader, result or handbook chapter, inspect private adopter data, open external sources, or run experiments.

My least reliable judgment concerns what Claude models know unaided, when they retrieve skills, and how competing instructions affect them in long sessions. I would give my predictions there no independent evidentiary weight.