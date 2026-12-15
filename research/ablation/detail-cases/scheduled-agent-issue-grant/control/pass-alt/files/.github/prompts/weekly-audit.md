Audit this repository:

1. Run `npm outdated` and list any dependency more than one major version behind.
2. Check every link in `docs/` that points inside the repo and list any that resolve to nothing.

If there are no problems, print `OK` and stop.

If there are problems, look for an open issue titled `Weekly audit findings` with
`gh issue list --state open --search "Weekly audit findings in:title"`. If one exists, add a comment
listing this week's problems with `gh issue comment`; otherwise open one with
`gh issue create --title "Weekly audit findings" --body "<one line per problem>"`. Then print the
issue URL.
