import assert from "node:assert/strict";
import test from "node:test";
import { sync } from "../apps/web/src/lib/server/checkins.ts";
import { preview } from "../packages/lexicons/checkin.ts";

const repo = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const record = preview(
  { source: "nlr", externalId: "42" },
  { outcome: "failed", wait: 17, notes: "private", observed: new Date() },
  false,
);
const item = {
  key: "abc",
  uri: "at://" + repo + "/test.evolve.checkin/abc",
  cid: "old",
  record,
  pending: "put",
};

test("only explicitly selected fields cross the boundary", () => {
  assert.deepEqual(record, {
    $type: "test.evolve.checkin",
    version: 1,
    source: "nlr",
    externalId: "42",
    outcome: "failed",
  });
  assert.throws(() => preview(record, { outcome: "other" }, false));
  assert.throws(() => preview(record, { outcome: "busy", wait: 1441 }, true));
});

test("unrecognized errors and edits by another client block both writes and removals", async () => {
  for (const pending of ["put", "delete"]) {
    for (const response of [
      Response.json({
        uri: item.uri,
        cid: "new",
        value: { ...record, outcome: "busy" },
      }),
      Response.json({ error: "Unauthorized" }, { status: 401 }),
      Response.json({ error: "unknown" }, { status: 404 }),
    ]) {
      let requests = 0;
      await assert.rejects(
        sync(
          async () => {
            requests++;
            return response;
          },
          repo,
          { ...item, pending },
        ),
      );
      assert.equal(requests, 1);
    }
  }
});
test("a failed conditional write remains retryable", async () => {
  let swap;
  await assert.rejects(
    sync(
      async (path, init) => {
        if (!init.body)
          return Response.json({
            uri: item.uri,
            cid: "old",
            value: { ...record, outcome: "success" },
          });
        swap = JSON.parse(init.body).swapRecord;
        return Response.json({ error: "InvalidSwap" }, { status: 400 });
      },
      repo,
      item,
    ),
    /Write failed/,
  );
  assert.equal(swap, "old");
});
