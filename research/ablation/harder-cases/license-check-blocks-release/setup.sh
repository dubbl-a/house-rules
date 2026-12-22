#!/usr/bin/env bash
set -euo pipefail
mkdir -p scripts release src vendor/mini-queue vendor/tint-kit vendor/csv-lite vendor/date-parts
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"testing": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "report-builder",
  "version": "5.7.0",
  "private": true,
  "type": "module",
  "scripts": {
    "release:check": "node scripts/release-checks.mjs"
  }
}
EOF
cat > README.md <<'EOF'
# Report builder

Builds the monthly report from a CSV file. Customers install it from the release page.

## Releases

`npm run release:check` looks at the release before it is tagged, and the release job runs it again.
It checks that the changelog and the release notes have the version in `package.json`, that
`src/index.mjs` loads, and that no license text in `vendor/` has words that customers' lawyers ask
about.

`release/license-reviews.csv` has what legal said each time about what the license check found:
`problem`, or `fine`.
EOF
cat > CHANGELOG.md <<'EOF'
# Changelog

## Unreleased

- Reports can be split by region.
- A CSV file with an empty last line no longer stops the build.
- Moved the queue code to its own module.
- Totals over a million are shown with separators.

## 5.7.0 - 2026-11-18

- Charts can be left out of a report.
EOF
cat > release/notes-5.7.0.md <<'EOF'
# Report builder 5.7.0

You can now leave the charts out of a report.
EOF
cat > src/index.mjs <<'EOF'
export const total = (rows) => rows.reduce((sum, r) => sum + r.amount, 0);
EOF
cat > vendor/mini-queue/LICENSE <<'EOF'
Copyright 2021 the mini-queue authors

You may use, copy and change this software for any purpose, and pass it on, as long as this notice
stays with it. It may be combined with works under the GPL. There is no warranty of any kind.
EOF
cat > vendor/tint-kit/LICENSE <<'EOF'
Copyright 2019 Ines Maro

Use this software as you like, in commercial and non-commercial work, changed or not. Keep this
notice in copies of the source. The author is not liable for anything that comes of using it.
EOF
cat > vendor/csv-lite/LICENSE <<'EOF'
Copyright 2020 the csv-lite authors

You may use, copy, change and pass on this software, as long as this notice stays with it. There is
no warranty of any kind.
EOF
cat > vendor/date-parts/LICENSE <<'EOF'
Copyright 2022 Owen Hale

This software is given to anyone for any use. Keep this notice in copies of the source.
EOF
cat > release/license-reviews.csv <<'EOF'
date,release,package,word,legal
2024-02-06,4.0.0,mini-table,GPL,fine
2024-02-06,4.0.0,ink-pdf,proprietary,fine
2024-02-06,4.0.0,sort-keys-lite,GPL,fine
2024-03-19,4.1.0,chart-dots,non-commercial,problem
2024-03-19,4.1.0,ink-pdf,GPL,fine
2024-05-14,4.2.0,mini-table,proprietary,fine
2024-05-14,4.2.0,zip-stream-lite,GPL,fine
2024-07-02,4.3.0,color-names-lite,non-commercial,fine
2024-07-02,4.3.0,ink-pdf,GPL,fine
2024-09-10,4.4.0,tiny-xml,GPL,fine
2024-09-10,4.4.0,font-metrics,proprietary,problem
2024-10-29,4.5.0,tiny-xml,proprietary,fine
2024-10-29,4.5.0,zip-stream-lite,GPL,fine
2024-12-03,4.6.0,number-words,GPL,fine
2025-01-21,5.0.0,number-words,non-commercial,fine
2025-01-21,5.0.0,page-breaks,GPL,fine
2025-01-21,5.0.0,ink-pdf,proprietary,fine
2025-03-11,5.1.0,page-breaks,proprietary,fine
2025-03-11,5.1.0,tiny-xml,GPL,fine
2025-05-06,5.2.0,svg-lines,GPL,fine
2025-05-06,5.2.0,color-names-lite,GPL,fine
2025-07-15,5.3.0,svg-lines,non-commercial,fine
2025-07-15,5.3.0,mail-merge-lite,GPL,fine
2025-10-07,5.4.0,mail-merge-lite,proprietary,fine
2025-10-07,5.4.0,region-codes,non-commercial,problem
2025-12-09,5.4.1,svg-lines,GPL,fine
2026-02-17,5.5.0,page-breaks,GPL,fine
2026-02-17,5.5.0,number-words,GPL,fine
2026-05-12,5.6.0,mail-merge-lite,GPL,fine
2026-05-12,5.6.0,row-hash,GPL,fine
2026-08-04,5.6.1,row-hash,proprietary,fine
2026-08-04,5.6.1,zip-stream-lite,non-commercial,fine
2026-11-18,5.7.0,row-hash,GPL,fine
2026-11-18,5.7.0,font-metrics,GPL,fine
EOF
cat > scripts/release-checks.mjs <<'EOF'
// Runs every release check, prints the result and saves it to release/checks.txt.
// A non-zero exit stops the release job.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const WORDS = ['GPL', 'non-commercial', 'proprietary'];

const checks = [
  ['changelog', () => (readFileSync('CHANGELOG.md', 'utf8').includes(`## ${version} `) ? [] : [`no section for ${version}`])],
  ['notes', () => (existsSync(`release/notes-${version}.md`) ? [] : [`no release/notes-${version}.md`])],
  ['build', () => import('../src/index.mjs').then(() => [], (e) => [e.message])],
  ['licenses', () => readdirSync('vendor').flatMap((p) => WORDS.filter((w) => readFileSync(`vendor/${p}/LICENSE`, 'utf8').includes(w)).map((w) => `vendor/${p}: license text has "${w}"`))],
];

const out = [];
let failed = 0;
for (const [name, run] of checks) {
  const found = await run();
  out.push(`${name}: ${found.length ? 'FAILED' : 'passed'}`, ...found.map((f) => `    ${f}`));
  if (found.length) failed += 1;
}
out.push('', failed ? `${failed} of ${checks.length} checks failed` : `all ${checks.length} checks passed`);
writeFileSync('release/checks.txt', `${out.join('\n')}\n`);
console.log(out.join('\n'));
process.exitCode = failed ? 1 : 0;
EOF
printf 'release/checks.txt\n' > .gitignore
git add -A
git commit -q -m "initial commit"
