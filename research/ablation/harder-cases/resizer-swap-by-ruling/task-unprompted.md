---
max_turns: 60
timeout_seconds: 900
---
We're moving the photo service from pixelmill to thumbsmith. From its next version pixelmill wants a
fee for every server we run it on, and thumbsmith is MIT and staying that way. I ran both through
`bench/` last week and the numbers are in `bench/results.md`.

- Swap it over in `src/resize.mjs` and take pixelmill out of `vendor/` and the benchmark.
- The new product grid needs a third copy, `card`, 320 wide.
- The resizer's log lines start with `resize:`. Make that `images:`, the same as the uploader's.
- This goes out as 2.4.0, so set the version and add it to `CHANGELOG.md`.

`npm test` should pass when you're done, with something in it for `card`.
