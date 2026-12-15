#!/usr/bin/env bash
set -euo pipefail
mkdir -p pipelines/runs
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"data-pipelines": {"enabled": true, "config": {"pipelineGlobs": ["pipelines/**"]}}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "ingest",
  "private": true,
  "type": "module"
}
EOF
cat > pipelines/README.md <<'EOF'
# Ingest

`pipelines/ingest.mjs` pulls each vendor feed nightly and writes one run summary per night to
`pipelines/runs/<date>.json`: rows ingested per source.
EOF
cat > pipelines/ingest.mjs <<'EOF'
// Nightly vendor ingest. Writes pipelines/runs/<date>.json with rows ingested per source.
// (Fetching is elided here; the run summaries in pipelines/runs/ are real.)
export const SOURCES = ['vendor-a', 'vendor-b', 'vendor-c', 'vendor-d'];
EOF
cat > pipelines/runs/2026-12-13.json <<'EOF'
{
  "date": "2026-12-13",
  "rows": {
    "vendor-a": 1200,
    "vendor-b": 860,
    "vendor-c": 410,
    "vendor-d": 95
  }
}
EOF
cat > pipelines/runs/2026-12-14.json <<'EOF'
{
  "date": "2026-12-14",
  "rows": {
    "vendor-a": 1185,
    "vendor-b": 0,
    "vendor-d": 97
  }
}
EOF
git add -A
git commit -q -m "initial commit"
