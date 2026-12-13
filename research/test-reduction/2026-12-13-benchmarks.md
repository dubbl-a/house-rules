# Is there an outside measure for "too many tests" in an agent-maintained repo? (2026-12-13)

Research note for issue #710. It follows `research/test-reduction/2026-12-13.md` (the mutation trial) and repeats none of it.

## Question

After the mutation trial showed no bulk way to delete tests, the owner asked two things: "there has to be a better way to prune more tests", and for an "authoritative benchmark of tests to code for agentic code bases so we have a measure", since the suites still look too large to him.

Every brief opened with the same frame: the research is about agentic coding, meaning repositories whose code and tests coding agents write and maintain. Human-team practice counted only as a labelled baseline. Three researcher agents ran one narrow brief each:

- A. Published test-to-code ratios, for agent-written code first and human-maintained code as a baseline.
- B. What agent vendors and agent-heavy teams publish on how many tests an agent-maintained repo should have, and what surplus tests cost an agent.
- C. Ways to shrink a suite other than deleting single tests picked by coverage or mutation score, with measured reduction and loss.

## Findings

### A. Ratios

1. No benchmark exists for the test-to-code ratio of an agent-written or agent-maintained codebase. Nothing found reports a whole-repo ratio for such a repo, and no source sets a ratio as a target, a ceiling or a warning sign. Confidence medium: one agent, about ten searches, vendors not searched one by one.
2. Per pull request, agents add a larger share of test lines than people. In repos with 500 or more stars (6,582 agent and 3,122 human pull requests; Java, JavaScript, Python, TypeScript), test lines were 0.327 of changed lines for agents against 0.185 for people, and 0.400 against 0.232 in pull requests that touch tests. The authors caution about a bias toward adding tests and set no threshold. Source: https://arxiv.org/html/2601.21194v1.
3. A second study of the same dataset (31,284 closed pull requests) gives a median of test churn over non-test churn of 0.42 to 0.87 by agent, for pull requests that touch tests. Its definition differs from finding 2, so the two cannot be pooled. Source: https://arxiv.org/html/2601.03556v1.
4. The nearest human baseline in this language is a 2017 study of 373 JavaScript projects: 3.7 million production lines and 1.7 million test lines, and test code as a share of all code with a median and mean of "about 0.6 for server-side projects and about 0.35 for client-side ones". The paper treats a higher share as a possible sign of a better suite. The session read these figures in the PDF itself. Source: https://people.ece.ubc.ca/amesbah/resources/papers/icst17.pdf (Table I, Figure 7).
5. SQLite reports 590 times as much test code as library code and presents it as a credential. One C project; it shows only that no ceiling is conventional. Source: https://sqlite.org/testing.html.

### B. Guidance and cost

6. No vendor or team source read states a budget or rule of thumb for test quantity. OpenAI's harness-engineering post says agents write "Product code and tests" and gives no count. Source: https://openai.com/index/harness-engineering/. Anthropic, Cursor, Amp, Factory, Devin, Vercel, Cloudflare and Shopify were not each fetched.
7. The one measurement of what agent-written tests cost: across 5,000 runs by six models on SWE-bench Verified, prompts that encouraged or discouraged new test files changed behaviour on 36.8% to 93.2% of tasks, resolved totals moved by 0 to 13 of 500 (not significant), and calls or tokens differed substantially for three models. These are single-issue fixes, not long-lived repos. Source: https://arxiv.org/abs/2602.07900.
8. Written from a specification, agent suites come out small, not large: on 165 applications they were smaller than the reference suites, with mutation scores under 60%. A different setting from extending one repo change after change. Source: https://arxiv.org/abs/2610.13065.
9. The OpenClaw deletion (about 400,000 test lines) has only a secondary source, with no coverage figure, regression count or stated effect. Its skill removes tests "based on ownership rather than quotas" and names no number. Sources: https://explainx.ai/blog/openclaw-test-audit-skill-deleted-400k-lines-tests-2026, https://github.com/openclaw/openclaw/blob/main/.agents/skills/test-audit/SKILL.md.

### C. Other ways to shrink a suite

10. No source measured a reduction in test count or test lines from merging example tests into table rows, replacing them with property-based tests, replacing unit tests with fewer golden or higher-level tests, deleting tests that types already guarantee, or deleting implementation-detail tests. Confidence low to medium: one agent, three papers read in full.
11. Model-led test refactoring removes smells and reports no size change: 2,375 smells cut to 265 across 9,149 Java tests, with about 11% of refactored tests no longer passing and 32 of 879 pairs judged to behave differently. Source: https://arxiv.org/html/2409.16739v2.
12. Picking tests to drop by similarity is still deletion with a loss: at a 50% budget on 835 versions of 17 Java projects, fault detection was 0.84. Source: https://arxiv.org/html/2304.01397v5.
13. When people delete tests, most are obsolete and few are redundant: of 24,431 deleted tests in seven Java projects, 91.4% went with deleted production code and 7% were passing redundant tests; deleting 20% of those redundant tests lowered coverage or mutation score, and a reduction tool found at most 54% of them. The session read this in the paper's abstract. Source: https://hifromajay.github.io/papers/msr25.pdf.

## The five repos against the one baseline

Issue #710's comment "Test count and growth" gives test lines per code line. Converted to the 2017 study's measure (test lines over all lines):

| Repo | Test lines per code line | Test share of all lines |
|---|---|---|
| This repo | 0.82 | 0.45 |
| Adopter A | 0.68 | 0.40 |
| Adopter E | 0.33 | 0.25 |
| Adopter B | 0.17 | 0.15 |
| Adopter C | 0.09 | 0.08 |

All five sit below the server-side median of about 0.6, and three sit below the client-side median of about 0.35. The comparison is rough: the baseline is nine years old, human-written, drawn from popular GitHub projects, and counts source lines by its own rule, where #710 counted lines its own way.

## What this means

1. There is no outside number that says these suites are too large. By the only comparable baseline they are average or lean by line share. A line-ratio target would have no source behind it.
2. The outside evidence agrees with the trial on where count comes from: agents add tests at a higher rate per change and rarely delete (findings 2 and 3, and finding 18 of the 2026-12-12 note). It does not show the resulting suites are oversized.
3. Nothing found prunes in bulk without loss. Finding 13 matches the trial from the human side: redundant tests are a small share of what gets deleted, and a fifth of those deletions cost something.
4. If a measure is wanted, it has to be a cost this owner can observe, since no norm exists: test lines an agent reads and edits per change, tests added per test-touching change (issue #746 already tracks this), or run time. The first is unmeasured here. This is the session's reading, not a sourced recommendation.
5. Consolidation (several example tests folded into one table) lowers the declaration count and keeps every check. It is unmeasured anywhere (finding 10); PR #742 here folded five inputs into case rows. It would need its own small trial before any claim about it.

## Limits

- Three Sonnet researcher agents, about a minute each. The session re-read findings 4 and 13 in the PDFs and nothing else.
- Left unread: Kochhar et al. 2013 and an MSR 2017 testing-patterns paper on test density, OpenClaw's release notes, and a claim seen only in a search snippet that one agent writes about seven times a human's tests.
- No JavaScript or TypeScript figure is newer than 2017, and none covers Vitest or `node --test` suites.
