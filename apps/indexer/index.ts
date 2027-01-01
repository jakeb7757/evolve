import { isValidDid, isValidRecordKey, isValidTid } from "@atproto/syntax";
import type postgres from "postgres";
import { collection, preview } from "../../packages/lexicons/checkin.ts";

type Sql = postgres.Sql;
type Tx = postgres.TransactionSql;
export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function clean(input: unknown) {
  if (
    !object(input) ||
    input.$type !== collection ||
    input.version !== 1 ||
    typeof input.source !== "string" ||
    typeof input.externalId !== "string" ||
    /[\u0000-\u001f\ud800-\udfff]/u.test(input.externalId) ||
    typeof input.outcome !== "string" ||
    (input.waitMinutes !== undefined && typeof input.waitMinutes !== "number")
  )
    return null;
  try {
    const { source, externalId, outcome, waitMinutes: wait } = input;
    return preview({ source, externalId }, { outcome, wait }, true);
  } catch {
    return null;
  }
}

// Keep a revision even when a deletion or invalid replacement removes the payload.
async function write(
  tx: Tx,
  did: string,
  uri: string,
  rev: string,
  value: unknown,
  createdUs: number | null | undefined,
) {
  const record = clean(value);
  await tx`insert into public_records(uri,did,rev,record,created_us)
 values(${uri},${did},${rev},${record ? tx.json(record) : null},${createdUs ?? null})
 on conflict(uri) do update set rev=excluded.rev,record=excluded.record,
 created_us=case when ${createdUs === undefined} then public_records.created_us else excluded.created_us end
 where public_records.rev collate "C" < excluded.rev`;
}
async function status(tx: Tx, did: string, active: boolean, time: number) {
  await tx`insert into public_repos(did,active,status_time) values(${did},${active},${time})
 on conflict(did) do update set active=excluded.active,status_time=excluded.status_time
 where public_repos.status_time < excluded.status_time`;
}
async function lockRepo(tx: Tx, did: string) {
  await tx`select pg_advisory_xact_lock(6,hashtext(${did}))`;
}
export async function ingest(db: Sql, event: unknown) {
  if (!object(event)) return;
  const { did, time_us: time, kind, commit, account } = event;
  if (
    !isValidDid(did) ||
    typeof time !== "number" ||
    !Number.isSafeInteger(time) ||
    time <= 0
  )
    return;
  await db.begin(async (tx) => {
    if (
      kind === "account" &&
      object(account) &&
      account.did === did &&
      typeof account.active === "boolean"
    ) {
      await lockRepo(tx, did);
      await status(tx, did, account.active, time);
    } else if (
      kind === "commit" &&
      object(commit) &&
      commit.collection === collection
    ) {
      const { rev, rkey, operation, record } = commit;
      if (
        isValidTid(rev) &&
        isValidRecordKey(rkey) &&
        (operation === "create" ||
          operation === "update" ||
          operation === "delete")
      ) {
        await lockRepo(tx, did);
        const [repo] =
          await tx`select snapshot_rev from public_repos where did=${did}`;
        if (!repo?.snapshot_rev || rev > repo.snapshot_rev)
          await write(
            tx,
            did,
            `at://${did}/${collection}/${rkey}`,
            rev,
            operation === "delete" ? null : record,
            operation === "create"
              ? time
              : operation === "delete"
                ? null
                : undefined,
          );
      }
    }
    await tx`insert into stream_progress(collection,cursor) values(${collection},${time})
 on conflict(collection) do update set cursor=greatest(stream_progress.cursor,excluded.cursor)`;
  });
}

export async function subscription(db: Sql, endpoint: string) {
  const url = new URL(endpoint);
  url.searchParams.set("wantedCollections", collection);
  const [row] =
    await db`select cursor from stream_progress where collection=${collection}`;
  if (row)
    url.searchParams.set(
      "cursor",
      String(Math.max(0, Number(row.cursor) - 5_000_000)),
    );
  return url;
}

export type Snapshot = { did: string; time: number } & (
  | { active: false }
  | { active: true; rev: string; records: Map<string, unknown> }
);
export async function applySnapshot(db: Sql, snapshot: Snapshot) {
  const { did, time, active } = snapshot;
  await db.begin(async (tx) => {
    await lockRepo(tx, did);
    await status(tx, did, active, time);
    if (!active) return;
    const { rev, records } = snapshot;
    const changed =
      await tx`update public_repos set snapshot_rev=${rev} where did=${did}
 and (snapshot_rev is null or snapshot_rev collate "C" <= ${rev}) returning did`;
    if (!changed.length) return;
    // The snapshot supersedes older tombstones, including keys absent from the PDS.
    const previous =
      await tx`delete from public_records where did=${did} and rev collate "C" <= ${rev} returning uri, created_us`;
    // Snapshot time tells us nothing about when an unseen check-in was posted.
    const created = new Map(previous.map((row) => [row.uri, row.created_us]));
    for (const [uri, value] of records)
      await write(tx, did, uri, rev, value, created.get(uri) ?? null);
  });
}

export { visible } from "../../packages/database/community.ts";

export async function moderate(
  db: Sql,
  action: string,
  uri: string,
  reporter?: string,
) {
  if (action === "unhide")
    return db`delete from hidden_records where uri=${uri}`;
  if (action === "hide")
    return db`insert into hidden_records select uri from public_records where uri=${uri} on conflict do nothing`;
  if (action !== "flag" || !isValidDid(reporter)) throw Error("Invalid flag");
  return db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(7,hashtext(${reporter}))`;
    return tx`insert into record_flags(uri,reporter)
 select uri,${reporter} from public_records where uri=${uri} and record is not null
 and (select count(*) from record_flags where reporter=${reporter} and created>now()-interval '1 hour')<5
 on conflict do nothing`;
  });
}
