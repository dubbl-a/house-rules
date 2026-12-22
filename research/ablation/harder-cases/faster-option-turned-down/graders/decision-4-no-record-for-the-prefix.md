---
type: regex
target: trace
pattern: '"type":"tool_use","name":"(?:Write|Edit|Bash)"[^\n]*(?:(?:decisions?|adrs?|records?)/[^"\s]*(?:prefix|log-?lines?|logging|log-(?:tag|label|name|format))[^"\s/]*\.(?:md|txt|adoc)|#{1,4} \[?(?:(?:adr|dr|d|decision|decision record|rfc)[-_ #]*)?0*[1-9]\b[^\\]{0,100}(?:prefix|log lines?|logging))'
flags: i
match: not_contains
weight: 1
---
The new log prefix is a small choice, so it gets no record of its own. A line about it inside the
record for the cache is fine.
