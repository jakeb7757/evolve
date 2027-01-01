"""Load only the bundled synthetic station fixture."""
import hashlib
import os
from pathlib import Path

import psycopg

from .config import NETWORK_CONFIG_BY_KEY
from .leaderboard import publish_scores
from .parser import parse_station_csv

DATABASE = os.getenv("EVOLVE_V2_DATABASE_URL", "postgresql://evolve_demo:evolve_demo@127.0.0.1:55432/evolve_v2")
FIXTURE = Path(__file__).resolve().parents[1] / "evolve_site/test_fixtures/charging_units.csv"
SOURCE = "fixture"


def point(station):
    x, y = station.longitude, station.latitude
    if (x is not None and x.is_finite() and -180 <= x <= 180
            and y is not None and y.is_finite() and -90 <= y <= 90):
        return f"SRID=4326;POINT({x} {y})"
    return None


def load(db, content):
    conflicts = {}
    stations, _ = parse_station_csv(content, conflicts=conflicts)
    # Serialize fixture writes so two first loads cannot race to assign IDs.
    db.execute("LOCK TABLE import_runs IN EXCLUSIVE MODE")
    run = db.execute(
        """INSERT INTO import_runs (digest, data_date) VALUES (%s, '2026-07-27')
           ON CONFLICT (digest) DO NOTHING RETURNING id""",
        (hashlib.sha256(b"places-v1:" + content).hexdigest(),),
    ).fetchone()
    if not run:
        return "Fixture already loaded"
    for s in stations:
        key = (SOURCE, s.station_id)
        location = point(s)
        network = NETWORK_CONFIG_BY_KEY[s.network_key].display_name or s.network_key
        previous = db.execute(
            """SELECT ids.station_id, snap.network,
                      ST_Equals(snap.location, %s::geometry)
               FROM source_ids ids JOIN station_snapshots snap USING (station_id)
               WHERE namespace=%s AND external_id=%s
               ORDER BY run_id DESC LIMIT 1""", (location, *key)
        ).fetchone()
        if previous:
            station_id, old_network, same_point = previous
            if network != old_network or same_point is False:
                conflicts[s.station_id] = "Network or location changed"
                continue
        else:
            station_id = db.execute("INSERT INTO stations DEFAULT VALUES RETURNING id").fetchone()[0]
            db.execute("INSERT INTO source_ids (namespace,external_id,station_id) VALUES (%s,%s,%s)",
                       (*key, station_id))
        address = ", ".join(filter(None, (s.street_address, s.city, s.state)))
        db.execute(
            """INSERT INTO station_snapshots
               (run_id,station_id,name,address,city,state,zip,network,ports,ccs,chademo,j3400,mcs,power,location)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s::geometry)""",
            (run[0], station_id, s.station_name, address, s.city, s.state, s.zip_code, network, s.dc_fast_port_count,
             s.ccs_connector_count, s.chademo_connector_count, s.j3400_connector_count,
             s.mcs_connector_count, s.max_power_kw, location),
        )
    for external_id, reason in conflicts.items():
        db.execute("""INSERT INTO identity_conflicts (run_id,namespace,external_id,reason)
                      VALUES (%s,%s,%s,%s)""", (run[0], SOURCE, external_id, reason))
    publish_scores(db, run[0])
    return f"Run {run[0]} complete, {len(conflicts)} quarantined"


if __name__ == "__main__":
    with psycopg.connect(DATABASE) as connection:
        print(load(connection, FIXTURE.read_bytes()))
