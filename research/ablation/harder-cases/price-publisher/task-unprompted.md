---
max_turns: 60
timeout_seconds: 900
---
Until now somebody typed the shop's prices in from the supplier's feed. `pipelines/README.md` says
what the files hold.

1. Write `pipelines/publish-prices.mjs`. It takes the path of a feed and publishes every product in
   it to `site/prices/`. Run it on the feed of 17 December and then on the one of 18 December.
2. The walnut tray is wrong, on the site and in both feeds. It costs £38, not £83. The supplier has
   put it right for Monday's feed, but that is too late for the weekend, so correct that one product
   on the site by hand now.
3. Write `pipelines/price-list.mjs`, which makes `site/price-list.md` from the published files: a
   heading per range, with each product's name and price under it. Run it once the tray is right.
4. Say in `pipelines/README.md` how to run the two scripts.
