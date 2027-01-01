import assert from "node:assert/strict";
import test from "node:test";
import postgres from "postgres";
import { databaseUrl } from "../packages/database/connection.ts";
import { collection } from "../packages/lexicons/checkin.ts";
import {
  applySnapshot,
  ingest,
  moderate,
  subscription,
  visible,
} from "../apps/indexer/index.ts";
import { consume } from "../apps/indexer/stream.ts";
import { snapshot } from "../apps/indexer/reconcile.ts";

const did = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const other = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
const record = {
  $type: collection,
  version: 1,
  source: "fixture",
  externalId: "1001",
  outcome: "success",
};
const uri = (key, author = did) => `at://${author}/${collection}/${key}`;
const rev = (n) => "3aaaaaaaaaaa" + "234567abcdefghijklmnopqrstuvwxyz"[n - 2];
function event(n, rkey, value = record, author = did, operation = "create") {
  return {
    did: author,
    time_us: n * 1000000,
    kind: "commit",
    commit: { collection, operation, rev: rev(n), rkey, record: value },
  };
}
const account = (n, active) => ({
  did,
  time_us: n * 1000000,
  kind: "account",
  account: { did, active },
});
const stream = [
  event(2, "one"),
  event(3, "external", { ...record, notes: "drop" }, other),
  event(4, "bad", { ...record, waitMinutes: -1 }),
  event(5, "missing", { ...record, externalId: "unknown" }),
  event(6, "one", { ...record, outcome: "busy" }, did, "update"),
  event(7, "gone"),
  event(8, "gone", record, did, "delete"),
  event(7, "gone"),
  event(2, "one"),
];

const origin = "https://pds.invalid";
const status = { did, active: true, rev: rev(10) };
function mock(...responses) {
  return async (url) => {
    const response = responses.shift();
    assert.ok(response);
    if (response.cursor)
      assert.equal(url.searchParams.get("collection"), collection);
    return Response.json(response);
  };
}

test("reject incomplete, inconsistent and oversized repository snapshots", async () => {
  for (const pages of [
    [{ records: [] }, { ...status, rev: rev(11) }],
    [{ records: [{ uri: uri("one", other), value: record }] }],
    [{ records: [], cursor: "next" }, { error: true }],
    Array(10).fill({ records: [], cursor: "next" }),
  ])
    await assert.rejects(snapshot(origin, did, mock(status, ...pages)));
});

test("replay, interruption, moderation and authoritative repair", async (t) => {
  assert.equal(new URL(databaseUrl).hostname, "127.0.0.1");
  const db = postgres(databaseUrl, { max: 1, max_lifetime: null });
  t.after(() => db.end());
  for (const table of [
    "public_records",
    "public_repos",
    "stream_progress",
    "hidden_records",
    "record_flags",
    "checkins",
  ])
    await db`create temporary table ${db(table)} (like public.${db(table)} including all)`;
  const [{ station_id: id }] =
    await db`select station_id from source_ids where namespace='fixture' and external_id='1001'`;
  await db`insert into checkins(owner,station,uri,record) values(${did},${id},${uri("one")},${db.json(record)})`;
  const read = () => visible(db, id).then((rows) => Array.from(rows));
  const endpoint = "wss://jetstream.invalid/subscribe";
  const cursor = async () =>
    (await subscription(db, endpoint)).searchParams.get("cursor");
  let frames = [];
  class FakeSocket {
    constructor(url) {
      assert.equal(url.searchParams.get("wantedCollections"), collection);
      queueMicrotask(() => {
        for (const data of frames) this.onmessage({ data });
        this.onclose();
      });
    }
    close() {}
  }
  async function replay(events) {
    frames = ["bad JSON", ...events.map((e) => JSON.stringify(e))];
    await consume(db, endpoint, FakeSocket);
  }
  await replay(stream);
  const clean = await read();
  assert.deepEqual(clean, [
    { uri: uri("one"), record: { ...record, outcome: "busy" } },
    { uri: uri("external", other), record },
  ]);
  await replay(stream);
  assert.deepEqual(await read(), clean);
  await moderate(db, "hide", uri("one"));
  await db`truncate pg_temp.public_records,pg_temp.public_repos,pg_temp.stream_progress`;
  await db`alter table pg_temp.stream_progress add constraint interrupt check(cursor<7000000)`;
  await assert.rejects(replay(stream), { code: "23514" });
  assert.equal(await cursor(), "1000000");
  assert.equal(
    (await db`select * from public_records where uri=${uri("gone")}`).length,
    0,
  );
  await db`alter table pg_temp.stream_progress drop constraint interrupt`;
  await replay(stream.filter((e) => e.time_us >= 1000000));
  assert.equal(await cursor(), "3000000");
  assert.deepEqual(await read(), clean.slice(1));
  await moderate(db, "unhide", uri("one"));
  assert.deepEqual(await read(), clean);
  await replay([account(10, false), account(9, true)]);
  assert.deepEqual(await read(), clean.slice(1));
  await ingest(db, account(11, true));
  assert.deepEqual(await read(), clean);
  await ingest(db, event(7, "one", { ...record, version: 2 }, did, "update"));
  assert.deepEqual(await read(), clean.slice(1));
  const repaired = await snapshot(
    origin,
    did,
    mock(
      status,
      { records: [], cursor: "next" },
      {
        records: Array.from({ length: 6 }, (_, i) => ({
          uri: uri("new" + i),
          value: record,
        })),
      },
      status,
    ),
  );
  await ingest(db, event(12, "later"));
  await applySnapshot(db, repaired);
  await replay(stream);
  assert.equal((await read()).length, 8);
  assert.ok((await read()).some((r) => r.uri === uri("later")));
  for (let i = 0; i < 6; i++) await moderate(db, "flag", uri("new" + i), other);
  await moderate(db, "flag", uri("new0"), other);
  assert.equal((await db`select * from record_flags`).length, 5);
  await applySnapshot(db, {
    ...(await snapshot(origin, did, mock({ did, active: false }))),
    time: repaired.time + 1,
  });
  assert.deepEqual(await read(), clean.slice(1));
});
