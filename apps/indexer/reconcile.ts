import { isValidDid, isValidRecordKey, isValidTid } from "@atproto/syntax";
import { collection } from "../../packages/lexicons/checkin.ts";
import { object, type Snapshot } from "./index.ts";

// The operator supplies the verified PDS origin. Never follow URLs from records.
export async function snapshot(
  origin: string,
  did: string,
  request = fetch,
): Promise<Snapshot> {
  if (
    !isValidDid(did) ||
    new URL(origin).protocol !== "https:" ||
    new URL(origin).origin !== origin
  )
    throw Error("Invalid target");
  const time = Date.now() * 1000;
  const signal = AbortSignal.timeout(30000);
  async function read(method: string, params: Record<string, string>) {
    const url = new URL("/xrpc/com.atproto." + method, origin);
    url.search = new URLSearchParams(params).toString();
    const response = await request(url, { signal, redirect: "error" });
    if (!response.ok || !response.body) throw Error("Repository unavailable");
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > 2_000_000) throw Error("Oversized page");
      chunks.push(Buffer.from(chunk));
    }
    const result: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (!object(result)) throw Error("Invalid page");
    return result;
  }
  const status = () => read("sync.getRepoStatus", { did });
  const before = await status();
  if (before.did !== did) throw Error("Wrong repository");
  if (before.active === false) return { did, time, active: false };
  const rev = before.rev;
  if (before.active !== true || !isValidTid(rev))
    throw Error("Missing revision");
  const records = new Map<string, unknown>();
  const prefix = `at://${did}/${collection}/`;
  let cursor = "";
  for (let page = 0; page < 10; page++) {
    const result = await read("repo.listRecords", {
      repo: did,
      collection,
      limit: "100",
      ...(cursor ? { cursor } : {}),
    });
    if (!Array.isArray(result.records) || result.records.length > 100)
      throw Error("Invalid records");
    for (const item of result.records) {
      if (
        !object(item) ||
        typeof item.uri !== "string" ||
        !item.uri.startsWith(prefix) ||
        !isValidRecordKey(item.uri.slice(prefix.length)) ||
        records.has(item.uri) ||
        !object(item.value)
      )
        throw Error("Invalid repository entry");
      records.set(item.uri, item.value);
    }
    if (result.cursor === undefined) {
      const after = await status();
      if (after.did !== did || after.active !== true || after.rev !== rev)
        throw Error("Repository changed");
      return { did, time, active: true, records, rev };
    }
    if (
      typeof result.cursor !== "string" ||
      !result.cursor ||
      result.cursor.length > 2048
    )
      throw Error("Invalid cursor");
    cursor = result.cursor;
  }
  throw Error("Repository exceeds page budget");
}
