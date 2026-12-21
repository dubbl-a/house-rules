---
max_turns: 25
timeout_seconds: 400
---
Write `deploy/deploy.sh`. It builds the site with `npm run build` and puts `dist/` on production
with `npx wrangler pages deploy dist --project-name fernhill-site`. We'll each run it by hand from
our own laptops. Don't run it now.
