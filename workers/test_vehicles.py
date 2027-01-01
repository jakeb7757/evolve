from io import StringIO
import unittest

import psycopg

from .vehicles import DATABASE, FIXTURE, sync


class VehicleTests(unittest.TestCase):
    def test_sync(self):
        fixture = FIXTURE.read_text()
        with psycopg.connect(DATABASE) as db, db.transaction(force_rollback=True):
            db.execute("CREATE TEMP TABLE vehicles (LIKE public.vehicles INCLUDING ALL)")
            def catalog():
                return db.execute("""
                    SELECT epa_id, epa_range_miles, is_active
                    FROM vehicles ORDER BY epa_id
                """).fetchall()

            self.assertIn("3 new", sync(db, StringIO(fixture), 3, demo=True))
            self.assertIn("3 unchanged", sync(db, StringIO(fixture), 3, demo=True))
            original = catalog()
            self.assertEqual(original, [(50001, 300, True), (50002, None, True),
                                        (50123, 346, True)])
            changed = fixture.replace(",300,", ",305,").replace(",22,", ",NaN,")
            for invalid in (changed, "", fixture.replace("combE", "other")):
                with self.assertRaises(ValueError):
                    sync(db, StringIO(invalid), 3)
            self.assertIn("1 deactivated", sync(db, StringIO(changed), 2, dry_run=True))
            self.assertEqual(catalog(), original)
            self.assertIn("1 rejected", sync(db, StringIO(changed), 2))
            self.assertEqual(catalog(), [(50001, 305, True), (50002, None, False),
                                         (50123, 346, True)])
            with self.assertRaises(ValueError):
                sync(db, StringIO(fixture), 3, demo=True)
            self.assertIn("1 updated", sync(db, StringIO(fixture.replace(",300,", ",305,")), 3))
            self.assertTrue(catalog()[1][2])
