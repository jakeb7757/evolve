import { isDeepStrictEqual } from "node:util";
import type { Checkin } from "@evolve/database";
import { collection } from "../../../../../packages/lexicons/checkin.ts";

export const enabled = process.env.EVOLVE_TEST_CHECKINS === "1";
export const scope = enabled ? "atproto repo:" + collection : "atproto";

type Send = (path: `/${string}`, init?: RequestInit) => Promise<Response>;
export async function sync(send: Send, repo: string, item: Checkin) {
  const target = { repo, collection, rkey: item.key };
  const path = "/xrpc/com.atproto.repo.";
  const response = await send(
    `${path}getRecord?${new URLSearchParams(target)}`,
    { redirect: "error" },
  );
  const remote = await response.json();
  const missing =
    (response.status === 400 || response.status === 404) &&
    remote.error === "RecordNotFound";
  if (
    !missing &&
    (!response.ok ||
      remote.uri !== item.uri ||
      typeof remote.cid !== "string" ||
      !remote.cid)
  )
    throw Error("Read failed");
  const matches = !missing && isDeepStrictEqual(remote.value, item.record);
  if (item.pending === "delete" && missing) return null;
  if (item.pending === "put" && matches) return remote.cid as string;
  // A previous write may have succeeded without returning a response.
  // Never replace an unrelated revision from another client.
  if (!missing && !matches && remote.cid !== item.cid)
    throw Error("Remote conflict");
  const remove = item.pending === "delete";
  const result = await send(`${path}${remove ? "deleteRecord" : "putRecord"}`, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...target,
      swapRecord: missing ? null : remote.cid,
      ...(remove ? {} : { record: item.record }),
    }),
  });
  if (!result.ok) throw Error("Write failed");
  if (remove) return null;
  const saved = await result.json();
  if (saved.uri !== item.uri || typeof saved.cid !== "string" || !saved.cid)
    throw Error("Invalid response");
  return saved.cid as string;
}
