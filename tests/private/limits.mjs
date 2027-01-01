import assert from "node:assert/strict";
import { test } from "node:test";
import {
  minuteBudget,
  providerTransport,
} from "../../apps/web/src/lib/server/oauth-limits.ts";

const provider = "https://provider.invalid";
test("rate limits isolate clients, cap total work and recover at one minute", () => {
  const delay = minuteBudget(2, 3);
  assert.equal(delay("first", 0), 0);
  assert.equal(delay("first", 1), 0);
  assert.equal(delay("first", 2), 60);
  assert.equal(delay("second", 3), 0);
  assert.equal(delay("third", 59999), 1);
  assert.equal(delay("first", 60000), 0);
  assert.equal(delay("third", 60000), 0);
});

test("provider transport enforces declared and streamed byte limits", async (t) => {
  const limit = 65536;
  const responses = [
    new Response(new Uint8Array(limit)),
    new Response("{}", { headers: { "content-length": String(limit + 1) } }),
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(limit));
          controller.enqueue(new Uint8Array(1));
          controller.close();
        },
      }),
      { status: 400 },
    ),
  ];
  const request = providerTransport(async () => responses.shift());
  t.after(() => request.destroy());
  assert.equal(
    (await (await request(provider)).arrayBuffer()).byteLength,
    limit,
  );
  await assert.rejects(request(provider), /too large/i);
  await assert.rejects(request(provider), /too large/i);
});

test("stalled provider body is aborted and HTTP destinations are rejected", async (t) => {
  const request = providerTransport(async (input, init) => {
    return new Response(
      new ReadableStream({
        start(controller) {
          const signal = init.signal ?? input.signal;
          signal.addEventListener("abort", () =>
            controller.error(signal.reason),
          );
        },
      }),
    );
  }, 40);
  t.after(() => request.destroy());
  await assert.rejects(request("http://provider.invalid"));
  // The SDK unrefs its deadline timer when the transport has no real socket.
  const keepAlive = setTimeout(() => {}, 1000);
  t.after(() => clearTimeout(keepAlive));
  await assert.rejects(request(provider), {
    name: "TimeoutError",
  });
});

test("provider JSON limits apply before SDK reads, including error bodies", async (t) => {
  const full = Array(128).fill("scope");
  const groups = [...Array(7).fill(full), full.slice(0, 120)];
  const nested = (depth) => "[".repeat(depth) + "0" + "]".repeat(depth);
  const responses = [
    new Response(JSON.stringify({ scopes: [...full, "extra"] }), {
      status: 400,
    }),
    Response.json([...groups.slice(0, 7), full.slice(0, 121)]),
    new Response(nested(17)),
    new Response('{"private-value":'),
    Response.json(groups),
    new Response(nested(16)),
    new Response("did:plc:example"),
    Response.json(
      { error: "use_dpop_nonce" },
      {
        status: 401,
        headers: { "DPoP-Nonce": "example" },
      },
    ),
    new Response(null, { status: 204 }),
  ];
  const request = providerTransport(async () => responses.shift());
  t.after(() => request.destroy());
  await assert.rejects(request(provider), /too complex/);
  await assert.rejects(request(provider), /too complex/);
  await assert.rejects(request(provider), /too deep/);
  await assert.rejects(request(provider), { message: "Invalid provider JSON" });
  assert.deepEqual(await (await request(provider)).json(), groups);
  assert.equal(await (await request(provider)).text(), nested(16));
  assert.equal(await (await request(provider)).text(), "did:plc:example");
  const retry = await request(provider);
  assert.equal(retry.status, 401);
  assert.equal(retry.headers.get("DPoP-Nonce"), "example");
  assert.deepEqual(await retry.json(), { error: "use_dpop_nonce" });
  assert.equal((await request(provider)).status, 204);
});

test("provider workload is bounded until bodies finish and recovers after errors", async (t) => {
  const streams = [];
  const request = providerTransport(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            streams.push(controller);
          },
        }),
      ),
  );
  t.after(() => request.destroy());
  const pending = Array.from({ length: 16 }, () => request(provider));
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(request(provider), /limit reached/);
  assert.equal(streams.length, 16);
  for (const stream of streams) stream.error(new Error("disconnected"));
  for (const result of await Promise.allSettled(pending))
    assert.equal(result.status, "rejected");
  const next = request(provider);
  await new Promise((resolve) => setImmediate(resolve));
  streams.at(-1).close();
  assert.equal((await next).status, 200);
});
