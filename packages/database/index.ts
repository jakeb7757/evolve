import postgres from "postgres";
import { databaseUrl } from "./connection";

const db = postgres(databaseUrl, { max: 4, connect_timeout: 4 });
export type Bounds = [number, number, number, number];

export async function stationsInBounds(
  [west, south, east, north]: Bounds,
  limit: number,
) {
  const rows = await db`
 SELECT r.source, r.data_date::text AS "dataDate", stations.*
 FROM (
   SELECT id, source, data_date FROM import_runs
   ORDER BY (source='nlr') DESC, id DESC LIMIT 1
 ) r
 LEFT JOIN LATERAL (
   SELECT station_id AS id, ST_X(location) AS x, ST_Y(location) AS y,
          external_id AS "externalId", name, address, network, ports,
          ccs, chademo, j3400, mcs, power
   FROM station_snapshots JOIN source_ids USING (station_id)
   WHERE namespace=r.source AND run_id=r.id
     AND location && ST_MakeEnvelope(${west},${south},${east},${north},4326)
   ORDER BY station_id LIMIT ${limit + 1}
 ) stations ON true
 ORDER BY stations.id`;
  return {
    source: rows[0]?.source ?? null,
    type: "FeatureCollection",
    truncated: rows.length > limit,
    features: rows
      .filter((row) => row.id)
      .slice(0, limit)
      .map(({ id, x, y, ...properties }) => ({
        type: "Feature",
        id,
        geometry: { type: "Point", coordinates: [x, y] },
        properties,
      })),
  };
}
