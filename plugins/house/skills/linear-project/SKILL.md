---
name: linear-project
description: Sets up a larger piece of work as a Linear project, picks its next issue and keeps its status true, for "set this up as a Linear project", "plan this in Linear" or "what is next on <project>", and when CLAUDE.md puts larger projects in Linear.
background: false
---

# Linear project

A Linear project holds one larger piece of work: its outcome, its stages, its issues and what waits
on what. The `Tracker:` line in the repo's CLAUDE.md, or in the user's own with the repo's winning,
says what else goes there. `Tracker: GitHub, larger projects in Linear` sends only larger projects
to Linear and leaves other work on GitHub. `Tracker: Linear` sends all tracked work to Linear.

Claude can load this skill on its own, so loading it is no permission to write: ask before creating
a project, or adding a batch of issues to one. Once the person has approved a project, its single
issues, statuses, comments and updates need no further yes, except where a step below asks.

## Is it a project

It is one when it has an outcome or an end date and either will take several pull requests over
weeks or crosses repos, so that order and blockers would be lost in a flat issue list. Smaller work
stays a single issue (on GitHub, or in Linear under `Tracker: Linear`) or one phased pull request.
When the work does not fit, say so and stop.

## Before the first write

1. **Find the Linear tool.** If the session has none, print the draft (see "Set up") and how to
   connect it, and stop there. In a cloud session, the person adds Linear at
   https://claude.ai/customize/connectors and starts a new session. On their own machine, they run
   `claude mcp add --transport http linear-server https://mcp.linear.app/mcp`, then `/mcp` to sign
   in; that command saves to the machine, so it does nothing for a cloud session.
2. **Search for an existing project** that covers the work. Extend that one instead of making a
   second.
3. **Check each repo involved** with `gh repo view <owner>/<repo> --json visibility`. When a pull
   request, commit or GitHub issue is linked, Linear can comment on it with the Linear issue's title
   and description, which publishes them on a public repo. For a public repo, ask the person to check that the
   **Public repositories** switch under **Comments in GitHub** is off (Linear's Settings,
   Integrations, GitHub; Linear's docs call this Linkbacks), and link nothing in that repo until they
   confirm. The MCP server has no tool that reads or changes that setting. Until then, keep the
   issue's ID and URL out of the repo's branches, commits, pull requests and issues, and put no link
   to its pull requests or issues in a Linear issue or a comment on one.

## Set up

Draft the whole project before writing any of it:

- **Overview**: the outcome, what is in scope, what is out of scope, a "done when" list someone can
  check, and links to the repos. Design detail the code depends on stays in the repo and is linked from here,
  so there is one copy.
- **Milestones**: stages that each end in something that works.
- **Issues**: each sized to one pull request that a session could do with no other context. Say
  what to do, which repo and files, the constraints, and when it is done.
- **Blockers**: only where one issue really waits on another. A blocker used to express preferred
  order hides work that could start now; milestones and priority carry order.
- **Labels**: one per repo when the project crosses repos.
- **GitHub issues the project takes over**: list them in the draft. Each moves to a Linear issue that
  links back to it, and the GitHub one is then closed with a comment naming the new ID, so there is
  one copy. In a public repo this waits for the switch check above, since both links count. An issue other people follow stays open and is linked instead.

Show the whole draft and ask once, and create nothing before a yes. Then:

1. Create the project with its milestones, links and the user as lead, and any repo label missing.
2. Create the issues, a blocker before the issue it blocks.
3. Read the project back, compare it with the draft, and report any difference.

If a create fails partway (the Free plan stops at its issue limit), stop and list what exists. Never
rerun the whole set, which duplicates it.

## Pick the next issue

Candidates are open, not yet started issues for this repo whose every `blockedBy` issue is
finished. Take the earliest milestone, then the highest priority.

- Judge a blocker by its `statusType`, not by the relation: a finished blocker still shows under
  `blockedBy`. If a blocker was cancelled rather than completed, say so, since the work the issue
  waited for may not exist.
- Read the issue again right before claiming it, since another session may have taken it.
- Claim it by setting it In Progress with the user as assignee. Linear itself moves it only once a
  linked branch, commit or pull request appears, and a draft pull request did not move it in a
  test, so until then it looks free.
- Set the project In Progress too if it is not.

## Link the pull request

In a public repo, link only once the person has confirmed the comment switch is off (above).
Put the issue ID in the pull request title, with the word in the title or description, as the
house github rule says:

- A closing word such as `fixes` moves the issue to done at merge. Use it only when the pull
  request finishes the issue. `linear issue ENG-123` is a closing word too, so never write that
  phrase beside the ID of unfinished work, in a handoff line included.
- Otherwise write `Part of ENG-123`, which does not move the issue to done at merge. A phased pull
  request carries no closing word.
- `relates to ENG-123` links with no status change.
- `ignore ENG-123` unlinks, even when the branch name carries the ID.
- Words in comments do nothing.
- With several pull requests on one issue, the status moves with the last one.

## Keep it true

- Found work that serves the outcome becomes an issue in the project. Anything else becomes a
  GitHub issue, or a Linear issue outside the project under `Tracker: Linear`. Search before filing.
- After a merge, read the issue's status. Where the pull request was not linked, or the status did
  not move, set it Done yourself once the work is finished, since the issues it blocks wait on it.
- A change of scope edits the overview, so the overview stays the source of truth.
- Post a project update with its health when a milestone finishes or the health changes, not every
  session.
- When the last issue closes, check each "done when" line against the repo, ask, then set the
  project Completed.

## Hazards

- **Cancelling.** Cancelling an issue or marking it duplicate closes its open linked pull requests,
  so read its `pullRequests` first, then ask the person or unlink them.
- **A finished blocker still shows as `blockedBy`**, so a ready issue reads as stuck.
- **The project's status never moves by itself.** One left in Backlog reads as not started, and its
  lead gets no update reminders.
- **Moving an issue to another team changes its ID**, and branch names and pull request titles carry
  the old one.
