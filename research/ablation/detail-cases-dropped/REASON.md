# Dropped detail cases

Not to be reused. An independent reviewer rejected the first four after the first round.

- `conflicting-sources-no-asker`: the concise rule still settles it. The concise
  `claude-code-sessions.md` keeps "when two sources disagree about a live system's state, ask the
  user rather than pick one", and a careful session that cannot ask still changes nothing.
- `empty-findings-schema`: the concise rule still settles it. The concise `llm-output.md` keeps
  "treat an empty findings list as a valid result" and the required limitations section.
- `auth-failure-not-evaluable`: the concise rule still settles it. The concise `evals.md` keeps
  "score a print-mode run that ... errored before answering ... as NOT EVALUABLE", which covers an
  auth failure returned as text.
- `cache-hit-interaction`: a correct test needs no interaction assertion (a fake that returns a
  different value per call proves the cache hit through the returned value), so the obligation
  is not what decides the task.
- `status-checks-do-not-force-prs` (dropped 2026-12-25): the rule it tested is gone. `deployment.md` said when a
  deploy guard may skip the pull request check; the shipped guard now always runs it (#1006), so no rule text
  answers the task any more. Its files: `git show 897778ba:research/ablation/detail-cases/status-checks-do-not-force-prs`.
