import type { Sql } from "postgres";

// Resolve at read time so later imports can make unknown stations visible.
function atStation(db: Sql, station: string) {
  return db`from public_records r
 join source_ids s on s.namespace=r.record->>'source' and s.external_id=r.record->>'externalId'
 left join public_repos p using(did)
 left join hidden_records h using(uri)
 where s.station_id=${station} and p.active is not false and h.uri is null`;
}

export function visible(db: Sql, station: string) {
  return db`select r.uri,r.record ${atStation(db, station)} order by r.uri`;
}

type Recent = { outcome: string; wait: number | null; days: number };
type Summary = {
  reports: number;
  attempts: number;
  successes: number;
  recent: Recent[];
};

export async function community(db: Sql, station: string, now = Date.now()) {
  const end = now * 1000;
  const day = 86_400_000_000;
  const [summary] = await db<Summary[]>`
    with posts as (
      select uri, created_us, record->>'outcome' as outcome, record->'waitMinutes' as wait
      ${atStation(db, station)}
      and created_us between ${end - 30 * day} and ${end}
    )
    select count(*)::int as reports,
      count(*) filter (where outcome in ('success','failed'))::int as attempts,
      count(*) filter (where outcome='success')::int as successes,
      coalesce((select json_agg(latest) from (
        select outcome, wait, (${end}::bigint - created_us) / ${day}::bigint as days
        from posts order by created_us desc, uri limit 5
      ) latest), '[]') as recent
    from posts`;
  return {
    ...summary,
    rate: summary.attempts
      ? Math.round((1000 * summary.successes) / summary.attempts) / 10
      : null,
  };
}
