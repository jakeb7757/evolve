# Evolve 2.0 station map

See the [isolated release rehearsal and launch gates](release.md) for CI, restoration and rollback.

Use Node 26 with npm, Python 3.12 and Docker Compose v2. The PostGIS image runs as linux/amd64 and needs emulation on Apple Silicon. Start in the repository root. The demo needs no API key.

```bash
npm ci
python3.12 -m venv .venv
.venv/bin/python -m pip install -r workers/requirements.txt
docker compose up -d --wait
npm run migrate
.venv/bin/python -m workers.load
.venv/bin/python -m workers.load
.venv/bin/python -m workers.vehicles --fixture
npm run dev
```

Open [localhost:5173](http://localhost:5173). Expect five stations. Tap the numbered Oklahoma cluster if present, then the western bolt for Alpha Plaza. Look for Tesla Supercharger, 2 CCS connectors, 8 DC fast ports and 350 kW. Choose **Show all** and select the Denver marker to check unknown power. These synthetic records have no observation timestamp. The demo revision is the CSV's Git date (2026-07-27).

Stop Vite with Ctrl+C and use `docker compose down` to stop PostgreSQL while keeping its volume. This migration creates v2 tables and a PostGIS index only in the dedicated database.

## Environment

The defaults below are for local development only. To change the port, export both values in each shell before startup. Never use a v1 or production connection.

```bash
export EVOLVE_V2_PORT=55432
export EVOLVE_V2_DATABASE_URL=postgresql://evolve_demo:evolve_demo@127.0.0.1:55432/evolve_v2
```

The browser loads visible tiles directly from [OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/). This requires internet access and reveals the viewed area to the tile provider. Keep attribution and browser caching enabled. The map requires WebGL2.

## Verification

With the server running, use a second shell in the repository root.

```bash
.venv/bin/python -m unittest workers.integration
npm run check
npm run build
npx playwright install chromium --only-shell
npm test
```

The database test uses a rollback-only transaction and expects the bundled fixture alone. Browser tests use local tile stubs. Use `SCREENSHOTS=1 npm test` for real tiles and to replace the [desktop](desktop.png) and [phone](phone.png) screenshots.

[Example GeoJSON query](http://localhost:5173/api/stations?bbox=-98,35,-97,36) returns only station 1001. Supply west, south, east and north in decimal degrees with increasing bounds. The optional limit is 1–500 (default 500). A truncated response sets `truncated` to true. The map reads the latest successful NLR run, falling back to the latest fixture only before the first NLR import. Identical fixture content is a no-op. Conflicting identities go to `identity_conflicts`, and observations without valid points stay off the map.

Edit the Drizzle schema and run `npm run generate` for schema changes. Review generated SQL for PostGIS types. The initial migration explicitly enables PostGIS and specifies SRID 4326 because the generator emitted a bare point.

## Refresh public chargers

Run the fixture checks above before switching to NLR. Use a separate Compose project and unused port to keep a demo database available. For example, in a new shell at the repository root run

```bash
export EVOLVE_V2_PORT=55433
export EVOLVE_V2_DATABASE_URL=postgresql://evolve_demo:evolve_demo@127.0.0.1:55433/evolve_v2
docker compose -p evolve-live-local up -d --wait
npm run migrate
```

In a worker-only shell with the same database URL, supply `NLR_API_KEY` through the environment. Keep it out of the web process, command line, repository and CI. The worker does not load a .env file.

```bash
.venv/bin/python -m workers.refresh --dry-run
.venv/bin/python -m workers.refresh
```

Both commands check the catalog, dataset timestamp, CSV columns, identities and mapped count. A dry run reads the database without creating IDs or runs. Inspect the JSON summary for missing and inactive networks, networks without mapped sites, exclusions and conflicts. For scheduled refreshes use the same command in an environment with both variables and capture exit status and output. Example daily cron entry for a configured worker host

```cron
15 6 * * * cd /path/to/evolve && .venv/bin/python -m workers.refresh
```

Run `npm run dev` with the same database URL. Check [Amarillo](http://localhost:5173/api/stations?bbox=-102.1,35,-101.6,35.4) and [Oklahoma City](http://localhost:5173/api/stations?bbox=-97.8,35.2,-97.2,35.8) for NLR features and inspect their dates and coordinates. Record the worker's `updated`, `source_rows` and `mapped` values with each live check. The [phone example](nlr-synthetic.png) uses synthetic input.

### Coverage and recovery

The worker requests all available public US DC fast units on active networks in [the configuration](../../workers/config.py). These are Tesla Supercharger, Electrify America, EVgo, ChargePoint, IONNA, Francis Energy, FLO, Mercedes-Benz High-Power Charging, Rivian Adventure Network, Shell Recharge, 7Charge, FPL EVolution, EVCS, Red E Charge and Walmart. Rivian Waypoints and other unlisted networks are excluded. Leaderboard flags and site minimums have no effect. There is no minimum advertised power or 50-site import limit. Zoom in when the map hits its 500-feature response limit.

The worker requires public access, status E, an ID, positive DC fast port count and usable coordinates. Duplicate unit rows contribute station totals once. Conflicting identities, including changes of network or coordinates, are quarantined for review. Small coordinate corrections can therefore temporarily hide sites. Missing power stays unknown.

Each committed NLR run contains the quality report in `import_runs.report` and any quarantines in `identity_conflicts`. The highest committed NLR run ID selects the entire map atomically. Repeat input with the same timestamp and active keys is a no-op. Failed attempts exit nonzero and leave no partial run. Check scheduler output and investigate before retrying. Empty coverage, older timestamps and drops over 25% from the previous mapped NLR count block publication. There is no baseline on the first run, so review the dry run first.

The additive migration labels old runs as fixtures. To roll back the application, stop scheduled imports and point the previous build at a fixture-only database. The previous build assumes the newest run contains demo data. No v1 database changes are required.

## Find and share a stop

Run `npm ci`, then `npm run migrate` and reload the fixture or refresh NLR once after upgrading. Migration 0002 adds nullable city, state and ZIP columns and an index on source station IDs. The updated import digest creates a new snapshot even when the CSV is unchanged. Old snapshots keep their original addresses and lack the new search fields. To roll back, restore the previous web and worker builds together. The added columns and index can stay in place.

Try [73000 with CCS and at least 150 kW](http://localhost:5173/?q=73000&connector=ccs&minPower=150), **Austin, TX**, or **Garage**. Search applies all fields together and fits the map to matching stations. Pan or zoom to narrow the synchronized list. On a phone tap **List** to switch views. Choose a result and open **Station page** to share its permanent URL. A station missing from the active snapshot shows an unavailable message, even if its old observations remain in the database.

- Share the search page URL for the filters. It excludes map position and device location. **Clear** restores the initial view.
- The map endpoint accepts the same optional parameters. Use `q` for a five-digit ZIP, city or city followed by a comma and two-letter state, or part of a station name. Text matching ignores case. Use the displayed `network` name, `connector` of `ccs`, `chademo`, `j3400` or `mcs`, and whole `minPower` from 0 to 9999 kW. The threshold uses the station maximum across connectors and excludes unknown power. Individual ports may deliver less.
- Try [Amarillo Superchargers](http://localhost:5173/?q=Amarillo%2C+TX&network=Tesla+Supercharger) or [nearby demo chargers](http://localhost:5173/?q=74010&radius=100). The default radius is 25 miles. Set `radius` to 5, 10, 25, 50 or 100. The list shows straight-line miles from the approximate center, nearest first, before the result limit. Add a state abbreviation after a comma to disambiguate cities. Ambiguous names and unknown places fall back to station text or exact ZIP matching without mileage.
- Check **Hide dealerships** or add `hideDealers=true` to omit facilities marked CAR_DEALER. Unknown types stay visible. Migration 0008 adds a nullable facility_type column. Existing imports lack this information. The next worker run creates a fresh snapshot even for unchanged input. The previous build can run with the column in place.
- Place lookup uses the server-side [zipcodes](https://github.com/davglass/zipcodes) package (BSD). City centers average distinct ZIP coordinates in the city and state. No geocoding requests leave the server. Search text travels to Evolve in URLs and can appear in browser history, shared links and request logs. Avoid entering private addresses.
- **Use my location** requests a single browser fix on demand. The browser rounds to two decimal places before centering. The app does not persist the fix. Viewport requests to Evolve and visible OpenStreetMap tiles still reveal the approximate area. Denial leaves search and manual navigation available. Avoid logging query strings at deployment.

[Desktop map and list](search-1366.png) · [Phone search and details](search-390.png)

## Private charging reports

Run the setup above with migration 0003. For sign-in use `npm run dev -w apps/web -- --host 127.0.0.1 --port 5173 --strictPort` and open [the loopback map](http://127.0.0.1:5173). Select a charger, open **Station page**, then **My private reports**. Sign in with a synthetic ATProto account. Enter observation times in UTC. Success and failure count as attempts. Busy, queued and untried describe observations only. Enter a price, currency code and billing unit together or leave all three empty. History, edits and deletion are specific to that station and account.

The server sends the handle to identity resolution and requests the basic `atproto` scope. It stores the return station with the login challenge locally for up to ten minutes. A browser cookie binds the single-use challenge. The Node client validates the callback, then Evolve attempts grant revocation and discards the provider credentials. The independent seven-day session uses an HttpOnly cookie with only its digest stored in PostgreSQL. Sign out ends this browser session. Expired entries are rejected immediately and cleaned on subsequent logins. Handles can change without changing the account DID. Django accounts remain separate.

The default `EVOLVE_AUTH_ORIGIN` is `http://127.0.0.1:5173`. For an HTTPS test host use its exact origin without a trailing slash, match adapter-node's `ORIGIN`, and make `/client-metadata.json` accessible. Keep OAuth query strings, cookies, private page paths and form bodies out of proxy and analytics logs. Live provider discovery, consent, cancellation, revocation and HTTPS callback behavior still need a synthetic-account check.

### Offline account and report checks

Use a separate fixture database and the built app. With dependencies and Chromium installed, run these commands from the root.

```bash
export EVOLVE_V2_PORT=55464
export EVOLVE_V2_DATABASE_URL=postgresql://evolve_demo:evolve_demo@127.0.0.1:55464/evolve_v2
docker compose -p evolve04 up -d --wait
npm run migrate
.venv/bin/python -m workers.load
npm run build
node tests/private/run.mjs
docker compose -p evolve04 down
```

The script starts a loopback server on an ephemeral port. It substitutes provider discovery, token requests and issuer verification inside the test process only. It uses two synthetic DIDs and expires the second account's sessions. Set `REPORT_SCREENSHOTS=1` to refresh the [phone editor](report-390.png) and [desktop history](report-1366.png). Migration 0003 adds four tables. The previous build can run with these tables left in place. Protect their contents as private data.

### OAuth resource limits and dependency review

The ATProto Node client depends on Zod 3.25.76, covered by [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Large validation workloads can exhaust memory. These controls reduce exposure while the dependency remains affected.

- Discovery, identity and OAuth HTTP calls share the ATProto guarded transport. Each request has an eight-second deadline and a 64 KiB decoded response cap, including streamed error responses. A slow provider or a large identity document can cause sign-in to fail.
- The shared transport admits 16 simultaneous provider requests per process through body inspection. Excess requests fail immediately. The server buffers a bounded copy and checks JSON objects and arrays before SDK validation, including error responses regardless of media type. Limits are 128 entries per object or array, 1,024 entries across the document and 16 nesting levels. Plain text DID responses still pass through. Large legitimate scope lists or bursts of traffic can interrupt login or publication. Check representative providers and load in staging before adjusting these defaults.
- Each Node process allows six sign-in starts and twenty callbacks per client address per fixed minute, with separate process totals of 120 and 240. The adapter supplies client addresses. The limiter stores only keyed digests in memory. A 429 response includes the retry delay in seconds. Clients sharing an address share an allowance.
- Process restarts reset counters and replicas have independent budgets. Before public deployment, verify trusted proxy address handling, set shared ingress limits, test provider compatibility and review residual risk. Small responses can still carry expensive inputs.

Run `node --test tests/private/limits.mjs` offline for the transport and rate-limit checks. The private browser suite above also exercises both endpoint limits.

For the weekly dependency review, compare `npm ls zod`, `npm audit --omit=dev` and `npm view @atproto/oauth-client-node version` with the advisory. When a supported release resolves the affected dependency chain, update the pinned packages and lockfile together, check the audit again and rerun the build and both private suites. Avoid overriding the SDK's declared Zod major version.

## Opt-in ATProto check-ins

Publishing is off by default while the namespace is under review. Run the offline account setup above through `npm run build` with migration 0004 applied. Before stopping that disposable database, run the following from the root.

```bash
node --test tests/checkins.mjs tests/private/limits.mjs
node tests/private/run.mjs
EVOLVE_TEST_CHECKINS=1 node tests/private/run.mjs
```

The last command runs Chromium with synthetic accounts and a mock personal data server (PDS). Add `REPORT_SCREENSHOTS=1` to refresh the [phone preview](checkin-390.png). Only the test harness substitutes the PDS. **Enabling the flag on a normal web server can write public records.** Keep it disabled outside controlled testing.

Under **My private reports**, save a report and open **Preview public check-in**. Choose whether to include wait time. Cancel closes the preview. Confirming starts a separate OAuth flow for the signed-in DID with [repository permission](https://atproto.com/specs/permission) limited to `repo:test.evolve.checkin`. The callback uses the confirmed snapshot once and discards the grant. Private changes never sync automatically. To replace a public copy, edit the original and select **Preview public update**. Removing either copy preserves the other. After private deletion, the public copy remains removable at that station.

### Record format

[Lexicon](../../packages/lexicons/checkin.json) version 1 uses a random UUID key independent of the report ID. Here is a synthetic example.

```json
{
  "$type": "test.evolve.checkin",
  "version": 1,
  "source": "fixture",
  "externalId": "1001",
  "outcome": "success",
  "waitMinutes": 0
}
```

Resolve the station by the pair of source (`fixture` for local examples or `nlr` for the NLR dataset) and external ID string. Outcomes are `success`, `failed`, `busy`, `queued` and `untried`. Only the first two describe attempts. Optional wait is whole minutes from 0 to 1440. Omission means undisclosed. Readers should skip unsupported versions. Breaking changes require a new version. Confirm a controlled namespace before live use.

The repository identifies the author and may expose publication time. A station reference reveals a location. Third parties can retain copies indefinitely. The payload excludes observation time, GPS, notes, VIN, price, peak power and internal IDs.

### Recovery and rollback

Migration 0004 adds `checkins`. Treat its link to a private report and pending changes as private. Each confirmed operation stores its target before PDS access. After an interruption, the displayed unconfirmed payload is the intended version. Review and retry to compare it with the remote record. Matching content or a missing record on removal finishes locally. Changes use the previous CID as a write condition. A conflicting third-party edit blocks the write and requires review at the provider. There is no background retry or continuous synchronization.

Turning off the flag or reverting the web build hides management controls. Preserve the table for recovery. Rollback cannot retract records already published. No live provider or namespace ownership check is included.

## Public check-in index

After the fixture setup above, run `npm run check:indexer` and `node --test tests/indexer.mjs`. The tests use temporary tables on the loopback database, synthetic Jetstream frames and a mock PDS. They require neither credentials nor a running web server.

Run one consumer per database. Supply a trusted Jetstream JSON WebSocket endpoint with the v1 subscribe contract, including its subscribe path. Use only controlled providers with synthetic accounts during development.

```bash
npm run indexer -- follow "$JETSTREAM_URL"
```

The consumer requests `test.evolve.checkin`. It starts at the live tail on first use and reconnects with five seconds of overlap. Each transaction commits the event and high-water mark together. Queue saturation (256 frames), an oversized frame or a minute of silence triggers reconnect with backoff. Sustained overload can prevent catch-up. The feed is trusted and signatures are not verified locally.

Inspect a station by its internal UUID. Only validated public fields are stored in the index. URI and revision survive invalid updates and deletes to suppress stale replay. The station lookup joins source IDs at read time, skips hidden and inactive records and never adds local publication receipts or private reports. Unknown stations become eligible after import.

```bash
npm run indexer -- station "$STATION_UUID"
npm run indexer -- reconcile "$PDS_ORIGIN" "$AUTHOR_DID"
```

For initial backfill or a gap beyond retention, independently verify the author's current HTTPS PDS origin from their DID document (no trailing slash). Run reconcile for each known affected DID while following the stream. This cannot discover authors missed entirely during an outage. Reconciliation checks repo status, reads up to ten pages of 100 records each (2 MB per response, 30 seconds total) and checks the revision again. Retry if a page fails or the revision changes. Incomplete scans leave the index untouched. A stable snapshot replaces that author's older state, preserving newer stream writes. Inactive accounts are suppressed. Reconciliation does not advance the stream cursor.

### Operator moderation

These commands require trusted database access. Use the authenticated reporter's DID for flag intake. Never expose these commands directly to a browser. A reporter can flag a given URI once and submit up to five flags per rolling hour. The queue shows the top 100 by count. Flags do not automatically hide reports.

```bash
npm run indexer -- flag "$RECORD_URI" "$REPORTER_DID"
npm run indexer -- flags
npm run indexer -- hide "$RECORD_URI"
npm run indexer -- unhide "$RECORD_URI"
```

Migration 0005 is additive. Stop the consumer to roll back and retain the tables. Keep `hidden_records` and `record_flags` independent of any index rebuild. Hiding affects only Evolve's view and leaves the author's repository unchanged.

## Station reports and network comparisons

Run `npm run migrate` before restarting the indexer, web app or import workers. New imports store network metrics in the same transaction as station snapshots. On a database populated before migration 0006, run `.venv/bin/python -m workers.leaderboard` once to fill the active snapshot without fetching new data. Previous imports lack per-network catalog dates, so that CSV field remains empty when unavailable. Roll back all three processes together and leave the nullable columns in place.

Choose **Station page** from a marker. The latest five public reports show post age and optional wait. Counts cover the full rolling 30 days, including both endpoints. We use the Jetstream create event time because the record omits visit time. Updates and reconciliation retain a known creation time. Records first seen in snapshots, updates or before migration have unknown age and stay out of the window. Duplicate events for one URI count once. Distinct URIs can represent the same visit. This is a self-selected sample. We do not rank stations. The proposed minimum for any future ranking is 20 attempts from five accounts in that window.

Choose **Networks** to open [the leaderboard](http://localhost:5173/charging-networks), [methodology](http://localhost:5173/charging-networks/methodology) or [CSV](http://localhost:5173/charging-networks/export.csv). Scoring uses the accepted station rows from the active dataset. Quarantined rows and sites excluded during live import cannot contribute. Network flags affect only eligibility. The public record has no observed speed or price. Keep those fields private and compare prices only within the same currency and billing unit if introduced later.

The standard demo has no public attempts and neither network reaches ten sites. The [phone example](reports.png) uses six synthetic posts. The [desktop example](networks.png) adds seven synthetic sites to illustrate a grade. Run `node --test tests/indexer.mjs` for the 75% example and `.venv/bin/python -m unittest workers.integration workers.test_scoring` for scoring and import checks against the standard fixture.

## Vehicle tools

Choose **EV tools** on the map or open the [sample Fit Report](http://localhost:5173/fit-report/?location=73000&mpg=30.0&annual_miles=12000&gas_price=3.30&electricity_cost=0.15&daily_miles=40&charging_hours=10&reserve_percent=20&model_year=2026&manufacturer=Example+Motors&vehicle_id=50001). The report includes the place and inputs in its URL. Share only what you are comfortable disclosing. The other calculators use POST. No calculator submissions are stored.

The startup fixture uses synthetic EPA IDs from Django tests. Run these checks against that catalog before switching to real EPA data.

```bash
.venv/bin/python -m unittest workers.test_vehicles
VEHICLE_SCREENSHOTS=1 node --test tests/vehicles.mjs
.venv/bin/python -m workers.vehicles --dry-run
```

Run `.venv/bin/python -m workers.vehicles` to replace the active catalog with FuelEconomy.gov data in an isolated v2 database. Use `--file vehicles.csv` for an official CSV saved locally or `--source-url` for another trusted source. Each run expects a complete snapshot. Missing columns, download errors and fewer than 100 valid distinct EVs stop the import. Use `--minimum-records` to adjust that floor. Rows with invalid IDs, years, names or consumption are rejected. The last valid row per ID wins. Absent IDs become inactive, including rejected records with no valid replacement. Returning IDs reactivate. Demo mode refuses to overwrite live rows. Migration 0007 only adds vehicles. A code rollback can leave it unused.

### Comparison against Django

| Tool and fixture inputs | Django v1 | SvelteKit v2 |
| --- | --- | --- |
| [Fit](fit.png) · 30 kWh/100 mi, 300 mi, 20% reserve, 40 mi/day, 10 h, 12,000 mi/year, 30 mpg, $3.30/gal, $0.15/kWh | Strong everyday fit, 240 mi usable, 8.6/1.7 h, $65/month saved | Strong everyday fit, 240 mi usable, 8.6/1.7 h, $65/month saved |
| [Savings](calculator.png) · 25 kWh/100 mi, 10,000 mi/year, 25 mpg, $3.50/gal, $0.15/kWh | $1,400 gas, $375 electric, $1,025 saved | $1,400 gas, $375 electric, $1,025 saved |
| [Level 2](level2-calculator.png) · 25 kWh/100 mi, 40 mi/day, 6 h | 7.14/1.39 h, Level 2 recommended | 7.14/1.39 h, Level 2 recommended |

Energy is miles × EPA combined kWh/100 mi ÷ 100. Savings subtract electricity costs from gallons × price, using unrounded costs. Divide daily energy by 1.4 and 7.2 kW. Fit compares exact hours and rounds half up. Both standalone tools round ties to even. Level 2 compares rounded hours and now warns if even 240 V falls short. Missing EPA range stays unknown. The forms bound unusually large mileage and price inputs. The vehicle picker requires JavaScript.

Fit retains the 80 kW and 25 mile thresholds. Counts can change because v2 uses all qualifying mapped stations in the current import around the centroid of station points matching the ZIP or city, replacing the capped remote nearest search. This can skew toward charger clusters. An unmatched or ambiguous place yields unavailable coverage. The map link filters by place, so its results can differ from the radius count.

### Remaining v1 inventory before cutover

| Django surface | v2 status and gaps |
| --- | --- |
| Home, error pages and navigation | Map landing page and framework errors replace the marketing home and custom errors. |
| Three vehicle tools and EPA job | Public paths and Fit query names retained. The picker uses the active catalog directly. Legacy manufacturer and model JSON endpoints and their aliases are absent. No legacy ElectricVehicle import. |
| Station list and status submissions | Map, filters, station pages and reports replace nearest search and signed-in status posts. Old station search links, status write endpoint and historical status records need disposition. |
| Login, logout, registration and admin | ATProto sessions replace password accounts. No account migration, Django admin equivalent, submission history or staff calculator reports. Moderation uses indexer commands. |
| Charging networks | Leaderboard, methodology, export and refresh exist. Network detail slugs, embed, legacy status command and historical Django snapshots have no direct equivalent. |
| Operations | Django Cloud Build, Cloud Run jobs and database remain separate. See the release rehearsal for migration policy and remaining launch gates. |
