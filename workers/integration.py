import unittest

import psycopg

from .load import DATABASE, FIXTURE, load


class FixtureTests(unittest.TestCase):
    def test_history_quarantine_and_unusable_coordinates(self):
        with psycopg.connect(DATABASE) as db, db.transaction(force_rollback=True):
            content = FIXTURE.read_bytes()
            load(db, content)
            load(db, content)

            def counts():
                return db.execute("""
                    SELECT COUNT(*), COUNT(DISTINCT station_id), COUNT(location)
                    FROM station_snapshots WHERE run_id=(SELECT MAX(id) FROM import_runs)
                """).fetchone()

            self.assertEqual(counts(), (5, 5, 5))
            changed = content.replace(b"Alpha Plaza", b"Updated Plaza")
            changed = changed.replace(b"39.7,", b"NaN,").replace(b"35.0,", b"91,")
            load(db, changed)
            self.assertEqual(counts(), (5, 5, 3))
            self.assertEqual(db.execute("SELECT count(*) FROM stations").fetchone()[0], 5)
            self.assertEqual(db.execute("SELECT count(*) FROM source_ids").fetchone()[0], 5)
            self.assertEqual(db.execute("SELECT count(*) FROM station_snapshots").fetchone()[0], 10)

            ambiguous = changed.replace(b"Tesla", b"IONNA", 1).replace(b"-97.7", b"-98.7")
            load(db, ambiguous)
            self.assertEqual(counts(), (3, 3, 1))
            self.assertEqual(db.execute(
                "SELECT external_id FROM identity_conflicts ORDER BY external_id"
            ).fetchall(), [("1001",), ("1002",)])
