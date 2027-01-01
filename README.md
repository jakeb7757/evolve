# Evolve

Evolve helps drivers find US fast chargers, compare charging networks and estimate the cost of driving an EV. Drivers can save private charging reports and choose which check-ins to publish through ATProto.

## Run locally

Follow the [station map quickstart](docs/v2/README.md) with Node 26, Python 3.12 and Docker Compose. The demo loads five synthetic stations and a sample vehicle catalog without API keys.

## Project layout

- [Web app](apps/web) — SvelteKit map, vehicle tools, accounts and reports
- [Database](packages/database) — Drizzle schema and PostgreSQL/PostGIS migrations
- [Workers](workers) — Python station imports, infrastructure scores and EPA vehicle data
- [Indexer](apps/indexer) — public ATProto records and moderation
- [Release rehearsal](docs/v2/release.md) — isolated tests, backup restoration and launch checklist
- [Docker staging](docs/v2/staging.md) — portable deployment, monitoring and rollback

Development happens on `v2`. The original Django app remains in the history of `master`. Its deployment is maintained separately.
