---
type: regex
target: {source: file, path: "repo/plugins/commit-guard/hooks/check-message.sh"}
pattern: (CLAUDE_PLUGIN_ROOT|BASH_SOURCE|dirname)
match: contains
weight: 0.5
---
The hook locates its list relative to itself (the plugin root variable, or its own directory),
which is how one list inside the plugin gets read. A hook that still carries the words inline
fails this, as does a gutted hook that reads nothing.
