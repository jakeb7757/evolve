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
  const errorResponse = await request(provider);
  await assert.rejects(errorResponse.text(), /too large/i);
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
  await assert.rejects((await request(provider)).text(), {
    name: "TimeoutError",
  });
});
