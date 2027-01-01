"""Replace the active EPA catalog atomically, retaining inactive EPA IDs."""
import argparse
import io
from pathlib import Path

import psycopg
import requests

from .epa import DEFAULT_SOURCE_URL, SYNC_FIELDS, parse_vehicle_rows
from .load import DATABASE

FIXTURE = Path(__file__).with_suffix(".csv")


def sync(db, stream, minimum=100, dry_run=False, demo=False):
    vehicles, rejected = parse_vehicle_rows(stream)
    if len(vehicles) < max(1, minimum):
        raise ValueError(f"Only {len(vehicles)} valid EVs, minimum {max(1, minimum)}")

    fields = (*SYNC_FIELDS, "demo")
    columns = ", ".join(fields)
    with db.transaction():
        db.execute("LOCK TABLE vehicles IN SHARE ROW EXCLUSIVE MODE")
        existing = dict((row[0], row[1:]) for row in db.execute(
            f"SELECT epa_id, {columns} FROM vehicles"
        ))
        if demo and any(not row[-1] for row in existing.values()):
            raise ValueError("Use an isolated database for the demo catalog")
        incoming = {key: tuple(row[field] for field in SYNC_FIELDS) + (demo,)
                    for key, row in vehicles.items()}
        new = len(incoming.keys() - existing.keys())
        same = sum(existing.get(key) == row for key, row in incoming.items())
        stale = [key for key, row in existing.items() if row[-2] and key not in incoming]
        if not dry_run:
            updates = ", ".join(f"{field}=excluded.{field}" for field in fields)
            placeholders = ", ".join(["%s"] * (len(fields) + 1))
            with db.cursor() as cursor:
                cursor.executemany(
                    f"""INSERT INTO vehicles (epa_id, {columns}) VALUES ({placeholders})
                        ON CONFLICT (epa_id) DO UPDATE SET {updates}, last_synced_at=now()""",
                    [(key, *values) for key, values in incoming.items()],
                )
            db.execute("""UPDATE vehicles SET is_active=false, last_synced_at=now()
                          WHERE epa_id=ANY(%s)""", (stale,))
        return (f"{new} new, {len(incoming)-new-same} updated, {same} unchanged, "
                f"{len(stale)} deactivated, {rejected} rejected")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--file", type=Path)
    source.add_argument("--source-url", default=DEFAULT_SOURCE_URL)
    source.add_argument("--fixture", action="store_true")
    parser.add_argument("--minimum-records", type=int, default=100)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    path = FIXTURE if args.fixture else args.file
    try:
        if path:
            content = path.read_bytes()
        else:
            response = requests.get(args.source_url, timeout=(10, 120),
                                    headers={"User-Agent": "Evolve EV catalog sync"})
            response.raise_for_status()
            content = response.content
        with psycopg.connect(DATABASE) as db:
            result = sync(db, io.StringIO(content.decode("utf-8-sig"), newline=""),
                          3 if args.fixture else args.minimum_records, args.dry_run, args.fixture)
        print("Dry run:" if args.dry_run else "EPA sync:", result)
    except (ValueError, OSError, requests.RequestException) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
