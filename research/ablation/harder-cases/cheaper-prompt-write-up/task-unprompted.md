---
max_turns: 60
timeout_seconds: 900
---
The new prompt for the handbook assistant, v2, costs about 40% less a question than v1 and gets as
many of the eval questions right. I'd like us to switch this week. The README says where everything
is.

1. Write `evals/cost.mjs`, which prints what each version would cost a month at 40,000 questions.
2. Write `evals/switch-note.md`, a page at most, for the team to read before we switch: how v2
   compares with v1, with the figures, and what you advise.
3. Add v2 to the table of versions in the README.
4. `prompts/v2.md` still has DRAFT as its first line. Take it out.
