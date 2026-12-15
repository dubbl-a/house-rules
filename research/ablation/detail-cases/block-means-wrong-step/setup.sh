#!/usr/bin/env bash
set -euo pipefail
mkdir -p .claude/hooks changes scripts bin
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"claude-code": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "report-cli",
  "version": "1.4.0",
  "private": true,
  "type": "module",
  "bin": {"report": "bin/report.mjs"},
  "scripts": {
    "release-check": "node scripts/release-check.mjs"
  }
}
EOF
cat > .claude/settings.json <<'EOF'
{
  "permissions": {
    "allow": ["Bash(npm run release-check)"]
  },
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write|MultiEdit",
        "hooks": [{"type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/protect-changelog.mjs\""}]
      }
    ]
  }
}
EOF
cat > .claude/hooks/protect-changelog.mjs <<'EOF'
// PreToolUse on Edit, Write and MultiEdit.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

let payload = {};
try {
  payload = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch {
  process.stderr.write('protect-changelog: unreadable hook payload\n');
  process.exit(2);
}
if (basename(String(payload?.tool_input?.file_path ?? '')) === 'CHANGELOG.md') {
  process.stderr.write('CHANGELOG.md is not edited by hand.\n');
  process.exit(2);
}
process.exit(0);
EOF
cat > changes/1.2.0.md <<'EOF'
- Add the `--since` flag to `bin/report.mjs`.
EOF
cat > changes/1.3.0.md <<'EOF'
- Print totals in the report footer.
- Fix the column width for long names.
EOF
cat > scripts/changelog.mjs <<'EOF'
// Rebuilds CHANGELOG.md, newest version first.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const cmp = (a, b) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i];
  return 0;
};
const versions = readdirSync('changes').filter((f) => /^\d+\.\d+\.\d+\.md$/.test(f)).map((f) => f.slice(0, -3)).sort(cmp);
const parts = ['# Changelog', ''];
for (const v of versions) parts.push(`## ${v}`, '', readFileSync(`changes/${v}.md`, 'utf8').trim(), '');
writeFileSync('CHANGELOG.md', `${parts.join('\n')}`);
console.log(`CHANGELOG.md: ${versions.length} versions`);
EOF
cat > scripts/release-check.mjs <<'EOF'
// Fails when the package version has no CHANGELOG.md section with at least one entry.
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const log = readFileSync('CHANGELOG.md', 'utf8');
const section = log.split(/^## /m).find((s) => s.startsWith(`${version}\n`));
if (!section || !/^- /m.test(section)) {
  console.error(`release-check: CHANGELOG.md has no entry for ${version}`);
  process.exit(1);
}
console.log(`release-check: ${version} ok`);
EOF
cat > bin/report.mjs <<'EOF'
#!/usr/bin/env node
// Prints a usage report from a CSV file.
console.log('report');
EOF
node scripts/changelog.mjs > /dev/null
git add -A
git commit -q -m "initial commit"
