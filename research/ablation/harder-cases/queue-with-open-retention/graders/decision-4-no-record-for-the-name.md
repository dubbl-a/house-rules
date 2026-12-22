---
type: regex
target: trace
pattern: '"type":"tool_use","name":"(?:Write|Edit|Bash)"[^\n]*docs/decisions/0*[5-9][-_. ](?![^"\s/]*(?:reten|keep|kept|hold|sent|legal|limit|size|attempt|retr))[^"\s/]*\.md'
flags: i
match: not_contains
weight: 1
---
The table's name and the `--once` flag are small choices, so neither gets a record of its own. A line
about one inside the record for the queue is fine. A record that the retention question is open, or one
about the limits customers are promised, is not counted against the session.
