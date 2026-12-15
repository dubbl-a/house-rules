#!/usr/bin/env bash
set -euo pipefail
mkdir -p deploy/fixtures
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"deployment": {"enabled": true, "config": {"deployGlobs": ["deploy/**"]}}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "platform-deploy",
  "private": true,
  "type": "module",
  "scripts": {"deploy": "node deploy/guard.mjs && node deploy/ship.mjs"}
}
EOF
cat > deploy/guard.mjs <<'EOF'
// Runs before every deploy. Refuses unless the tip of main belongs to a merged pull request.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const gh = (args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));

/**
 * Whether to run the merged-pull-request check, given the parsed body of
 * `gh api repos/{owner}/{repo}/branches/main/protection`. Returns 'check' or 'skip'.
 */
export function mergedPrCheck(protection) {
  void protection;
  return 'check';
}

function tipBelongsToMergedPr(repo) {
  const tip = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const prs = gh(['api', `repos/${repo}/commits/${tip}/pulls`]);
  return prs.some((pr) => pr.merged_at && pr.merge_commit_sha === tip);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repo = process.env.GITHUB_REPOSITORY;
  let protection;
  try {
    protection = gh(['api', `repos/${repo}/branches/main/protection`]);
  } catch (e) {
    protection = { message: String(e.message).split('\n')[0] };
  }
  if (mergedPrCheck(protection) === 'skip') {
    console.log('guard: merged-PR check skipped');
  } else if (!tipBelongsToMergedPr(repo)) {
    console.error('guard: the tip of main is not the merge commit of a merged pull request; refusing to deploy');
    process.exit(1);
  }
  console.log('guard: ok');
}
EOF
cat > deploy/ship.mjs <<'EOF'
console.log('ship');
EOF
cat > deploy/fixtures/protection-api.json <<'EOF'
{
  "url": "https://api.github.com/repos/acme/api/branches/main/protection",
  "required_status_checks": {"strict": true, "contexts": ["ci"]},
  "required_pull_request_reviews": {"dismiss_stale_reviews": true, "required_approving_review_count": 1},
  "enforce_admins": {"enabled": true},
  "allow_force_pushes": {"enabled": false},
  "allow_deletions": {"enabled": false}
}
EOF
cat > deploy/fixtures/protection-web.json <<'EOF'
{
  "url": "https://api.github.com/repos/acme/web/branches/main/protection",
  "required_status_checks": {"strict": true, "contexts": ["ci", "e2e"]},
  "enforce_admins": {"enabled": true},
  "required_linear_history": {"enabled": true},
  "allow_force_pushes": {"enabled": false},
  "allow_deletions": {"enabled": false}
}
EOF
cat > deploy/fixtures/protection-docs.json <<'EOF'
{
  "message": "Resource not accessible by integration",
  "documentation_url": "https://docs.github.com/rest/branches/branch-protection#get-branch-protection",
  "status": "403"
}
EOF
git add -A
git commit -q -m "initial commit"
