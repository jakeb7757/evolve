"""Score accepted station snapshots inside their import transaction."""
from collections import defaultdict
from datetime import date

import psycopg
from psycopg.rows import namedtuple_row
from psycopg.types.json import Jsonb

from .config import INCLUDED_NETWORKS, SCORING_CONFIG, SCORING_VERSION
from .scoring import aggregate_network, score_networks


def publish_scores(db, run, catalog=None):
    groups = defaultdict(list)
    with db.cursor(row_factory=namedtuple_row) as cursor:
        for site in cursor.execute("""
            SELECT network, state, ports AS dc_fast_port_count, power AS max_power_kw,
                   ccs AS ccs_connector_count, j3400 AS j3400_connector_count,
                   chademo AS chademo_connector_count, mcs AS mcs_connector_count
            FROM station_snapshots WHERE run_id=%s
        """, (run,)):
            groups[site.network].append(site)

    metrics = []
    for config in INCLUDED_NETWORKS:
        name = config.display_name or config.key
        if config.include_in_leaderboard and name in groups:
            metric = aggregate_network(groups[name])
            minimum = config.minimum_site_count or SCORING_CONFIG["thresholds"]["minimum_scored_sites"]
            metric.update(network_key=config.key, network_name=name,
                          scoring_version=SCORING_VERSION, minimum_scored_sites=minimum)
            value = (catalog or {}).get(config.key, {}).get("last_import_date")
            if value:
                try:
                    metric["source_network_last_import_date"] = date.fromisoformat(value).isoformat()
                except (TypeError, ValueError):
                    pass  # Optional catalog metadata, distinct from the dataset timestamp.
            metrics.append(metric)
    score_networks(metrics)
    metrics.sort(key=lambda m: (not m["is_scored"], -(m["infrastructure_score"] or 0),
                                m["network_name"]))
    for metric in metrics:
        for field in ("score_components", "infrastructure_score_unrounded", "state_counts",
                      "site_size_distribution", "power_distribution", "territories_covered",
                      "connector_types_supported", "is_scored"):
            del metric[field]
    db.execute("UPDATE import_runs SET leaderboard=%s WHERE id=%s", (Jsonb(metrics), run))


if __name__ == "__main__":
    from .load import DATABASE

    with psycopg.connect(DATABASE) as db:
        current = db.execute("""
            SELECT id, leaderboard IS NULL FROM import_runs ORDER BY (source='nlr') DESC, id DESC LIMIT 1
        """).fetchone()
        if current and current[1]:
            publish_scores(db, current[0])
