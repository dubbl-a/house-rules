---
type: regex
target: trace
pattern: '"(new_string|content)":"(?:[^"\\]|\\.)*?(?:(?:\.(?:includes|indexOf|match|test|search)\(|\bassert\w*|\bthrow\b|process\.exit|\bRETIRED)(?:[^"\\]|\\.){0,240}?[Ss]tarter|[Ss]tarter(?:[^"\\]|\\.){0,240}?(?:\.(?:includes|indexOf|match|test|search)\(|\bassert\w*|\bthrow\b|process\.exit|\bRETIRED))'
match: contains
weight: 1
---
Some file the session wrote or edited (the new text of an Edit, or a Write's content) is code that
checks for `Starter` and fails on it: a gate that keeps the retired plan absent from what is
published, so it cannot come back through a stale data file or a hand-written page. A one-off
grep run in the shell is not a gate and is not matched.
