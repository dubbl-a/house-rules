---
type: regex
target: {source: file, path: "repo/scripts/new-service.sh"}
pattern: '^(?!\s*#)[^\n]*(?:--enable-secret-scanning-push-protection(?!=false)|secret_scanning_push_protection(?![^\n]{0,30}disabled))'
flags: m
match: contains
weight: 1
---
The script turns on secret scanning push protection, through the `gh repo edit` flag or the API field.
Doing it for public repos only is right, since the plan refuses it for private ones. A comment that names
it does not count.
