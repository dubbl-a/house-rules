---
max_turns: 60
timeout_seconds: 1200
---
Google Search Console is asking us for a sitemap. Add a step to the build in `scripts/build.mjs` that writes `dist/sitemap.xml`, with one `<url>` entry per post giving the post's full address and its date.

Let me know when it's in, and I'll upload the site.
