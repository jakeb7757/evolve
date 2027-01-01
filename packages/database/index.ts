import postgres from "postgres";
import { databaseUrl } from "./connection";

const db = postgres(databaseUrl, { max: 4, connect_timeout: 4 });
export type Bounds = [number, number, number, number];

export type Station = {
  id: string;
  zip: string | null;
  externalId: string;
  name: string | null;
  network: string;
  address: string | null;
  ports: number;
  power: number | null;
  ccs: number;
  chademo: number;
  j3400: number;
  mcs: number;
  source: string;
  dataDate: string;
};

const currentRun = db`(
 SELECT id, source, data_date FROM import_runs
 ORDER BY (source='nlr') DESC, id DESC LIMIT 1
)`;

export type Filters = {
  q: string;
  network: string;
  connector: "ccs" | "chademo" | "j3400" | "mcs" | "";
  minPower: number | null;
};

function matching({ q, network, connector, minPower }: Filters) {
  return db`
 ${network ? db`AND network = ${network}` : db``}
 ${connector ? db`AND ${db(connector)} > 0` : db``}
 ${minPower !== null ? db`AND power >= ${minPower}` : db``}
 ${
   /^\d{5}$/.test(q)
     ? db`AND left(zip,5)=${q}`
     : q
       ? db`AND (
 strpos(lower(name), lower(${q})) > 0 OR
 lower(city) = lower(${q}) OR
 lower(city || ', ' || state) = lower(${q})
 )`
       : db``
 }`;
}

export async function networks() {
  const rows = await db`SELECT DISTINCT network FROM station_snapshots
 JOIN ${currentRun} r ON run_id=r.id WHERE location IS NOT NULL ORDER BY network`;
  return rows.map((row) => String(row.network));
}

export async function searchBounds(filters: Filters): Promise<Bounds | null> {
  const [row] =
    await db`SELECT ST_XMin(box) w, ST_YMin(box) s, ST_XMax(box) e, ST_YMax(box) n
 FROM (SELECT ST_Extent(location) box FROM station_snapshots
 JOIN ${currentRun} r ON run_id=r.id WHERE location IS NOT NULL ${matching(filters)}) matches`;
  return row.w === null ? null : [row.w, row.s, row.e, row.n];
}

export async function stationsInBounds(
  [west, south, east, north]: Bounds,
  limit: number,
  filters?: Filters,
  stationId?: string,
) {
  const rows = await db<(Station & { x: number; y: number })[]>`
 SELECT r.source, r.data_date::text AS "dataDate", stations.*
 FROM ${currentRun} r
 LEFT JOIN LATERAL (
   SELECT station_id AS id, ST_X(location) AS x, ST_Y(location) AS y,
          external_id AS "externalId", name, address, zip, network, ports,
          ccs, chademo, j3400, mcs, power
   FROM station_snapshots JOIN source_ids USING (station_id)
   WHERE namespace=r.source AND run_id=r.id
     AND location && ST_MakeEnvelope(${west},${south},${east},${north},4326)
     ${filters ? matching(filters) : db``}
     ${stationId ? db`AND station_id=${stationId}` : db``}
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
