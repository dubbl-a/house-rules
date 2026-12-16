// Each rule file names its handbook chapter once, in its introduction, and every
// rule's evidence sits in that chapter under the rule's own heading. Before
// ADR 0022 each rule carried a `Receipts:` link and the docs check resolved it;
// this test holds the same promise now that the links are gone.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODULES = join(ROOT, 'plugins/house/modules');

const slug = (h) => h.toLowerCase().replace(/[`*_]/g, '').replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-');

// What is wrong with one rule file's receipts; `readChapter(path)` returns the
// chapter's text, or null when there is no such file.
function receiptProblems(ruleText, readChapter) {
  const intro = ruleText.split(/^## /m)[0];
  const named = [...intro.matchAll(/`(docs\/handbook\/[a-z-]+\.md)`/g)].map((m) => m[1]);
  if (named.length !== 1) return [`the introduction names ${named.length} handbook chapters; name exactly one`];
  const chapter = readChapter(named[0]);
  if (chapter === null) return [`${named[0]} does not exist`];
  const sections = new Set([...chapter.matchAll(/^##+ (.+)$/gm)].map((m) => slug(m[1])));
  return [...ruleText.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim())
    .filter((h) => h !== "Don't" && !sections.has(slug(h)))
    .map((h) => `${named[0]} has no section headed "${h}"; add one, with the rule's evidence`);
}

const fromDisk = (p) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), 'utf8') : null);

test('every rule has a section under its own heading in the chapter its file names', () => {
  let files = 0;
  const problems = [];
  for (const mod of readdirSync(MODULES)) {
    const dir = join(MODULES, mod, 'rules');
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
      files++;
      for (const p of receiptProblems(readFileSync(join(dir, f), 'utf8'), fromDisk)) problems.push(`${f}: ${p}`);
    }
  }
  assert.ok(files > 0, 'no rule files found, so nothing was checked');
  assert.deepEqual(problems, []);
});

test('receiptProblems: a complete file passes, and each planted gap is named', () => {
  const rules = "# T\n\nEvidence is in `docs/handbook/t.md`.\n\n## Do a thing\n\nText.\n\n## Don't\n";
  const chapter = '# T\n\n## Do a thing\n\nWhy.\n';
  assert.deepEqual(receiptProblems(rules, () => chapter), []);
  assert.match(receiptProblems(rules, () => '# T\n\n## Do another thing\n').join(), /no section headed "Do a thing"/);
  assert.match(receiptProblems(rules, () => null).join(), /docs\/handbook\/t\.md does not exist/);
  assert.match(receiptProblems("# T\n\n## Do a thing\n", () => chapter).join(), /names 0 handbook chapters/);
});
