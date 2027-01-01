import { leaderboard } from "@evolve/database";
import { error } from "@sveltejs/kit";

const columns = [
  "snapshot_date",
  "network_key",
  "network_name",
  "site_count",
  "dc_fast_port_count",
  "average_ports_per_site",
  "median_ports_per_site",
  "large_site_percentage",
  "states_covered",
  "state_coverage_percentage",
  "high_power_site_percentage",
  "ultra_high_power_site_percentage",
  "power_data_coverage",
  "ccs_connector_count",
  "j3400_connector_count",
  "chademo_connector_count",
  "mcs_connector_count",
  "infrastructure_score",
  "infrastructure_grade",
  "scoring_version",
  "source_last_updated_at",
  "source_network_last_import_date",
];

function escapeCell(value: unknown) {
  const text = String(value ?? "");
  return /[,"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export async function GET() {
  const board = await leaderboard();
  if (!board?.leaderboard?.length) error(404, "No network snapshot");
  const rows = board.leaderboard.map((metric) => {
    const row: Record<string, unknown> = {
      ...metric,
      snapshot_date: board.snapshot_date,
      source_last_updated_at: board.source_last_updated_at,
    };
    return columns.map((key) => escapeCell(row[key])).join(",");
  });
  return new Response([columns.join(","), ...rows, ""].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="evolve-${board.source}-networks-${board.snapshot_date}.csv"`,
    },
  });
}
