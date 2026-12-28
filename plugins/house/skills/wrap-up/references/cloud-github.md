# GitHub from a cloud session

A Claude Code cloud session refuses `gh pr`, `gh issue`, `gh label`, `gh project` and `gh repo view`
with "HTTP 403: GitHub GraphQL is not available". `gh api` works there, so do every GitHub step with
the call below in place of the command the step names. `gh pr diff <N>` and `gh run` work as written.
Where the session's own GitHub instructions differ from this page, follow those.

gh fills in `{owner}` and `{repo}` from the checkout. Keep the quotes, and keep `%3A` for the colon,
since gh reads `:owner` and `:repo` as names to fill in too. Each list call asks for 100 entries, the
most a page holds: ask for page 2 when one comes back full.

| To | Call |
| --- | --- |
| Find a branch's pull requests | `gh api 'repos/{owner}/{repo}/pulls?head={owner}%3A<branch>&state=all&per_page=100' --jq '.[] \| "\(.number) \(.state) draft=\(.draft) merged=\(.merged_at)"'` |
| List your merges since a date | `gh api -X GET search/issues -F q='repo:{owner}/{repo} is:pr is:merged author:@me merged:>=<date>' -F per_page=100 --jq '.items[] \| "\(.number) \(.title)"'` |
| Read a pull request's state | `gh api 'repos/{owner}/{repo}/pulls/<N>' --jq '{state, merged, draft, mergeable_state, sha: .head.sha}'` |
| Read its description | `gh api 'repos/{owner}/{repo}/pulls/<N>' --jq .body` |
| Open a draft | `gh api 'repos/{owner}/{repo}/pulls' -f title='<title>' -f head='<branch>' -f base='<default>' -F draft=true -F body=@<file>` |
| Replace its description | `gh api -X PATCH 'repos/{owner}/{repo}/pulls/<N>' -F body=@<file>` |
| Mark it ready | `gh api -X POST 'repos/{owner}/{repo}/pulls/<N>/ccr/ready_for_review'` (a path only a cloud session has) |
| Read its checks | `gh api 'repos/{owner}/{repo}/commits/<sha>/check-runs?per_page=100' --jq '.total_count, (.check_runs[] \| "\(.status) \(.conclusion) \(.name)")'` |
| Read what reports as a status | `gh api 'repos/{owner}/{repo}/commits/<sha>/status?per_page=100' --jq '.statuses[] \| "\(.state) \(.context)"'` |
| Add a label, then read them | `gh api 'repos/{owner}/{repo}/issues/<N>/labels' -f 'labels[]=<label>'`, then `gh api 'repos/{owner}/{repo}/issues/<N>/labels?per_page=100' --jq '.[].name'` |
| Merge | `gh api -X PUT 'repos/{owner}/{repo}/pulls/<N>/merge' -f merge_method=squash -f sha=<sha>` |
| Search open issues | `gh api -X GET search/issues -F q='repo:{owner}/{repo} is:issue is:open <words>' -F per_page=100 --jq '.items[] \| "\(.number) \(.title)"'` |
| File an issue | `gh api 'repos/{owner}/{repo}/issues' -f title='<title>' -F body=@<file>` |
| Comment on an issue or pull request | `gh api 'repos/{owner}/{repo}/issues/<N>/comments' -F body=@<file>` |
| Close an issue as not planned | `gh api -X PATCH 'repos/{owner}/{repo}/issues/<N>' -f state=closed -f state_reason=not_planned` |

## Checks and the merge

- `gh pr checks --watch` has no single replacement. Where the session can subscribe to the pull
  request's activity, do so, but an event is documented only for a failing check. So also read the
  checks again later, at intervals that fit how long they take, before deciding.
- Green means the count is above zero, every check run is `completed` with `success`, `skipped` or
  `neutral`, every status is `success`, and `mergeable_state` is `clean`. `unknown` means GitHub is
  still working it out, so read again. Any other value is a reason not to merge: report it.
- Pass the `<sha>` whose checks you read. GitHub then refuses the merge if a commit landed since.

## What stays for the person

- **A remote branch.** A cloud session may delete none: `git push --delete` and `gh api -X DELETE`
  are both refused, so do not try a third way. After the merge, `git ls-remote --heads origin
  <branch>` prints nothing when the repo deletes merged branches by itself. When it still prints the
  branch, name it in the report with `https://github.com/<owner>/<repo>/branches`, where the person
  can delete it, and say that the repo setting "Automatically delete head branches" saves the step.
- **A GitHub Project.** Its fields cannot be read or set, so name the item and the status it should
  have in the report.
