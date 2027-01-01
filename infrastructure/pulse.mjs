// Local synthetic Jetstream account frames exercise the real checkpoint transaction.
import assert from "node:assert/strict";
import postgres from "postgres";
import { ingest, subscription } from "../apps/indexer/index.ts";
import { databaseUrl } from "../packages/database/connection.ts";

const url = new URL(databaseUrl);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "evolve_index");
const db = postgres(databaseUrl);
try {
  const start = Date.now();
  const endpoint = "wss://stream.invalid";
  if (process.argv.includes("--resume")) {
    const params = new URL(await subscription(db, endpoint)).searchParams;
    assert.ok(Number(params.get("cursor")) > 0);
  }
  const did = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
  for (let i = 0; i < 20; i++) {
    await ingest(db, {
      kind: "account",
      did,
      time_us: Date.now() * 1000,
      account: { did, active: true },
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  console.log("20 synthetic frames committed in", Date.now() - start, "ms");
} finally {
  await db.end();
}
