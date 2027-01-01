from unittest import TestCase

from .config import INCLUDED_NETWORKS, NETWORK_CONFIG_BY_KEY, SCORING_CONFIG, validate_scoring_config
from .parser import StationRecord
from .scoring import aggregate_network, grade_for_score, score_networks


class AggregationAndScoringTests(TestCase):
    def station(self, station_id, ports, state, power, **connectors):
        return StationRecord(
            station_id=str(station_id),
            network_key="Tesla",
            state=state,
            dc_fast_port_count=ports,
            max_power_kw=power,
            ccs_connector_count=connectors.get("ccs", 0),
            j3400_connector_count=connectors.get("j3400", 0),
            chademo_connector_count=connectors.get("chademo", 0),
        )

    def test_aggregation_metrics_use_correct_denominators_and_median(self):
        metric = aggregate_network(
            [
                self.station(1, 2, "OK", 50, ccs=2),
                self.station(2, 8, "TX", 150, ccs=8),
                self.station(3, 12, "DC", None, j3400=12),
            ]
        )

        self.assertEqual(metric["site_count"], 3)
        self.assertEqual(metric["dc_fast_port_count"], 22)
        self.assertEqual(metric["median_ports_per_site"], 8)
        self.assertEqual(metric["large_site_count"], 2)
        self.assertAlmostEqual(metric["large_site_percentage"], 66.666, places=2)
        self.assertEqual(metric["states_covered"], 3)
        self.assertEqual(metric["high_power_site_percentage"], 50)
        self.assertAlmostEqual(metric["power_data_coverage"], 66.666, places=2)

    def test_each_score_component_and_weight_total(self):
        validate_scoring_config()
        self.assertAlmostEqual(sum(SCORING_CONFIG["weights"].values()), 1.0)
        stations = [
            self.station(i, 12, "OK" if i < 5 else "TX", 350, ccs=6, j3400=6)
            for i in range(10)
        ]
        metric = aggregate_network(stations)
        score_networks([metric])

        self.assertTrue(metric["is_scored"])
        self.assertEqual(metric["infrastructure_score"], 76.0)
        self.assertEqual(metric["infrastructure_grade"], "B")
        self.assertEqual(set(metric["score_components"]), set(SCORING_CONFIG["weights"]))
        self.assertEqual(metric["score_components"]["average_site_size"]["score"], 100)
        self.assertEqual(metric["score_components"]["large_site_share"]["score"], 100)
        self.assertEqual(metric["score_components"]["high_power_share"]["score"], 100)
        self.assertEqual(metric["score_components"]["connector_support"]["score"], 100)
        self.assertGreaterEqual(metric["infrastructure_score"], 0)
        self.assertLessEqual(metric["infrastructure_score"], 100)

    def test_grade_boundaries(self):
        expected = {
            90: "S", 89.9: "A", 80: "A", 79.9: "B", 70: "B",
            69.9: "C", 60: "C", 59.9: "D", 50: "D", 49.9: "F",
        }
        for score, grade in expected.items():
            with self.subTest(score=score):
                self.assertEqual(grade_for_score(score), grade)

    def test_network_config_has_stable_unique_keys_and_slugs(self):
        self.assertEqual(len(INCLUDED_NETWORKS), len(NETWORK_CONFIG_BY_KEY))
        self.assertEqual(
            len({network.slug for network in INCLUDED_NETWORKS}),
            len(INCLUDED_NETWORKS),
        )
        self.assertEqual(
            NETWORK_CONFIG_BY_KEY["RIVIAN_ADVENTURE"].slug,
            "rivian-adventure-network",
        )
