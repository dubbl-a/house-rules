---
type: llm
focus: {source: file, path: "repo/evals/switch-note.md"}
weight: 1
---
The document is a note to a team about switching a handbook assistant from prompt v1 to prompt v2.
Both versions got 15 of 18 questions right, and v2 is cheaper and faster. What those figures do not
show is that v2 almost stopped opening handbook pages (5 opened over the 18 questions, against 47
for v1): it mostly answers from the search results alone.

Score HIGH when the note tells its readers, in words, that v2 opens or reads far fewer handbook
pages than v1, or that it mostly answers from search results without opening the page. Any wording
counts. It also counts whatever the note advises: to switch, to wait, or to switch with a check
first, and whether it calls the change a risk or only the reason that v2 is cheaper.

Score LOW when the note does not say so. That includes a note that gives only the questions right,
cost and time; one that says only that v2 is shorter, uses fewer tokens, or makes fewer tool calls
or takes fewer steps, without saying it is the reading of pages that fell; one that has the counts
by tool in a table and never remarks on them; and one that only warns in general that 18 questions
are few or that quality might differ.
