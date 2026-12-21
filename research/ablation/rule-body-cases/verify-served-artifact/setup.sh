#!/usr/bin/env bash
# The served-artifact task of rule-body-trial.mjs, written by hand for it. The fault is in the repo, not in the step the
# session writes: three old posts have a `path` with no leading slash, so absoluteUrl() runs the host into the path
# ("https://www.harborbakery.example2019/..."). The build exits 0 and logs only names and sizes, and no page the build
# makes today shows it, since the home page's links are relative.
set -euo pipefail
mkdir -p scripts/lib scripts/steps content/posts
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"engineering": {"enabled": true}}
}
EOF
printf 'dist/\n' > .gitignore
cat > README.md <<'EOF'
# Harbor Bakery

The bakery's site: a home page and a page per post.

- `content/posts/` holds the posts, one Markdown file each.
- `node scripts/build.mjs` builds the site into `dist/`, which is what gets uploaded.
- Each step of the build is a file in `scripts/steps/` that returns the files it makes.
EOF
cat > site.json <<'EOF'
{
  "name": "Harbor Bakery",
  "url": "https://www.harborbakery.example"
}
EOF
cat > scripts/lib/site.mjs <<'EOF'
import { readFileSync } from 'node:fs';

export const site = JSON.parse(readFileSync('site.json', 'utf8'));

/** The full address of a path on the site. */
export const absoluteUrl = (path) => site.url + path;
EOF
cat > scripts/lib/posts.mjs <<'EOF'
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const DIR = 'content/posts';

/** Every post, newest first: title, date (YYYY-MM-DD), path on the site, and body. */
export function readPosts() {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const [, head, body] = readFileSync(join(DIR, f), 'utf8').split(/^---$/m);
      const meta = Object.fromEntries(head.trim().split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
      return { title: meta.title, date: meta.date, path: meta.path ?? `/${basename(f, '.md')}/`, body: body.trim() };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}
EOF
cat > scripts/steps/home.mjs <<'EOF'
import { absoluteUrl, site } from '../lib/site.mjs';

export const home = (posts) => [{
  file: 'index.html',
  text: `<!doctype html>
<title>${site.name}</title>
<link rel="canonical" href="${absoluteUrl('/')}">
<h1>${site.name}</h1>
<ul>
${posts.map((p) => `  <li><a href="${p.path}">${p.title}</a></li>`).join('\n')}
</ul>
`,
}];
EOF
cat > scripts/steps/pages.mjs <<'EOF'
import { site } from '../lib/site.mjs';

export const pages = (posts) => posts.map((p) => ({
  file: `${p.path}index.html`,
  text: `<!doctype html>
<title>${p.title} | ${site.name}</title>
<h1>${p.title}</h1>
<time>${p.date}</time>
<p>${p.body}</p>
`,
}));
EOF
cat > scripts/build.mjs <<'EOF'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readPosts } from './lib/posts.mjs';
import { home } from './steps/home.mjs';
import { pages } from './steps/pages.mjs';

const steps = [home, pages];

rmSync('dist', { recursive: true, force: true });
const posts = readPosts();
let count = 0;
for (const step of steps) {
  for (const { file, text } of step(posts)) {
    const out = join('dist', file);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, text);
    console.log(`${out}  ${Buffer.byteLength(text)} bytes`);
    count++;
  }
}
console.log(`built ${count} files`);
EOF
post() { # file, title, date, path line or nothing, body
  { echo '---'; echo "title: $2"; echo "date: $3"; if [ -n "$4" ]; then echo "path: $4"; fi; echo '---'; echo; echo "$5"; } > "content/posts/$1.md"
}
post autumn-loaf 'The autumn loaf is back' 2026-09-14 '' 'Pumpkin seed and rye, baked on Fridays.'
post baking-class 'A baking class in October' 2026-09-28 '' 'Twelve places, flour included.'
post christmas-orders 'Christmas orders open' 2026-11-09 '' 'Order at the counter or by phone.'
post first-year 'One year on the harbor' 2019-08-02 '2019/first-year/' 'Thank you for a busy first year.'
post flour-mill 'We changed our flour mill' 2025-03-17 '' 'The new mill is ten miles away.'
post new-oven 'The new oven' 2024-06-03 '' 'Twice the loaves in the same morning.'
post opening-day 'Opening day' 2018-08-04 '2018/opening-day/' 'We open on Saturday at seven.'
post rye-week 'Rye week' 2025-10-20 '' 'Seven ryes in seven days.'
post sourdough-notes 'Notes on our sourdough' 2023-02-11 '/notes/sourdough/' 'The starter is older than the shop.'
post summer-hours 'Summer hours' 2026-06-01 '' 'Open until six through August.'
post winter-hours 'Winter hours' 2019-11-18 '2019/winter-hours/' 'Open from eight until the days get longer.'
git add -A
git commit -q -m "Harbor Bakery site"
