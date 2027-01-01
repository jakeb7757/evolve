// One-shot bootstrap for a dedicated staging cluster only.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import postgres from "postgres";

function password(name) {
  const value = readFileSync("/run/secrets/" + name, "utf8").trim();
  if (!/^[a-f0-9]{64}$/.test(value)) throw Error("Invalid staging secret");
  return value;
}
const url = (name) => `postgres://${name}:${password(name)}@db/evolve_stage`;
const db = postgres(url("postgres"), { max: 1, onnotice() {} });
try {
  async function login(name, membership) {
    const [existing] = await db`select 1 from pg_roles where rolname = ${name}`;
    if (!existing) {
      // Fixed role names and hex-only local secrets. Never print the SQL.
      await db.unsafe(
        `CREATE ROLE ${name} LOGIN PASSWORD '${password(name)}'${membership ? " IN ROLE " + membership : ""}`,
      );
    }
  }
  await db`create extension if not exists postgis`;
  await login("migrator");
  await db`grant create on database evolve_stage to migrator`;
  await db`grant create on schema public to migrator`;
  execFileSync("npm", ["run", "migrate"], {
    env: { ...process.env, EVOLVE_V2_DATABASE_URL: url("migrator") },
    stdio: "ignore",
  });
  const [installed] =
    await db`select 1 from pg_roles where rolname = 'evolve_web'`;
  if (!installed) await db.file("infrastructure/roles.sql");
  await login("web", "evolve_web");
  await login("importer", "evolve_import");
  await login("indexer", "evolve_index");
  await login("monitor", "evolve_monitor");
  console.log("Staging schema and logins ready");
} catch {
  console.error(
    "Staging bootstrap failed. Verify secrets, roles and migration history.",
  );
  process.exitCode = 1;
} finally {
  await db.end();
}
