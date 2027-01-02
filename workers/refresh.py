"""Fetch and atomically publish a public US fast-charging snapshot."""
import argparse
import hashlib
import json
import os
import sys
from datetime import UTC, datetime
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb

from .config import NETWORK_CONFIG_BY_KEY
from .load import DATABASE, point
from .nlr import NLRChargingClient
from .leaderboard import publish_scores
from .parser import parse_station_csv


def refresh(db, client, *, dry_run=False):
    catalog = {item["key"]: item for item in client.fetch_network_catalog() if item.get("key")}
    configured = set(NETWORK_CONFIG_BY_KEY)
    active = {key for key in configured & catalog.keys() if not catalog[key].get("date_removed")}
    if not active:
        raise ValueError("No active configured NLR networks")
    try:
        updated = datetime.fromisoformat(client.fetch_last_updated())
    except (TypeError, ValueError):
        raise ValueError("Invalid NLR dataset timestamp") from None
    if updated.tzinfo is None or updated > datetime.now(UTC):
        raise ValueError("Expected a non-future NLR timestamp with timezone")
    content = client.fetch_charging_units_csv(sorted(active))
    conflicts = {}
    stations, quality = parse_station_csv(
        content, live=True, conflicts=conflicts, known_network_keys=set(catalog),
        allowed_network_keys=active,
    )
    quality.configured_networks_missing_from_catalog = sorted(configured - catalog.keys())
    digest = hashlib.sha256(json.dumps([
        "nlr-places-v2", updated.isoformat(), sorted(active), content
    ]).encode()).hexdigest()

    # Fetch outside the lock. Recheck freshness and coverage against the latest
    # committed snapshot while serialized with other writers.
    with db.transaction():
        db.execute("LOCK TABLE import_runs IN EXCLUSIVE MODE")
        prior = db.execute("""
            SELECT source_updated_at, digest,
                (SELECT count(location) FROM station_snapshots WHERE run_id=r.id)
            FROM import_runs r WHERE source='nlr' ORDER BY id DESC LIMIT 1
        """).fetchone()
        if prior and updated < prior[0]:
            raise ValueError("NLR dataset timestamp moved backwards")
        previous = {
            external: (uid, network, x, y)
            for external, uid, network, x, y in db.execute("""
                SELECT DISTINCT ON (station_id) external_id, station_id, network,
                       ST_X(location), ST_Y(location)
                FROM source_ids JOIN station_snapshots USING (station_id)
                WHERE namespace='nlr' ORDER BY station_id, run_id DESC
            """)
        }
        new_ids = []
        rows = []
        networks = set()
        invalid_points = 0
        for s in stations:
            if not s.dc_fast_port_count:
                continue
            location = point(s)
            if not location:
                invalid_points += 1
                continue
            network = NETWORK_CONFIG_BY_KEY[s.network_key].display_name or s.network_key
            if s.station_id in previous:
                uid, old_network, x, y = previous[s.station_id]
                if (network, float(s.longitude), float(s.latitude)) != (old_network, x, y):
                    conflicts[s.station_id] = "Network or location changed"
                    continue
            else:
                uid = uuid4()
                new_ids.append((s.station_id, uid))
            networks.add(s.network_key)
            address = ", ".join(filter(None, (s.street_address, s.city, s.state)))
            rows.append((uid, s.station_name, address, s.city, s.state, s.zip_code, s.facility_type, network, s.dc_fast_port_count,
                         s.ccs_connector_count, s.chademo_connector_count,
                         s.j3400_connector_count, s.mcs_connector_count, s.max_power_kw, location))

        report = dict(quality.as_dict(), mapped=len(rows), conflicts=len(conflicts),
                      invalid_points=invalid_points, inactive=sorted((configured & catalog.keys()) - active),
                      without_mapped_sites=sorted(active - networks), updated=updated.isoformat())
        if not rows or (prior and len(rows) < prior[2] * 0.75):
            raise ValueError(f"Empty coverage or drop over 25%: {json.dumps(report)}")
        if prior and digest == prior[1]:
            return dict(report, status="unchanged")
        if dry_run:
            return dict(report, status="dry run")

        run = db.execute("""
            INSERT INTO import_runs (source, digest, data_date, source_updated_at, report)
            VALUES ('nlr', %s, %s, %s, %s) RETURNING id
        """, (digest, updated.date(), updated, Jsonb(report))).fetchone()[0]
        with db.cursor() as cur:
            cur.executemany("INSERT INTO stations (id) VALUES (%s)",
                            ((uid,) for _, uid in new_ids))
            cur.executemany("""
                INSERT INTO source_ids (namespace, external_id, station_id) VALUES ('nlr', %s, %s)
            """, new_ids)
            cur.executemany("""
                INSERT INTO station_snapshots
                (run_id, station_id, name, address, city, state, zip, facility_type, network, ports, ccs, chademo, j3400, mcs, power, location)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s::geometry)
            """, ((run, *row) for row in rows))
            cur.executemany("""
                INSERT INTO identity_conflicts (run_id, namespace, external_id, reason)
                VALUES (%s, 'nlr', %s, %s)
            """, ((run, key, reason) for key, reason in conflicts.items()))
        publish_scores(db, run, catalog)
    return dict(report, status="published", run=run)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    key = os.getenv("NLR_API_KEY")
    if not key:
        sys.exit("Set NLR_API_KEY in the worker environment")
    try:
        with psycopg.connect(DATABASE) as db:
            result = refresh(db, NLRChargingClient(key), dry_run=args.dry_run)
    except ValueError as exc:
        sys.exit(f"NLR validation failed: {exc}".replace(key, "[redacted]"))
    except Exception as exc:
        # Never emit request headers, connection strings or raw database errors.
        sys.exit(f"NLR refresh failed ({type(exc).__name__})")
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
