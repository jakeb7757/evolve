# Evolve 2.0 station map

Use Node 26 with npm, Python 3.12 and Docker Compose v2. The PostGIS image runs as linux/amd64 and needs emulation on Apple Silicon. Start in the repository root on the PR branch. No API key or Django configuration is needed.

```bash
npm ci
python3.12 -m venv .venv
.venv/bin/python -m pip install -r workers/requirements.txt
docker compose up -d --wait
npm run migrate
.venv/bin/python -m workers.load
.venv/bin/python -m workers.load
npm run dev
```

Open [localhost:5173](http://localhost:5173). Expect five stations. Tap the numbered Oklahoma cluster if present, then the western bolt for Alpha Plaza. Look for Tesla Supercharger, 2 CCS connectors, 8 DC fast ports and 350 kW. Choose **Show all** and select the Denver marker to check unknown power. These synthetic records have no observation timestamp. The demo revision is the CSV's Git date (2026-07-27).

Stop Vite with Ctrl+C and use `docker compose down` to stop PostgreSQL while keeping its volume. This migration creates v2 tables and a PostGIS index only in the dedicated database. Reverting the PR leaves that volume unused. Django retains its own settings, dependencies and migration history.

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

The database test uses a rollback-only transaction and expects the bundled fixture alone. Browser tests use local tile stubs. Use `SCREENSHOTS=1 npm test` for real tiles and to replace the [desktop](desktop.png) and [phone](phone.png) screenshots. For the Django suite install the root requirements and run `SECRET_KEY=local-test .venv/bin/python manage.py test`.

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
