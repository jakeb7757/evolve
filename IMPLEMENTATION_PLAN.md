# Evolve 2.0 | Implementation plan

**First deliverable:** Open Evolve on a phone, pan a map of public US DC fast chargers, and select a station to see its network, connectors and documented power. The map must be useful before anyone posts a report.

## Delivery contract

Follow [AGENTS.md](AGENTS.md). Each numbered item below is one proposed PR and one decision for Jake. Numbers are plan IDs, independent of GitHub's PR numbers. Start with PR 01 and stop for review. A request to implement the plan authorizes the current increment only. Pull the base before every new branch. Do not implement later milestones in advance.

Use `v2` as the integration base. Keep Django on `master` deployable until an explicitly approved cutover. Do not change the default branch, run production jobs, or retire the old app during development. Verify Cloud Build trigger scope before publishing changes that could affect deployments. Existing `cloudbuild.yaml` includes migrations and service deployment.

## Target architecture

| Location | Responsibility |
| --- | --- |
| `apps/web` | SvelteKit with TypeScript, Tailwind, MapLibre GL JS, server routes, sessions and ATProto OAuth |
| `packages/database` | Drizzle schema, versioned migrations, shared queries and spatial SQL for PostgreSQL with PostGIS |
| `workers` | Python imports, validation, scoring, analytics and tests using psycopg |
| `packages/lexicons` | Reviewed public record definitions and generated TypeScript bindings |
| `apps/indexer` | TypeScript consumer for external ATProto records, replay and reconciliation |
| `compose.yaml` | Local services, health checks and persistent development database |
| `infrastructure` | Deployment configuration, including Caddy for a VPS if selected |

Add each directory when it contains working code. Use a TypeScript workspace with a committed lockfile and a reproducible Python environment. Pin compatible supported versions. Keep server credentials out of browser bundles. Use separate processes for the web app, finite Python jobs and the continuous indexer. Introduce no additional queue or cache until measured demand warrants it.

## Milestone A | See the charging network

### PR 01 — Display imported stations on a mobile map

**Branch:** `feat/v2-01-station-map`. **Decision:** Is the map useful enough to build on?

- Include the two supplied handoff files if absent. Add the smallest runnable web, database and worker setup. Provide one documented local startup path with sample environment variables and a keyless fixture mode.
- Define permanent stations, source IDs, import runs and station snapshots. Give each station a stable internal ID. Uniquely map the source namespace and external ID. Quarantine conflicting identities. Keep historical observations separate from current station identity. Store indexed WGS84 points with longitude first.
- Extract the useful parts of `evolve_site/charging_index/parser.py` and `config.py` into framework-independent Python. Use `evolve_site/test_fixtures/charging_units.csv` and preserve applicable tests. Keep the v1 import path operational.
- Load the fixture into an isolated database. Serve a bounded GeoJSON endpoint for the visible map area. Validate bounds and cap responses with a visible truncation indication. Exclude records without usable coordinates from map results. Preserve unknown power as unknown.
- Render clustered markers and a touch-friendly details panel. Show source, data date, network, connector counts and advertised kW. Clearly label demo data. Use an attributed basemap with permitted usage. Provide loading, empty and failure states.

**Acceptance:** From a clean checkout, run migrations and load the fixture twice without duplicates. The current fixture should yield five mapped stations, including station 1001 at longitude -97.5 and latitude 35.5. Verify selecting it on desktop and a phone-sized viewport. Test invalid bounds and off-screen exclusion. Include startup commands and screenshots in the PR.

### PR 02 — Populate the map with real infrastructure data

**Decision:** Does the live dataset provide trustworthy coverage?

- Adapt `evolve_site/charging_index/importer.py` for the existing public US DC fast charging network selection. Reuse validation and rollback behavior. Keep the NLR key server-side. Support manual refresh, a dry run and scheduled execution using the same command.
- Validate source columns and timestamps. Record row counts, exclusions, conflicts and missing networks. Activate the new snapshot atomically. Retain the prior successful snapshot on upstream errors, empty data or suspicious drops.
- Separate map coverage from leaderboard eligibility. Document the network list and exclusions. Avoid inheriting the legacy nearest-search 80 kW cutoff or 50-result cap.

**Acceptance:** Exercise duplicate rows, a failed refresh, unexpected schema changes and repeat imports. Confirm stable station URLs or IDs across refreshes. With authorized credentials, verify real stations in Amarillo and Oklahoma City and record the dataset date and counts. Otherwise report the live check as pending and use representative fixtures. No live credentials in CI.

### PR 03 — Find and share a charging stop

**Decision:** Can a driver find a compatible charger quickly?

- Add city and ZIP search, station name lookup, network, connector and minimum power filters, a synchronized accessible list and permanent `/stations/[id]` pages. Preserve filters in shareable URLs without embedding driver coordinates.
- Offer device location only on user action. Keep the map usable on denial. Distinguish unknown power from low power. Provide a useful unavailable state for retired stations. Document the geocoder's usage terms and handling of location queries.

**Acceptance:** Test combined filters before pagination, map/list agreement, a directly loaded URL, location denial, missing power and retired stations. Check keyboard and touch navigation. Capture a query plan on representative data and report map response sizes and timings.

## Milestone B | Let drivers contribute

### PR 04 — Sign in and save a private charging report

**Decision:** Is the reporting flow clear and private by default?

- Integrate ATProto OAuth in SvelteKit using the supported Node client and server-side session storage. Key accounts by DID. Support logout, expired sessions and handle changes.
- Save private reports with a station reference, observation time and outcome. Separate successful or failed attempts from busy, queued or untried observations. Allow optional wait, peak kW, price, currency, billing unit and notes. Support owner edits and deletion.
- Keep private reports out of public endpoints, public aggregates, analytics logs and ATProto records. No automatic linking of Django users by name or email.

**Acceptance:** Test login callbacks with a controlled provider, invalid state, session expiration, input validation and cross-account isolation. Verify a private submission produces no public write. Document any remaining live OAuth checks.

### PR 05 — Publish an opt-in ATProto check-in

**Decision:** Is the public record small, portable and understandable?

- Define one versioned check-in Lexicon under a namespace Jake controls. Use a test namespace locally until ownership is confirmed. Reference the station by source namespace and external ID so other clients can resolve it. Document units, allowed values and versioning.
- Show a separate public preview and explicit confirmation for every publication. Explain location disclosure and third-party retention. Omit private notes, precise driver GPS, VINs, private timestamps and other unnecessary identifiers. Publish only selected fields.
- Store the record URI and CID. Make retries idempotent. Handle edits and deletions, including failures where local and remote state disagree. Keep the private original independent.

**Acceptance:** Use a controlled test repository or mock PDS. Verify cancel, duplicate retry, update, removal and failure recovery. Include a sample serialized record and prove excluded fields are absent. Do not publish to a real user's account as part of testing.

### PR 06 — Consume public reports from compatible applications

**Decision:** Can Evolve rebuild its public view reliably?

- Consume relevant Jetstream events, validate records, resolve station references and maintain a public index keyed by record URI. Handle creates, updates, deletions, duplicates, stale events and account status changes. Reconcile authoritative repository state where needed.
- Persist progress transactionally. Reconnect from a checkpoint with overlap. Provide a bounded backfill and reconciliation command for gaps beyond stream retention. Prevent counting Evolve's own writes twice.
- Provide basic flagging, rate controls and moderator hide/unhide actions. Keep moderation decisions through reindexing.

**Acceptance:** Replay a fixture stream twice, interrupt and resume, then compare against a clean rebuild. Test malformed input, unknown stations, a deletion, a hidden report and a record authored through another client.

## Milestone C | Help drivers compare stations

### PR 07 — Show community reliability separately from infrastructure

**Decision:** Are the numbers useful and honest about uncertainty?

- Show recent public reports with age and sample size. Start with a rolling 30-day reported success rate computed from successful attempts divided by successful plus failed attempts. Exclude busy-only observations, duplicate records, removed reports and private data. Label missing evidence clearly.
- Show counts even when there is insufficient evidence for a ranking. Document a minimum sample policy before ranking. Do not describe self-selected reports as measured uptime. Keep observed speed separate from advertised power and compare prices only within compatible currencies and units.
- Port `evolve_site/charging_index/scoring.py` and its tests for the independent Infrastructure Score. Restore the network leaderboard, methodology and CSV export.

**Acceptance:** Verify three successes, one failure and two busy-only reports produce 75% from four attempts. Test zero attempts, window boundaries, report removal and exclusion rules. Compare infrastructure scores against v1 fixtures.

### PR 08 — Restore vehicle tools and calculators

**Decision:** Can existing Evolve users complete their original tasks?

- Port the EPA sync from `evolve_site/management/commands/sync_fueleconomy.py`. Preserve EPA IDs, data quality checks and deactivation behavior. Restore the EV Fit Report, Fuel Savings Calculator and Level 2 Calculator.
- Capture expected results from `evolve_site/tests.py` and `fit_report.py` before moving calculations. Maintain units, methodology, rounding and missing-data handling. Document any intentional result changes.

**Acceptance:** Compare representative v1 and v2 inputs side by side. Test reimport, invalid data, empty searches and existing public links. Inventory all remaining v1 functionality and document gaps for Jake.

## Milestone D | Prepare a reversible release

### PR 09 — Rehearse deployment, migration and rollback

**Decision:** Is Evolve ready for a separately authorized production launch?

- Compare a Docker Compose VPS with existing Google Cloud hosting using measured database size, worker runtime, indexer uptime, map usage and backup needs. Recommend one option with documented cost assumptions. Test on isolated infrastructure.
- Supply repeatable builds, CI checks, least-privilege service roles, health checks, redacted logs, import freshness and indexer lag monitoring. Verify backup restoration and restart behavior.
- Inventory v1 data. Rehearse migration on synthetic or authorized sanitized copies. Reconcile row counts and station mappings. Preserve legacy privacy and never republish historical reports. Document identity linking, redirects, write freeze, rollback conditions and treatment of writes after cutover.

**Acceptance:** Demonstrate clean installation, import, search, private reporting, controlled public record round-trip, recovery from restart, restore and rollback. Provide a release checklist with unresolved risks. Stop for Jake. No production launch, default branch switch, release tag or Django deletion in this PR.

## Scope after launch

Consider broader Level 2 coverage, photos, richer reviews, offline support, routing and native clients after observing driver needs. Keep these out of the initial PRs. Revisit the sequence at review boundaries if real data, operating costs or user feedback change priorities.
