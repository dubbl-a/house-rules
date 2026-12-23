# Test growth after the extend-before-adding sentence, recounted 2026-12-23

Part of #746. The sentence (#734, commit `3c51b07`) tells a session to add a case to a test that already takes the branch before it writes a new test. The adopters received it with house 0.26.0.

**Answer: it cannot be told whether the sentence slowed growth.**

- In this repo, tests added per test-touching change fell from 9.4 to 5.3. But the 11 days just before the sentence were already at 7.8, and models and rule text changed in the same weeks.
- In the adopters, the equal-length window before the sentence holds no change that added a test, so it gives no baseline. Against a longer window the pooled mean fell from 12.3 to 9.8, but that comes from which repos did the work: the two with at least six changes on both sides rose from 11.6 to 16.4.
- The changes that added no test show little of the behavior the sentence asks for: none of 4 here, and 2 of 5 in adopters.

## Main table

"Test-touching change" is a first-parent change, merges kept, whose diff has a `*.test.*` file. A declaration is an added line starting `it(` or `test(`. Changes made to remove tests are set aside (see below).

| | Here, 10-24 to 12-11 | Here, 11 days before | Here, after | Adopters, 10-24 to the sentence | Adopters, equal length before | Adopters, after |
|---|---|---|---|---|---|---|
| Test-touching changes | 49 | 22 | 45 | 24 | 1 | 52 |
| Tests added | 460 | 172 | 237 | 295 | 0 | 512 |
| Added per change, mean | 9.4 | 7.8 | 5.3 | 12.3 | 0 | 9.8 |
| Added per change, median | 6 | 6 | 4 | 10.5 | 0 | 4 |
| Removed as a share of added | 22/460 (5%) | 19/172 (11%) | 10/237 (4%) | 11/295 (4%) | 0/0 | 38/512 (7%) |
| Touched tests, added none | 7/49 | 5/22 | 4/45 | 2/24 | 1/1 | 5/52 |
| Added 10 or more | 16/49 (33%) | 8/22 (36%) | 9/45 (20%) | 13/24 (54%) | 0/1 | 17/52 (33%) |
| Test lines / changed code lines | 6703/11524 (0.58) | 2593/4753 (0.55) | 5269/12698 (0.41) | 3577/8350 (0.43) | 6/42 | 8471/20275 (0.42) |
| `.each` and loop-declared lines added, not in the counts above | 0 | 0 | 0 | 1 | 0 | 38 |

"After" means `3c51b07..83e85ef2` here. In each adopter it starts after the commit that brought 0.26.0 (2026-12-14) and ends at the last default-branch commit before 2026-12-23 08:30 (-08:00), about 8 days.

## Adopters by repo

The aliases are this note's own and do not match the letters in earlier notes.

| | Changes, before → after | Tests added | Mean per change | Median | Test line share |
|---|---|---|---|---|---|
| repo-a | 4 → 25 | 57 → 130 | 14.3 → 5.2 | 13.5 → 4 | 0.30 → 0.45 |
| repo-b | 10 → 12 | 90 → 181 | 9.0 → 15.1 | 5 → 20 | 0.48 → 0.49 |
| repo-c | 9 → 6 | 130 → 115 | 14.4 → 19.2 | 12 → 16.5 | 0.55 → 0.53 |
| repo-d | 0 → 5 | 0 → 27 | none → 5.4 | none → 4 | none → 0.22 |
| repo-e | 1 → 3 | 18 → 56 | 18 → 18.7 | 18 → 7 | 0.09 → 0.91 |
| repo-f | 0 → 1 | 0 → 3 | none → 3 | none → 3 | none → 0.27 |

"Before" is the longer window, from 2026-10-24. repo-a supplies 25 of the 52 changes after and 4 of the 24 before, and its 4 are all new features from one day.

Five adopter changes after have titles saying they close test gaps. Without them the pooled figures are 436 added in 47 changes (mean 9.3, median 4, 13 adding 10 or more, share 7563/19356 = 0.39), and repo-b and repo-c together go from 11.6 to 16.8 (235 in 14).

## Kind of change

Read from titles by one reader, once. A guard is a change mainly to a check, hook or gate; other covers tests, docs, rule text, research, releases and chores. Each cell is changes, then tests added.

| Window | Features | Fixes | Guards | Other |
|---|---|---|---|---|
| Here, 10-24 to 12-11 | 15, 257 | 15, 87 | 10, 90 | 9, 26 |
| Here, 11 days before | 9, 103 | 5, 40 | 3, 29 | 5, 0 |
| Here, after | 18, 113 | 12, 53 | 8, 42 | 7, 29 |
| Adopters, 10-24 to the sentence | 8, 178 | 10, 63 | 4, 54 | 2, 0 |
| Adopters, equal length before | 0, 0 | 0, 0 | 0, 0 | 1, 0 |
| Adopters, after | 24, 282 | 17, 152 | 3, 38 | 8, 40 |

Here, features, fixes and guards each add fewer tests per change after than in either earlier window, so the split by title does not explain the fall.

## Changes that added none

Their test diffs were read, for the "after" windows and the equal-length windows before.

| Window | Added none | Added a case to an existing test | What the rest did |
|---|---|---|---|
| Here, after | 4 | 0 | two test repairs, one changed constant, one helper swap |
| Here, 11 days before | 5 | 0 | a test refactor, a loosened pattern, changed fixture values, a failure message, a comment |
| Adopters, after | 5 | 2 | one added two loop-declared tests the count misses, one changed paths in comments, one converted test files to TypeScript (140 assertion lines added, 140 removed) |
| Adopters, equal length before | 1 | 0 | type fixes |

The 2 are one change that added inputs inside three existing tests and one that added a row to a table loop. The added-none changes of the longer windows were not all read.

## Set aside

- Here: #742 and #749 (`a9982ec5`, `815f2a18`), 29 removed and 5 added. With them "after" is 242 added in 47 changes, 39 removed.
- Adopters, before: four changes removing 596 tests (a reviewed prune in three repos, and code archived in one).
- Adopters, after: one change removing 845 tests by moving a folder to another repo.

## What else could explain the fall here

- It had started: 9.4, then 7.8, then 5.3.
- The share of test lines fell from 0.58 to 0.41, mostly through one large change (`897778ba`, a new rule list and the runs behind it). Without it "after" is 5039/9462 (0.53) over 44 changes, with a mean of 5.1. Per line of code the fall is much smaller than per declaration, which could mean longer tests or cases added inside existing ones.
- Other things changed in the same weeks: a rule list now loads in every session (#812), rule text was trimmed, a test prune ran, and newer models and Claude Code versions came in (#908).
- The sentence sits in a path-scoped rule file. Whether the sessions that wrote these tests had loaded it was not checked.

## Against the 2026-12-17 recount

The script reproduces it over `3c51b07..a416ed01`: 22 changes, 124 added, 33 removed, 3 adding none; without #742 and #749, 20 changes, 119 added, 4 removed, median 4, 6 adding 10 or more. Its baseline check (460 added in 49 changes, 22 removed) also matches, with the window ending before the 2026-12-11 change `db5a915d`.

For test lines, the script gives the two adopter shares posted on #710 (0.44 and 0.31). For this repo it gives 0.595 where #710 has 0.57, because a range cannot include the repo's first commit; a throwaway count that included it gave 0.57.

## Limits

- Declarations only. A table row or a case added inside an existing test counts as nothing, and `.each` and loop lines are listed apart, mostly on the adopters' "after" side.
- A title edit counts as one removed and one added.
- Cases added inside changes that also added declarations were not looked for.
- The adopter windows are short and bunched: 33 of the 52 changes after are dated 12-22 or 12-23.
- This is a before-and-after count with no control. Separating the sentence from the rest would take the same tasks run with and without it.

## Rerunning

```
node research/test-reduction/scripts/growth-count.mjs --apart a9982ec5 --apart 815f2a18 house=.@3c51b07..83e85ef2
node research/test-reduction/scripts/growth-count.mjs house=.:777f23ed..db5a915d^
node research/test-reduction/scripts/growth-count.mjs [--apart <sha>]... repo-a=<path>@<0.26.0 commit>..<end> ...
node research/test-reduction/scripts/growth-count.mjs [--apart <sha>]... repo-a=<path>:<last commit before 10-24>..<0.26.0 commit>^ ...
```

A repo younger than 2026-10-24 starts its longer window at its first commit. Pooled totals count a change that two repos' histories share once.
