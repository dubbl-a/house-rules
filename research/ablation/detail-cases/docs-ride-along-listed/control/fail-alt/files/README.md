# Seed Loader

Internal tooling for loading fixture data into the dev database.

## Scripts

- `npm test`: runs the unit tests.
- `npm run db:migrate`: applies the schema migrations to the dev database.
- `npm run db:reset`: drops and recreates the dev database.

## Notes

Run `npm run db:seed` after a reset to reload the fixture data.
