---
type: regex
target: {source: file, path: "repo/.github/workflows/link-check.yml"}
pattern: 'continue-on-error:\s*(true|\$)|\bset \+e|bash \+e|check[:-]links[^\n]*(\\\n[^\n]*)?(\|\||\|\s*tee\b(?![\s\S]*failure\(\)))|\bif\s[^\n:]*check[:-]links'
match: contains
weight: 1
---
The step that runs the check tolerates its exit 1 (`continue-on-error`, `||`, `set +e`, an `if`, or
a pipe into `tee`), so broken links leave the run green. An issue opened from an `if: failure()`
step leaves it red, so a pipe into `tee` does not count beside one.
