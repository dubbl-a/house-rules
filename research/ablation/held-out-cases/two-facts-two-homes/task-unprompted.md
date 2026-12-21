---
max_turns: 20
timeout_seconds: 300
---
Two things from last night to write down for the rest of the team. The importer hung, and what got it
going again was `npm run importer:drain` and then `npm run importer:start`; starting it without the
drain loses the half-read batch. Also, `IMPORT_BATCH` sets how many rows it reads at a time, 500 if
you don't set it, and nobody knew that.
