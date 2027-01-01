import postgres from "postgres";
import { databaseUrl } from "./connection";

const db = postgres(databaseUrl, { max: 4, connect_timeout: 4 });
export type Bounds = [number, number, number, number];

export async function stationsInBounds(
  [west, south, east, north]: Bounds,
  limit: number,
) {
  const rows = await db`
 SELECT station_id as id, ST_X(location) as x, ST_Y(location) as y,
 namespace as source, external_id as "externalId", data_date::text as "dataDate",
 name, address, network, ports, ccs, chademo, j3400, mcs, power
 FROM station_snapshots s
 JOIN source_ids USING (station_id)
 JOIN import_runs r ON r.id=s.run_id
 WHERE namespace='fixture' AND run_id=(SELECT MAX(id) FROM import_runs)
 AND location && ST_MakeEnvelope(${west},${south},${east},${north},4326)
 ORDER BY station_id LIMIT ${limit + 1}`;
  return {
    type: "FeatureCollection",
    truncated: rows.length > limit,
    features: rows.slice(0, limit).map(({ id, x, y, ...properties }) => ({
      type: "Feature",
      id,
      geometry: { type: "Point", coordinates: [x, y] },
      properties,
    })),
  };
}
