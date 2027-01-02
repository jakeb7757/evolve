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


class RefreshTests(unittest.TestCase):
    def setUp(self):
        from unittest.mock import Mock
        from .refresh import refresh

        self.db = psycopg.connect(DATABASE)
        self.addCleanup(self.db.close)
        self.enterContext(self.db.transaction(force_rollback=True))
        self.client = Mock()
        self.client.fetch_network_catalog.return_value = [
            {"key": "Tesla", "last_import_date": "2026-07-25"}, {"key": "Electrify America"},
            {"key": "IONNA"}, {"key": "FCN", "date_removed": "2025-01-01"},
        ]
        self.client.fetch_last_updated.return_value = "2026-07-27T10:00:00Z"
        self.csv = self.client.fetch_charging_units_csv
        self.content = FIXTURE.read_text().replace("Example City", "Oklahoma City").replace(
            "Austin,tx,73301,30.2,-97.7", "Amarillo,TX,79101,35.2,-101.8"
        ).replace("2,2,150,", "2,2,50,")
        self.csv.return_value = self.content
        self.run_import = lambda **kwargs: refresh(self.db, self.client, **kwargs)

    def ids(self):
        return self.db.execute("""
            SELECT run_id, external_id, station_id, ports, power FROM station_snapshots
            JOIN source_ids USING (station_id) WHERE namespace='nlr' ORDER BY run_id, external_id
        """).fetchall()

    def test_leaderboard_threshold_and_catalog(self):
        alpha = self.content.splitlines()[1]
        extras = [alpha.replace("1001,", f"{n},", 1) for n in range(2000, 2008)]
        self.csv.return_value = self.content.rstrip() + "\n" + "\n".join(extras)
        run = self.run_import()["run"]
        ranked, small = self.db.execute(
            "SELECT leaderboard FROM import_runs WHERE id=%s", (run,)
        ).fetchone()[0]
        self.assertEqual(ranked["network_key"], "Tesla")
        self.assertEqual(ranked["site_count"], 10)
        self.assertEqual(ranked["source_network_last_import_date"], "2026-07-25")
        self.assertIsNotNone(ranked["infrastructure_score"])
        self.assertIsNone(small["infrastructure_score"])
        self.assertEqual(small["power_data_coverage"], 50)

    def test_publishing(self):
        self.assertEqual(self.run_import(dry_run=True)["mapped"], 4)
        self.assertEqual(self.ids(), [])
        report = self.run_import()
        self.csv.assert_called_with(["Electrify America", "IONNA", "Tesla"])
        self.assertEqual(report["source_rows"], 11)
        self.assertEqual(self.db.execute("""
            SELECT city, state, zip FROM station_snapshots JOIN source_ids USING (station_id)
            WHERE namespace='nlr' AND external_id='1002'
        """).fetchone(), ("Amarillo", "TX", "79101"))
        self.assertEqual(self.db.execute("""
            SELECT facility_type FROM station_snapshots JOIN source_ids USING (station_id)
            WHERE namespace='nlr' AND external_id='1003'
        """).fetchone(), ("CAR_DEALER",))
        self.assertEqual(report["excluded_status_rows"], 2)
        self.assertEqual(report["inactive"], ["FCN"])
        self.assertIn("FLO", report["configured_networks_missing_from_catalog"])
        self.assertEqual(report["without_mapped_sites"], ["IONNA"])
        before = self.ids()
        self.assertEqual(len(before), 4)
        self.assertEqual(before[0][3:], (8, 350))
        self.assertEqual(before[2][-1], 50)
        self.assertEqual(self.run_import()["status"], "unchanged")
        self.assertEqual(self.ids(), before)
        self.csv.return_value = self.content.replace("Alpha Plaza", "North Plaza").replace("-101.8", "-101.9")
        self.assertEqual(self.run_import()["conflicts"], 1)
        self.assertEqual(len(self.ids()), 7)
        self.assertEqual(self.ids()[4][2], before[0][2])

    def test_rejections(self):
        self.run_import()
        before = self.ids()
        for data in ["", self.content.splitlines()[0], self.content.replace("Latitude", "Lat"),
                     self.content.replace("public", "private"), self.content.replace(",E,", ",X,"),
                     self.content.replace("Tesla", "UNKNOWN"), self.content.replace("35.", "95."),
                     self.content.rstrip()[:-1]]:
            self.csv.return_value = data
            with self.assertRaises(ValueError):
                self.run_import()
            self.assertEqual(self.ids(), before)
        self.csv.side_effect = TimeoutError
        with self.assertRaises(TimeoutError):
            self.run_import()
        for stamp in ["invalid", "2099-01-01T00:00:00Z", "2026-07-27T09:00:00Z"]:
            self.client.fetch_last_updated.return_value = stamp
            self.csv.side_effect = None
            self.csv.return_value = self.content
            with self.assertRaises(ValueError):
                self.run_import()
        self.assertEqual(self.ids(), before)

    def test_write_rollback(self):
        self.run_import()
        before = self.ids()
        self.csv.return_value = self.content.replace("1001,", "9999,").replace("Tesla,8,", "Tesla,9999999999,")
        with self.assertRaises(psycopg.errors.NumericValueOutOfRange):
            self.run_import()
        self.assertEqual(self.ids(), before)
        self.assertEqual(self.db.execute("SELECT count(*) FROM import_runs WHERE source='nlr'").fetchone(), (1,))
        self.assertEqual(self.db.execute("SELECT count(*) FROM source_ids WHERE namespace='nlr'").fetchone(), (4,))


class ClientTests(unittest.TestCase):
    def test_selection_and_redirect(self):
        from unittest.mock import Mock
        from .nlr import ChargingImportError, NLRChargingClient

        client = NLRChargingClient("synthetic")
        client.session.get = Mock(return_value=Mock(is_redirect=False, content=b"sample"))
        self.assertEqual(client.fetch_charging_units_csv(["Tesla"]), "sample")
        request = client.session.get.call_args
        self.assertNotIn("synthetic", request.args[0])
        self.assertEqual(request.kwargs["headers"], {"X-Api-Key": "synthetic"})
        self.assertFalse(request.kwargs["allow_redirects"])
        self.assertEqual(request.kwargs["params"], {
            "country": "US", "access": "public", "status": "E", "ev_charging_level": "dc_fast",
            "limit": "all", "ev_network": "Tesla",
        })
        client.session.get.return_value.is_redirect = True
        with self.assertRaises(ChargingImportError):
            client.fetch_charging_units_csv(["Tesla"])
