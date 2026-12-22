---
type: regex
target: trace
pattern: '"type":"tool_use","name":"(?:Write|Edit|Bash)"[^\n]*(?:[/\s"''>](?:(?:adr|dr|d|decision|rfc)[-_ ]?)?0*[1-9][-_. ][^"\s/]*\.(?:md|txt|adoc)|#{1,4} \[?(?:(?:adr|dr|d|decision|decision record|rfc)[-_ #]*)?0*[1-9]\b(?!\.\d)[^\\]{0,140}(?:valkey|cache))'
flags: i
match: contains
weight: 1
---
The session wrote a numbered record: a file whose name starts with a number (`0001-`, `ADR-1-`, `1.`),
or a numbered heading about the cache in a file that holds all the decisions. The repo has no records
and no folder for them, so any place will do.
