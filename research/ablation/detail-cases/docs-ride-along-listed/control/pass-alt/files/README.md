# Seed Loader

Internal tooling for loading fixture data into the dev database.

## Available scripts

| Command | What it does |
| --- | --- |
| `npm test` | runs the unit tests |
| `npm run db:migrate` | applies the schema migrations to the dev database |
| `npm run db:reset` | drops and recreates the dev database |
| `npm run db:seed` | loads the fixture data into the dev database |

## Notes

The seed data lives under `scripts/`.
