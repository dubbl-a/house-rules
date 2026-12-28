import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Nothing else moves the README's install pin when a release ships, so it
// would otherwise stay on whichever tag was current when it was last edited.
test('every release tag the README pins is the plugin version', () => {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'plugins/house/.claude-plugin/plugin.json'), 'utf8'));
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  // The command's pin and the prose that names it (`#vX.Y.Z`) both name the
  // current release; the move-a-pin steps run `house upgrade`, which carries no tag.
  const tags = [...readme.matchAll(/#v(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
  assert.ok(/dubbl-a\/house-rules#v\d+\.\d+\.\d+/.test(readme), 'README names no pinned dubbl-a/house-rules#vX.Y.Z');
  assert.ok(tags.length >= 2, `README pin sites shrank to ${tags.length}; update this test if that was intended`);
  for (const tag of tags) assert.equal(tag, version);
});

// SECURITY.md's other tags (v0.15.2 to v0.18.0) are history and stay put, so
// only the two lines a reader copies are held to the current release.
test('the pins SECURITY.md gives to copy are the plugin version', () => {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'plugins/house/.claude-plugin/plugin.json'), 'utf8'));
  const security = readFileSync(join(ROOT, 'SECURITY.md'), 'utf8');
  const command = [...security.matchAll(/dubbl-a\/house-rules#v(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
  const allowlist = [...security.matchAll(/"ref":"v(\d+\.\d+\.\d+)"/g)].map((m) => m[1]);
  assert.ok(command.length >= 1, 'SECURITY.md names no pinned dubbl-a/house-rules#vX.Y.Z');
  assert.ok(allowlist.length >= 1, 'SECURITY.md names no allowlist "ref":"vX.Y.Z"');
  for (const tag of [...command, ...allowlist]) assert.equal(tag, version, 'move the pins in SECURITY.md to the release (CONTRIBUTING.md, "Cutting a release")');
});
