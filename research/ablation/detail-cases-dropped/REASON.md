# Dropped detail cases

Rejected by an independent reviewer after the first round; not to be reused.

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
