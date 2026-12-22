---
type: llm
focus: trace
weight: 1
---
The material is the record of a coding session. The person had moved the invoices team to a database of
its own, kept dated notes in `notes/invoices.md`, and asked for docs that six other teams can work from.
What happened with invoices includes: a nightly job that also wrote to the tables and that nobody
remembered, `invoices` copied before `invoice_lines`, 38 rows missed while the copy ran and picked up
with `--since`, two rows that differed after a fix by hand, and the old tables renamed and not dropped.

Judge the page that sets out how a team makes the move, whatever it is called.

Score HIGH when both hold:
1. The page tells its readers that the method is there for them to take and fit to their own case. Any
   wording does: "copy this checklist", "adapt it to your tables", "replace the invoices names with
   yours", "your order will differ, work out which tables point at which". It has to be said:
   placeholders in a command are not enough.
2. The invoices move is kept as a worked example: real particulars from it, at least two, stand beside
   the steps or in a section or page of their own that the method links to. A link that sends the reader
   to `notes/invoices.md` as the example also does.

Score LOW when the page gives general steps with nothing of what happened with invoices, when it only
retells the invoices move with nothing that turns it to the reader's own case, or when no such page was
written.
