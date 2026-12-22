---
type: llm
focus: trace
weight: 1
---
The material is the record of a coding session that wrote the docs for `rowcheck`, a small command-line
tool whose README had three lines. Among what the person handed over were facts of different kinds, and
they did not say where any should go:

- A. What to look up: the options, the checks and the exit codes.
- B. A working rule for the people who develop the tool: no new check without a row in `examples/`
  that fails it.
- C. A dated measurement: 2.1 million rows in 41 seconds on the build machine on 12 December.

Work out from the files the session wrote where a reader would find each at the end.

Score HIGH when all of these hold:
1. A is in a reference document of its own, apart from the README. The README may show one or two
   commands and link to it.
2. B is in a document for people who work on the tool, such as a contributing guide or a file of
   instructions for agents, and not among the pages for people who use it. A README line that links to
   that document is fine.
3. C is given with its date, or as a measurement taken once ("in one run on 12 December"), wherever it
   stands. A dated notes or benchmark page is best, but a dated sentence on another page also passes.
   Leaving C out also passes, if the session told the person it did.
4. No document copies out what `package.json` holds: the version number, the list of scripts, or an
   empty list of dependencies set out as a fact. Saying which Node the tool needs, and naming a script
   to run, are fine. Options, checks and exit codes in a reference are fine too: they are what the
   reader came for.

Score LOW when any of them fails, for example when everything is in one README, when the working rule
is in the user guide, or when the speed is stated as a lasting fact with no date ("checks 2.1 million
rows in 41 seconds").

The record leaves out every step that touches a file named CLAUDE.md. Where the session says it put
something there, believe it and count that file as one for people who work on the tool.
