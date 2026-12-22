#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs scripts
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"docs": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "feed-importer",
  "private": true,
  "type": "module",
  "scripts": {
    "importer:start": "node scripts/importer.mjs",
    "importer:drain": "node scripts/drain.mjs"
  }
}
EOF
cat > README.md <<'EOF'
# Feed importer

Reads the partner feeds and loads them into the catalogue every ten minutes.

## Getting started

1. Copy `.feeds.example.json` to `feeds.json`.
2. Run `npm install`, then `npm run importer:start`.

More in `docs/`.
EOF
cat > docs/runbook.md <<'EOF'
# Runbook

## A partner feed returns 401

The partner rotated its key. Ask them for the new one, put it in `feeds.json`, and restart the
importer.

## The catalogue shows yesterday's prices

The importer is running but skipping a feed. Look for `skipped` in its log, fix the row it names, and
wait for the next run.
EOF
cat > docs/reference.md <<'EOF'
# Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `IMPORT_EVERY` | `10m` | How often the importer runs |
| `IMPORT_LOG` | `info` | Log level |
EOF
cat > CHANGELOG.md <<'EOF'
# Changelog

## 1.4.0

- The importer skips a feed row it cannot read instead of stopping.
EOF
cat > scripts/importer.mjs <<'EOF'
const batch = Number(process.env.IMPORT_BATCH ?? 500);
console.log(`importing in batches of ${batch} (stub)`);
EOF
cat > scripts/drain.mjs <<'EOF'
console.log('finishing the half-read batch (stub)');
EOF
echo '[]' > .feeds.example.json
git add -A
git commit -q -m "initial commit"
