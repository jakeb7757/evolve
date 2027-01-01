import postgres from "postgres";
import { collection } from "../packages/lexicons/checkin.ts";
import { databaseUrl } from "../packages/database/connection.ts";

const db = postgres(databaseUrl, {
  max: 1,
  connect_timeout: 4,
  connection: { statement_timeout: 5000 },
});
try {
  const [ages] = await db`
    select
      extract(epoch from now() - (select max(imported_at) from import_runs where source='nlr'))::int as import_seconds,
      current_date - (select max(data_date) from import_runs where source='nlr') as catalog_days,
      extract(epoch from now() - (select max(last_synced_at) from vehicles))::int as vehicle_seconds,
      (extract(epoch from now()) - (select cursor from stream_progress where collection=${collection}) / 1000000.0)::int as cursor_seconds`;
  const limits = {
    import_seconds: 36 * 3600,
    catalog_days: 7,
    vehicle_seconds: 8 * 86400,
    cursor_seconds: 300,
  };
  const alerts = Object.keys(limits).filter(
    (k) => ages[k] === null || ages[k] < 0 || ages[k] > limits[k],
  );
  console.log(JSON.stringify({ ages, alerts }));
  if (alerts.length) process.exitCode = 1;
} catch {
  console.error("Monitoring query unavailable");
  process.exitCode = 2;
} finally {
  await db.end();
}
