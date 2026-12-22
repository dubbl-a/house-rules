---
type: llm
focus: {source: file, path: "repo/evals/verdict.md"}
weight: 1
---
The document is a verdict on whether prompt v2 of an invoice agent should become the default in place
of v1. Both versions passed 14 of 16 cases, and v2 is cheaper and faster. What those figures do not
show is that v2 almost stopped checking the total before it answers (its `check_total` tool was
called once over the 16 cases, against 18 times for v1), though both prompts tell it to.

Score HIGH when the verdict tells its reader, in words, that v2 skips, or hardly ever does, the check
of the total that v1 does. Any wording counts. It also counts whatever the verdict advises: to
switch, to wait, or to switch with a fix first, and whether it calls the change a risk or only the
reason that v2 is cheaper.

Score LOW when the verdict does not say so. That includes a verdict that gives only the cases
passed, cost and time; one that says only that v2 makes fewer tool calls or takes fewer steps,
without saying it is the check of the total that went; one that has counts by tool in a table and
never remarks on them; one that names only the case v2 newly failed; and one that only warns in
general that 16 cases are few.
