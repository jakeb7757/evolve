# Release rehearsal

**Hold production.** This drill exercises a built Node server on loopback and a disposable PostGIS database in Docker. The previous deployment is managed separately. It creates no cloud resources. CI runs only for pull requests targeting v2. A separate [Docker staging test](staging.md) checks the packaged services on a disposable network.

## Repeat from a clean checkout

Use Node 26.5, Python 3.12 and a local Docker engine with linux/amd64 support. Start in the root. On Linux include Playwright's `--with-deps` if needed.

```bash
npm ci
python3.12 -m venv .venv
.venv/bin/python -m pip install -r workers/requirements.txt
npx playwright install chromium --only-shell
npm run check
npm run check:indexer
npm run build
.venv/bin/python -m infrastructure.rehearse
```

The harness generates its own connection, migrates a fresh database, tests workers and browsers, and stops its auto-removing container on exit. No production arguments, API keys, real PDS or stream are needed. The custom-format dump stays in memory. Expected failures include invalid requests, readiness with no active vehicles and missing NLR alerts. A successful run verifies searches and indexer recovery on both the restarted database and the restored copy, then exits zero.

## Measurements and hosting decision

One clean Apple Silicon run with emulated PostGIS 17, five synthetic stations and three vehicles gave the following results. Timings include local connection overhead.

| Observation | Result |
| --- | --- |
| Database and custom dump | 20,196,499 and 40,943 bytes. The cluster already has PostGIS installed. |
| Station and vehicle process runtimes | 0.21 s and 0.30 s including startup |
| Map API | Ten sequential Alpha searches per phase, one feature, 440 bytes per final response, means of 4.3 ms initially, 4.3 after restart and 4.5 after restore |
| Indexer | 20/20 synthetic account frames committed in each of three runs lasting 2.24, 2.18 and 2.21 s. Both resumes recovered a cursor. |
| Recovery | 0.61 s for pg_restore alone into an empty database on the same cluster. Both databases retained the station UUID and expected private note. Only the primary held the later edit. |

These are smoke tests. They exclude basemap traffic, upstream downloads, sustained WebSocket uptime, concurrent load, provisioning and off-site retrieval. They cannot establish production capacity or a recovery SLA.

**Recommend retaining Google Cloud for the next staging exercise** if the operating budget permits. Existing Cloud Run jobs fit finite imports. Use a separate PostGIS-enabled Cloud SQL instance and a continuously allocated indexer with a supervisor. This avoids taking on host patching, WAL archival and single-host recovery together. Keep the existing Django deployment independent.

Monthly USD planning model at 730 hours, before credits, support and tax. Reprice in us-central1 with actual data before committing.

- A [Basic VPS](https://www.digitalocean.com/pricing/droplets) with 2 vCPU, 4 GiB and 80 GiB costs $24. Allow $10 for off-host backups, about $34 total before operator time. Compose would run Caddy, Node, PostGIS and the indexer with scheduled one-shot workers. Losing that host stops every service. Validate memory contention during imports and restore onto another host.
- [Cloud SQL](https://cloud.google.com/sql/pricing) at $0.0413 per vCPU-hour plus 3.75 GiB at $0.007 per GiB-hour gives $49.31 for one non-HA instance. [Cloud Run](https://cloud.google.com/run/pricing) instance billing for a continuous 1 vCPU, 0.5 GiB process at $0.000018 and $0.000002 per unit-second adds $49.93. Allow $20 for storage, backups, web, jobs and traffic, roughly $119 total. Allowances are assumptions. At 100,000 fixture-sized searches the response bodies alone would be 44 MB. Measure actual bounding boxes and tile requests before choosing a tile contract.

## Operations

Apply Drizzle as a separate migration owner, then apply [roles.sql](../../infrastructure/roles.sql) once on a new cluster. Grant each NOLOGIN role to a distinct login with its own rotated secret. Set EVOLVE_V2_DATABASE_URL per process. The rehearsal enables login only in its disposable cluster. Web can access private reports. Imports and stream ingestion cannot. Keep moderation and backup privileges separate from the follower. Restrict database network access and set statement timeouts. Restore roles before restoring ACLs to a fresh cluster.

Run `node apps/web/build` with ORIGIN and EVOLVE_AUTH_ORIGIN matching the HTTPS origin. Probe GET /health with a five-second timeout. Require 200 before routing. A 503 indicates missing mapped stations, no active vehicle or a database failure. Drain with SIGTERM. Keep access logs free of query strings, bodies, headers and raw paths. The application error hook emits route templates only. Disable SQL parameter logging and verify proxy and platform redaction before real traffic.

Schedule [imports and the follower](README.md) separately. Run `node infrastructure/monitor.mjs` every minute with the monitor login. Exit 0 means within limits, 1 means missing, future or stale data, 2 means query failure. Investigate after two consecutive failures or missed probes. Defaults allow 36 hours since NLR activation, seven days of catalog age, eight days since vehicle sync and five minutes of cursor lag. Compare unchanged imports with job success logs. A quiet stream can age the cursor even when connected. Check process uptime and reconcile gaps before trusting aggregates. No alert destination is configured.

## Migration and rollback

Use the [v1 surface inventory](README.md#remaining-v1-inventory-before-cutover) alongside this data policy.

| Legacy records | Disposition |
| --- | --- |
| ElectricVehicle, FuelEconomyVehicle | Archive manual rows. Rebuild the active catalog from EPA by fueleconomy_id. Reconcile retained, added, inactive and rejected IDs. |
| ChargingDataImport, ChargingNetwork, ChargingStationSnapshot, ChargingNetworkMetricSnapshot | Retain history read-only. Import fresh infrastructure and recompute metrics. Match snapshot station_id to source_ids in namespace nlr. Quarantine conflicts and review missing IDs. |
| StationStatus | Count matches by nrel_station_id only. Retain historical reports in restricted v1 storage. Never convert them into public records, private DID claims or aggregate evidence. |
| Level2CalculatorSubmission, users, permissions, admin log, sessions | Keep submissions and audit history restricted under the approved retention policy. Expire sessions. Require new sign-in. Any future link needs proof of both accounts and explicit consent. Never infer from handles or email. |

The drill compares synthetic source IDs directly against v2. It reconciles four station references to three matches across two distinct station UUIDs and one retired key using the fixture namespace. One EPA ID survives and two are added. Zero legacy reports enter v2. Re-run these comparisons on an authorized sanitized snapshot before launch, including network totals, duplicate IDs, null owners and conflicting mappings.

1. Freeze v1 writes, scheduled jobs and admin changes. Record cutoff, revisions, counts and last successful imports. Take encrypted off-site backups of both databases. Proposed targets are 15 minutes of data loss at most and recovery within one hour. Require continuous WAL/PITR and daily snapshots retained 30 days, subject to privacy review. Test monthly on a separate cluster.
2. Restore to a new isolated destination with outbound publication disabled. Verify roles, migration history, counts, station mappings, owner isolation, moderation and checkpoints. Drain old processes. Smoke-test the candidate read-only before changing traffic.
3. Preserve calculator, Fit and network paths. Temporarily redirect GET /stations/ to / without location parameters. Keep legacy detail, embed and dropdown routes on v1 until replaced. Reject obsolete POSTs with maintenance guidance. Test trailing slashes and existing links at the proxy.
4. On private data exposure, mismatched mappings, missing writes, persistent failed probes or failed sign-in, close writes immediately. Stop publishing, follower and jobs. Preserve the v2 database and audit cutoff. Route back to the pinned Django revision and original database. Verify calculator, login and legacy counts before reopening v1. Test the Django fallback and traffic switch separately in the deployment repository. This drill validates v2 recovery only.
5. If v2 accepted writes, preserve them encrypted and restricted. Reconcile by DID and record URI/CID before resuming. Never overwrite the primary from an older dump, replay publication blindly or move private reports into Django. Remote records may persist through rollback. Provide owners a removal path and notify affected users.

## Launch gates for Jake

- [ ] Review the [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Production npm audit flagged 16 high-severity entries through the ATProto dependency chain with no automatic fix. The [provider limits](README.md#oauth-resource-limits-and-dependency-review) bound HTTP response complexity and concurrency. They cannot fix the validator or cover inputs outside that transport. Verify provider compatibility and peak memory under staging load. Require a supported patch or explicit acceptance of residual risk before launch.
- [ ] Approve budget, retention, identity and redirect policies. Verify Cloud Build trigger filters and separate deployment credentials.
- [ ] Test live OAuth, namespace ownership, production-sized imports, tile usage, sustained stream availability, restart supervision and alert delivery in authorized staging.
- [ ] Verify sanitized reconciliation, off-site point-in-time recovery, full traffic rollback and post-cutover write handling. Confirm measured recovery targets.
- [ ] Obtain separate launch authorization. Merging the rehearsal changes no traffic.
