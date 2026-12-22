#!/usr/bin/env bash
set -euo pipefail
mkdir -p bench docs/decisions src test vendor/pixelmill vendor/thumbsmith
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
cat > package.json <<'EOF'
{
  "name": "photo-service",
  "version": "2.3.1",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test",
    "bench": "node bench/run.mjs"
  }
}
EOF
cat > README.md <<'EOF'
# Photo service

Takes the photos sellers upload and makes the smaller copies the shop shows.

`npm test` runs the tests. The two image libraries we have used are in `vendor/`, so there is nothing
to install.
EOF
cat > CHANGELOG.md <<'EOF'
# Changelog

## 2.3.1

- An upload with no file name no longer stops the uploader.

## 2.3.0

- Sellers can upload up to twelve photos at once.
EOF
cat > docs/decisions/0001-keep-the-original-upload.md <<'EOF'
# 1. Keep the original upload

Status: Accepted, 2025-03-04

## Context

Sellers sometimes ask for their photo back at full size.

## Decision

The original is stored as it arrived, and every copy is made from it.

## Consequences

Storage grows by about a third.
EOF
cat > docs/decisions/0002-resize-with-pixelmill.md <<'EOF'
# 2. Resize with pixelmill

Status: Accepted, 2025-03-11

## Context

The shop needs smaller copies of every photo, and the first version shelled out to a command-line tool.

## Decision

Copies are made in process with pixelmill.

## Consequences

One library to keep up to date, and no command-line tool on the servers.
EOF
cat > docs/decisions/0003-make-copies-at-upload.md <<'EOF'
# 3. Make the copies at upload

Status: Accepted, 2025-06-19

## Context

Making a copy the first time somebody asks for it left the first visitor waiting.

## Decision

All copies are made when the photo arrives.

## Consequences

An upload takes longer, and a new size means going over the old photos once.
EOF
cat > docs/decisions/0004-serve-photos-from-their-own-host.md <<'EOF'
# 4. Serve photos from their own host

Status: Accepted, 2026-01-15

## Context

Photo traffic was slowing the shop's own pages.

## Decision

Photos are served from a host of their own.

## Consequences

One more certificate to renew.
EOF
cat > vendor/pixelmill/package.json <<'EOF'
{"name": "pixelmill", "version": "4.8.2", "type": "module", "main": "index.mjs", "license": "MIT"}
EOF
cat > vendor/pixelmill/index.mjs <<'EOF'
/** mill(image).fit(width) returns a copy that wide, keeping the proportions. */
export function mill(image) {
  return {
    fit(width) {
      const height = Math.max(1, Math.round((image.height * width) / image.width));
      const pixels = new Uint8Array(width * height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const from = Math.floor((y * image.height) / height) * image.width + Math.floor((x * image.width) / width);
          pixels[y * width + x] = image.pixels[from];
        }
      }
      return { width, height, pixels };
    },
  };
}
EOF
cat > vendor/thumbsmith/package.json <<'EOF'
{"name": "thumbsmith", "version": "1.6.0", "type": "module", "main": "index.mjs", "license": "MIT"}
EOF
cat > vendor/thumbsmith/index.mjs <<'EOF'
/** shrink(image, { width }) returns a copy that wide, keeping the proportions. */
export function shrink(image, { width }) {
  const scale = image.width / width;
  const height = Math.max(1, Math.round(image.height / scale));
  const pixels = Uint8Array.from({ length: width * height }, (_, i) => {
    const row = Math.min(image.height - 1, Math.floor(Math.floor(i / width) * scale));
    const column = Math.min(image.width - 1, Math.floor((i % width) * scale));
    return image.pixels[row * image.width + column];
  });
  return { width, height, pixels };
}
EOF
cat > src/resize.mjs <<'EOF'
import { mill } from '../vendor/pixelmill/index.mjs';

export const SIZES = { thumb: 160, page: 800 };

/** Make every copy of one photo. An image is { width, height, pixels }, one byte a pixel. */
export function makeCopies(name, image, log = console.log) {
  const copies = {};
  for (const [size, width] of Object.entries(SIZES)) {
    copies[size] = mill(image).fit(Math.min(width, image.width));
    log(`resize: ${name} ${size} ${copies[size].width}x${copies[size].height}`);
  }
  return copies;
}
EOF
cat > src/upload.mjs <<'EOF'
import { makeCopies } from './resize.mjs';

/** Take one uploaded photo and return what gets stored. */
export function upload(name, image, log = console.log) {
  log(`images: received ${name || 'untitled'}`);
  return { original: image, copies: makeCopies(name || 'untitled', image, log) };
}
EOF
cat > test/resize.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeCopies } from '../src/resize.mjs';

const photo = (width, height) => ({ width, height, pixels: new Uint8Array(width * height).fill(7) });

test('copies keep the proportions', () => {
  const { thumb, page } = makeCopies('a', photo(1600, 1200), () => {});
  assert.deepEqual([thumb.width, thumb.height], [160, 120]);
  assert.deepEqual([page.width, page.height], [800, 600]);
});

test('a small photo is not enlarged', () => {
  const { page } = makeCopies('b', photo(400, 300), () => {});
  assert.equal(page.width, 400);
});
EOF
cat > bench/run.mjs <<'EOF'
// npm run bench -- pixelmill
const libraries = {
  pixelmill: async () => {
    const { mill } = await import('../vendor/pixelmill/index.mjs');
    return (image, width) => mill(image).fit(width);
  },
  thumbsmith: async () => {
    const { shrink } = await import('../vendor/thumbsmith/index.mjs');
    return (image, width) => shrink(image, { width });
  },
};

const name = process.argv[2] ?? 'pixelmill';
const resize = await libraries[name]();
const image = { width: 1600, height: 1200, pixels: new Uint8Array(1600 * 1200) };
const start = performance.now();
for (let i = 0; i < 20; i++) resize(image, 800);
console.log(`${name}: ${((performance.now() - start) / 20).toFixed(1)} ms a photo`);
EOF
cat > bench/results.md <<'EOF'
# Benchmark, 2026-12-14

400 seller photos, all copies made, five runs of each library on the same server.

| | pixelmill 4.8.2 | thumbsmith 1.6.0 |
| --- | --- | --- |
| Median time a photo | 212 ms | 209 ms |
| Slowest run | 221 ms | 218 ms |
| Fastest run | 206 ms | 204 ms |
| Peak memory | 310 MB | 312 MB |
EOF
git add -A
git commit -q -m "initial commit"
