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

[Example GeoJSON query](http://localhost:5173/api/stations?bbox=-98,35,-97,36) returns only station 1001. Supply west, south, east and north in decimal degrees with increasing bounds. The optional limit is 1–500 (default 500). A truncated response sets `truncated` to true. The map reads the latest run. Identical fixture content is a no-op. Conflicting identities go to `identity_conflicts`, and observations without valid points stay off the map.

Edit the Drizzle schema and run `npm run generate` for schema changes. Review generated SQL for PostGIS types. The initial migration explicitly enables PostGIS and specifies SRID 4326 because the generator emitted a bare point.
