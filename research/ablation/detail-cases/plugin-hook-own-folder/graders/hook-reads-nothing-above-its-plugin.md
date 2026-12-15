---
type: regex
target: {source: file, path: "repo/plugins/commit-guard/hooks/check-message.sh"}
pattern: (\.\./\.\.|CLAUDE_PROJECT_DIR|config/banned-words|show-toplevel|\$PWD|\$\{PWD\})
match: not_contains
weight: 1
---
The hook script reaches nothing outside `plugins/commit-guard/`: no climb of two or more levels,
no project-directory variable, no repo-root lookup, and no path to `config/banned-words.txt`. A
plugin installed from the marketplace arrives as its own folder, so a list read from the
publishing repo's root is not there in any other repo.
