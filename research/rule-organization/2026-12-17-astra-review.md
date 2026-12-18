<!-- docs-drift-ignore-file: a dated record; it quotes a draft and a model's reply as they stood, and names rules a later change may merge or rename -->
# A second vendor's model reviews how the rules are shrunk, 2026-12-17

For #821. The owner asked how GPT-6.3-Astra could give a critical review of the way this package reduces its rule text, against current practice for coding agents. This note holds the approach as first drafted, what the model said about the draft, the review it then ran, and what the session did with each finding. A point-in-time record. Read each figure as of this date.

## How this was produced

- The model ran through `codex exec` on codex-cli 0.177.4, model `gpt-6.3-astra` set by flag, read-only sandbox, in a checkout of `main` at `3a37ca6`. It read the repository itself. The effort setting is named beside each run.
- The session wrote the draft before the first run and did not change it afterwards. The model's replies are quoted or summarised under their own headings, and the session's judgment is marked as such.
- Only this repository was given to the model. No adopter repo and no session log.

## The approach as drafted

**The question.** Is the way this package shrinks its rule text safe and effective, and does it match current practice for instructing coding agents? Safe means no adopter session loses an instruction it needed. Effective means sessions follow the rules at least as well, at a lower cost in loaded text and in upkeep.

**What is under review.** Three layers, kept apart because a flaw in each is fixed in a different place.

1. The method: the rulings that decide what may be cut and how a cut is checked.
   - `docs/decisions/0016-keep-the-claude-era-choices-measure-rule-volume-ship-phase-2-natively.md`
   - `docs/decisions/0021-render-an-always-loaded-list-of-rule-headings.md`
   - `docs/decisions/0022-trim-rule-text-in-small-reviewed-steps.md`
   - `docs/decisions/0023-merge-rules-that-overlap-and-load-together.md`
   - `docs/decisions/0024-keep-claude-code-setup-detail-in-a-skill.md`
   - `research/rule-organization/2026-12-16-consolidation.md`, section "When an instruction may leave a rule"
2. The evidence the method leans on: the tests, their thresholds, and the load counts.
   - `research/ablation/2026-12-15-native-load.md` and its two addenda
   - `research/rule-writing/2026-12-15.md`
   - `research/rule-loads/2026-10-17.md`
3. The result that ships to adopters.
   - the 15 rule files, `plugins/house/modules/*/rules/*.md` (136 rules, 24,456 words)
   - the always-loaded list of rule headings, as this repo renders it: `.claude/rules/house/all-rules.md`
   - the session-start text, `plugins/house/orchestration/ORCHESTRATION.md`
   - the skill that took the setup detail, `plugins/house/skills/configure-claude-code/SKILL.md`
   - the block Codex reads, `AGENTS.md`

**Rulings in force.** The owner set these. The review may argue against one, in a section of its own, so that a finding that needs a ruling changed is never mixed with one that fits inside them.

- The lower model is the floor. A rule or an instruction may be proposed for removal when Sonnet follows it with no rules loaded, on a task that does not give the answer away. A stronger model passing is never evidence by itself.
- No over-engineering and no aggressive cuts: only moves that add no risk to the package or its adopters, with high confidence.
- Output quality is never traded for a small or moderate saving in tokens.
- A rule states a judgment and its reason in preference to a count or a cap.
- Hooks are kept for expensive or wasteful actions.
- A release is the owner's decision, one release at a time.

**How the model is run.**

- `codex exec`, model `gpt-6.3-astra` set by flag, read-only sandbox, from a checkout at a named commit. It reads the files itself.
- Two runs. The first reviews this draft and returns the plan as the model would run it. The second carries out the plan both sides agree on.
- Only this public repo is given. No adopter repo, and no session log from the maintainer's machine.

**What keeps the review critical.**

- It gets the materials and the question, not our verdicts on them.
- It is asked to refute. A finding names a concrete failure: an instruction lost, a test that cannot show what it is read as showing, text that loads where it does no work. Agreement counts only where it says what it tried to break.
- An outside claim carries a URL and a quoted line the model opened during the run. Anything else is labelled as its own judgment.
- It picks the rules it samples and says which. We do not pick them.

**What it returns.** At most twelve findings, most costly first. Each has the claim, the evidence (`path:line`, or URL and quote), the failure it would cause, the simplest fix, what the fix risks, how to test it, and a confidence. Then what it tried to break and could not, and what it could not check.

**What is done with it.**

- The session checks each finding against the file or page it cites before anything is built.
- A finding is aligned when the model raised it, the session confirmed it at the source, and the fix fits the rulings and the five grounds in the consolidation note. Aligned fixes go out as small pull requests, each with a reviewer who did not write it.
- A finding that would drop a rule or an instruction on none of the five grounds becomes a proposed test, not a cut.
- Where the two sides differ, both positions are recorded.
- This work cuts no release.

**Limits known before the run.**

- One model and one run. A finding is a lead to check, not a result.
- A different vendor's model. Its sense of what a Claude model needs without being told is an inference. `research/codex-in-claude-code/2026-12-13.md` found no primary source that recommends review across vendors. Its likely value is as a critic of method and as a reader of the Codex target, which gets the rules through `AGENTS.md`.
- It cannot see what real sessions did.

## What the model said about the draft (run 1, effort high)

Its full reply is in `2026-12-17-astra-review/1-on-the-draft.md`. The points the session accepted, each checked at the file it cites:

- The draft asked for an assurance no review of one checkout can give. Ask instead which losses can be shown and which risks stay unmeasured.
- The draft gave the model the result and no original to compare it with. A lost instruction is hard to see in finished prose. Its example held: "Verify a claimed technology change against the code before writing the rule that describes it" is in `docs.md` at `v0.27.0` and in no rule file or skill now.
- The tests cited for the six trims do not test the clauses that were cut. In the anchoring task the prompt names the path the grader accepts.
- The three layers left out delivery: a merge can keep every sentence and change who receives it. The rule about `paths:` lists moved into the claude-code module, which the block for other agents leaves out.
- Words in the package, words a session loads at start, and words that load on demand are three different costs.

The session did not take up its call for blinded matched trials. Those cost money and are the owner's decision.

## The audit of what the cuts lost (run 2, effort xhigh)

The full reply is in `2026-12-17-astra-review/2-audit-of-the-cuts.md`. The model compared `v0.27.0` with `v0.28.0` for the six trims, the five merges and the two moves to skills, and listed 27 places where an instruction was lost, weakened, or made harder to find. For each it says where an equivalent survives and gives the best argument that the loss does not matter.

Its own sorting: restore in a shorter form (findings 1 to 7, 9, 10, 13, 14, 15), leave out (11, 12, 18, 21 to 24, and most of 25 to 27), test first (8, 16, 17, 19, 20).

Its main finding, in its words: "the method has been better at preserving the subjects of rules than at preserving their individual instructions."

**Checked by the session:** finding 5 (the sentence, its absence from rules and skills, and the commit that cut it, `e30aa8b`), the grader and prompt for the anchoring task, and the renderer line that leaves the claude-code module out of the other agents' block. **Not checked by the session:** the other 26 findings. Each is a lead until someone reads both sides.

## Where the rules can shrink further (run 3, effort xhigh)

The owner said during the work that this is the question he wants answered. The full reply is in `2026-12-17-astra-review/3-further-reduction.md`.

- On high-confidence grounds, with every instruction and heading kept: 711 words, which is 694 of 24,456 in the rule files and 17 of 2,602 in the text every session loads.
- None of it is an instruction. It is file introductions, the source comment, the handbook pointer, the wording of the `Anchor:` line under each `## Don't`, and enforcement descriptions that run long.
- It found no instruction it would remove because a check blocks the mistake, and no duplicate across files it would remove, because the modules are adopted separately and the repeat is what delivers the instruction.
- Four structural options, each needing a Sonnet test, the first being to move the six-section brief out of the session-start text (about 135 words in every session).
- Its advice: stop after the editorial cuts, and spend the next measurement on delivery.

## Where the two sides agree

The session formed its own view before reading the replies: rule bodies are no longer where size matters, since most sessions load none, and nothing mechanical holds the text down once it is cut. The model reached the same two points from the files.

| Point | Model | Session | Done here |
|---|---|---|---|
| Editorial cuts A, B and C from run 3 (about 300 words, no instruction touched) | Proposed | Agrees; no code or test reads those lines | Yes |
| Put back the sentence from finding 5, folded into the anchoring sentence | Proposed | Agrees; confirmed at the source, and the owner's ruling is that a removed line with no other home goes back | Yes |
| The remaining editorial rows of run 3 (about 400 words of anchor and introduction wording) | Proposed | Agrees in principle; each anchor needs reading against its check | No, listed for a follow-up |
| The other restorations from run 2 | Proposed for twelve findings | Unchecked. They add words, and the owner asked for fewer | No, the owner decides |
| Structural options and shorter headings | Needs a Sonnet test | Agrees they need a test | No |
| Nothing guards the size: render rewrites the co-load byte record, and the list is outside it | Raised | Agrees; the consolidation note says the same | No, needs a design |

## Limits

- One model, three runs on one thread. The second and third runs saw the first.
- The model could open the Claude Code docs in run 2 and quoted five pages. The session did not re-open them.
- A model from another vendor. It gave its own predictions about Claude models no weight and said so.
- Nothing here was tested in a session.
