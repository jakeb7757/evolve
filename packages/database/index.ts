import { placeCenter } from "./places";
import { community } from "./community";
import type { RecordData } from "../lexicons/checkin";
import postgres from "postgres";
import { databaseUrl } from "./connection";

const db = postgres(databaseUrl, { max: 4, connect_timeout: 4 });
process.once("sveltekit:shutdown", () => void db.end({ timeout: 5 }));
export type Bounds = [number, number, number, number];

export type Station = {
  id: string;
  zip: string | null;
  distanceMiles: number | null;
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
  radius: number;
  hideDealers: boolean;
  network: string;
  connector: "ccs" | "chademo" | "j3400" | "mcs" | "";
  minPower: number | null;
};

async function searchOrigin(q: string) {
  let center = placeCenter(q);
  // A bare city may span states or be part of a station name (e.g. Plaza).
  if (q && !q.includes(",") && !/^\d{5}$/.test(q)) {
    const [row] = await db`SELECT array_agg(DISTINCT upper(state)) FILTER
       (WHERE lower(city)=lower(${q}) AND state IS NOT NULL) states,
       bool_or(strpos(lower(name), lower(${q})) > 0) named
       FROM station_snapshots JOIN ${currentRun} r ON run_id=r.id
       WHERE location IS NOT NULL`;
    if (row.states?.length === 1)
      center = placeCenter(q + ", " + row.states[0]);
    else if (row.named || row.states) return;
  }
  return center;
}

function geography(center: NonNullable<Origin>) {
  return db`ST_SetSRID(ST_MakePoint(${center.longitude}, ${center.latitude}),4326)::geography`;
}

type Origin = Awaited<ReturnType<typeof searchOrigin>>;

function matching(
  { q, network, connector, minPower, radius, hideDealers }: Filters,
  origin: Origin,
) {
  return db`
 ${hideDealers ? db`AND upper(replace(trim(facility_type), ' ', '_')) IS DISTINCT FROM 'CAR_DEALER'` : db``}
 ${network ? db`AND network = ${network}` : db``}
 ${connector ? db`AND ${db(connector)} > 0` : db``}
 ${minPower !== null ? db`AND power >= ${minPower}` : db``}
 ${
   origin
     ? db`AND ST_DWithin(location::geography, ${geography(origin)}, ${radius * 1609.344})`
     : /^\d{5}$/.test(q)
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

export async function searchOptions() {
  const rows =
    await db`SELECT network, bool_or(facility_type IS NOT NULL) AS classified FROM station_snapshots
 JOIN ${currentRun} r ON run_id=r.id WHERE location IS NOT NULL GROUP BY network ORDER BY network`;
  return {
    options: rows.map((row) => String(row.network)),
    hasFacilities: rows.some((row) => row.classified),
  };
}

export async function searchBounds(filters: Filters): Promise<Bounds | null> {
  const origin = await searchOrigin(filters.q);
  const [row] =
    await db`SELECT ST_XMin(box) w, ST_YMin(box) s, ST_XMax(box) e, ST_YMax(box) n
 FROM (SELECT ST_Extent(location) box FROM station_snapshots
 JOIN ${currentRun} r ON run_id=r.id WHERE location IS NOT NULL ${matching(filters, origin)}) matches`;
  if (row.w !== null) return [row.w, row.s, row.e, row.n];
  // Keep an empty search near the requested place.
  if (!origin) return null;
  const { longitude: x, latitude: y } = origin;
  const dy = filters.radius / 69;
  const dx = dy / Math.cos((y * Math.PI) / 180);
  return [x - dx, y - dy, x + dx, y + dy];
}

export async function stationsInBounds(
  [west, south, east, north]: Bounds,
  limit: number,
  filters?: Filters,
  stationId?: string,
) {
  const origin = filters && (await searchOrigin(filters.q));
  const rows = await db<(Station & { x: number; y: number })[]>`
 SELECT r.source, r.data_date::text AS "dataDate", stations.*
 FROM ${currentRun} r
 LEFT JOIN LATERAL (
   SELECT station_id AS id, ST_X(location) AS x, ST_Y(location) AS y,
          external_id AS "externalId", name, address, zip, network, ports,
          ccs, chademo, j3400, mcs, power,
          ${origin ? db`ST_Distance(location::geography, ${geography(origin)}) / 1609.344` : db`NULL::float8`} AS "distanceMiles"
   FROM station_snapshots JOIN source_ids USING (station_id)
   WHERE namespace=r.source AND run_id=r.id
     AND location && ST_MakeEnvelope(${west},${south},${east},${north},4326)
     ${filters ? matching(filters, origin) : db``}
     ${stationId ? db`AND station_id=${stationId}` : db``}
   ORDER BY "distanceMiles", station_id LIMIT ${limit + 1}
 ) stations ON true
 ORDER BY stations."distanceMiles", stations.id`;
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

export async function storeLogin(
  state: string,
  browser: string,
  payload: object,
) {
  await db`DELETE FROM login_states WHERE expires <= now()`;
  await db`INSERT INTO login_states VALUES (${state},${browser},${db.json(payload as postgres.JSONValue)},now()+interval '10 minutes')`;
}

export async function consumeLogin(state: string, browser: string) {
  const [row] =
    await db`DELETE FROM login_states WHERE state=${state} AND browser=${browser} AND expires>now() RETURNING payload`;
  return row?.payload;
}

export async function startSession(did: string, digest: string) {
  await db.begin(async (tx) => {
    await tx`DELETE FROM sessions WHERE expires <= now()`;
    await tx`INSERT INTO accounts VALUES (${did}) ON CONFLICT DO NOTHING`;
    await tx`INSERT INTO sessions VALUES (${digest},${did},now()+interval '7 days')`;
  });
}
export async function owner(digest: string): Promise<string | null> {
  const [row] =
    await db`SELECT did FROM sessions WHERE digest=${digest} AND expires>now()`;
  return row?.did ?? null;
}
export async function logout(digest: string) {
  await db`DELETE FROM sessions WHERE digest=${digest}`;
}

export type Observation = Pick<
  typeof import("./schema").reports.$inferInsert,
  | "observed"
  | "outcome"
  | "wait"
  | "peak"
  | "price"
  | "currency"
  | "unit"
  | "notes"
>;
export function privateReports(owner: string, station: string) {
  return db<
    ({ id: string } & Observation)[]
  >`SELECT id,observed,outcome,wait,peak,price,currency,unit,notes FROM private_reports WHERE owner=${owner} AND station=${station} ORDER BY observed DESC`;
}
export async function saveReport(
  owner: string,
  station: string,
  id: string,
  data: Observation,
) {
  if (!id) {
    await db`INSERT INTO private_reports ${db({ owner, station, ...data })}`;
    return true;
  }
  const result =
    await db`UPDATE private_reports SET ${db(data)} WHERE id=${id} AND owner=${owner} AND station=${station}`;
  return result.count === 1;
}
export async function deleteReport(owner: string, station: string, id: string) {
  const result =
    await db`DELETE FROM private_reports WHERE id=${id} AND owner=${owner} AND station=${station}`;
  return result.count === 1;
}

export type Checkin = {
  key: string;
  report: string | null;
  uri: string;
  cid: string | null;
  record: RecordData;
  pending: "put" | "delete" | null;
  revision: number;
};
export function checkins(owner: string, station: string) {
  return db<
    Checkin[]
  >`SELECT key,report,uri,cid,record,pending,revision FROM checkins WHERE owner=${owner} AND station=${station} ORDER BY key`;
}
export type Intent = Pick<
  Checkin,
  "report" | "record" | "revision" | "key" | "uri"
> & {
  owner: string;
  station: string;
  action: "put" | "delete";
};

// Commit the target before contacting the PDS. If the response or the final
// database commit is lost, a retry still has the same key and exact payload.
export async function publish(
  intent: Intent,
  sync: (item: Checkin) => Promise<string | null>,
) {
  const { owner, station, key, report, record, revision, uri, action } = intent;
  const payload = db.json(record);
  const changed =
    revision === -1
      ? await db`INSERT INTO checkins (key,owner,station,report,uri,record,pending)
 SELECT ${key},owner,station,id,${uri},${payload},'put' FROM private_reports
 WHERE id=${report} AND owner=${owner} AND station=${station} ON CONFLICT DO NOTHING`
      : await db`UPDATE checkins SET pending=${action},record=${payload},revision=revision+1
 WHERE owner=${owner} AND station=${station} AND key=${key} AND revision=${revision}`;
  if (!changed.count) throw Error("Stale check-in");
  await db.begin(async (tx) => {
    const [item] = await tx<
      Checkin[]
    >`SELECT * FROM checkins WHERE key=${key} AND revision=${revision + 1} AND pending IS NOT NULL FOR UPDATE`;
    if (!item) throw Error("Superseded");
    const cid = await sync(item);
    if (item.pending === "delete")
      await tx`DELETE FROM checkins WHERE key=${key}`;
    else {
      if (!cid) throw Error("Missing CID");
      await tx`UPDATE checkins SET cid=${cid},pending=NULL,revision=revision+1 WHERE key=${key}`;
    }
  });
}

export const recentReports = (station: string) => community(db, station);

type NetworkMetric = Record<string, string | number | null> & {
  network_name: string;
  site_count: number;
  dc_fast_port_count: number;
  infrastructure_score: number | null;
  infrastructure_grade: string;
  states_covered: number;
  power_data_coverage: number;
  minimum_scored_sites: number;
};
type Board = {
  source: string;
  snapshot_date: string;
  source_last_updated_at: string | null;
  leaderboard: NetworkMetric[] | null;
};
export async function leaderboard(): Promise<Board | null> {
  const [run] = await db<Board[]>`
    select r.source, r.data_date::text as snapshot_date,
      i.source_updated_at::text as source_last_updated_at, i.leaderboard
    from ${currentRun} r join import_runs i using(id)`;
  return run ?? null;
}

export function vehicleCatalog() {
  return db<
    {
      id: number;
      year: number;
      make: string;
      label: string;
      range: number | null;
      efficiency: string;
      demo: boolean;
    }[]
  >`
 SELECT epa_id AS id, model_year AS year, manufacturer AS make,
 model || CASE WHEN drivetrain='' THEN '' ELSE ' (' || drivetrain || ')' END AS label,
 epa_range_miles AS range, combined_kwh_per_100_miles::text AS efficiency, demo
 FROM vehicles WHERE is_active ORDER BY year DESC, manufacturer, model, drivetrain, epa_id`;
}

export async function chargingCoverage(place: string) {
  const zip = /^\d{5}(-?\d{4})?$/.test(place);
  const [result] = await db<
    { source: string; count: number; networks: string[] }[]
  >`
 WITH center AS (
 SELECT ST_Centroid(ST_Collect(location)) AS point
 FROM station_snapshots JOIN ${currentRun} r ON run_id=r.id
 WHERE ${zip ? db`left(zip,5)=${place.slice(0, 5)}` : db`(lower(city)=lower(${place}) OR lower(city || ', ' || state)=lower(${place}))`}
 HAVING count(distinct state)<=1
 )
 SELECT r.source, count(s.station_id)::int AS count,
 coalesce(array_agg(DISTINCT network ORDER BY network) FILTER (WHERE network<>''),'{}') AS networks
 FROM ${currentRun} r CROSS JOIN center
 LEFT JOIN station_snapshots s ON run_id=r.id AND power>=80
 AND ST_DWithin(location::geography,center.point::geography,40233.6)
 WHERE center.point IS NOT NULL GROUP BY r.source`;
  return result ?? null;
}

export async function ready() {
  const [row] = await db`
    SELECT EXISTS (SELECT FROM station_snapshots JOIN ${currentRun} r ON run_id=r.id WHERE location IS NOT NULL)
       AND EXISTS (SELECT FROM vehicles WHERE is_active) AS ok`;
  return row.ok === true;
}
