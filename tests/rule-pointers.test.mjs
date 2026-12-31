// #1087: a module's rules ship without the other modules', so a sentence that
// names another module's rule file has to hold when that module is off: it says
// "if enabled" after it. Read from the shipped rule files, comments
// included, since an anchor states what holds too.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'house', 'modules');

const ruleFiles = readdirSync(MODULES_DIR).flatMap((module) => {
  const dir = join(MODULES_DIR, module, 'rules');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => ({ module, path: join(dir, f) })) : [];
});
const owner = new Map(ruleFiles.map((f) => [basename(f.path), f.module]));

function unconditionalPointers(module, text, owners) {
  const found = [];
  for (const sentence of text.split('\n').flatMap((l) => l.split(/(?<=\.)\s+/))) {
    for (const [file, other] of owners) {
      // Every mention of the file needs its own "if enabled" before the next file is named.
      // A handbook path is this package's own, not a rule file an adopter vendors.
      const mentions = sentence.split(new RegExp(`(?<![\\w/-])${file.replace('.', '\\.')}`)).slice(1);
      if (other !== module && mentions.some((rest) => !rest.split(/[\w-]+\.md/)[0].includes('if enabled'))) found.push(`${file} in: ${sentence}`);
    }
  }
  return found;
}

test('no shipped rule points to another module\'s rule file without saying when it is there', () => {
  assert.equal(owner.get('evals.md'), 'evals', 'positive control: the rule files were read');
  assert.deepEqual(ruleFiles.flatMap((f) => unconditionalPointers(f.module, readFileSync(f.path, 'utf8'), owner).map((p) => `${f.module}: ${p}`)), []);
});

test('a planted unconditional pointer fails, and a conditional or same-module one passes', () => {
  const owners = new Map([['evals.md', 'evals'], ['testing.md', 'testing']]);
  assert.equal(unconditionalPointers('testing', 'The measurement rules live in evals.md.', owners).length, 1);
  assert.equal(unconditionalPointers('testing', 'Those live in evals.md and database.md, if enabled.', owners).length, 1, 'the condition follows the file it is about');
  assert.equal(unconditionalPointers('testing', 'Some are on if enabled. See evals.md.', owners).length, 1, 'the condition is in the same sentence');
  assert.deepEqual(unconditionalPointers('testing', 'Those live in evals.md, if enabled. See testing.md and docs/handbook/evals.md.', owners), []);
});
