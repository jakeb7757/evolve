// Explicit, read-only checks against the loopback staging gateway and public issuer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { NodeOAuthClient, requestLocalLock } from "@atproto/oauth-client-node";
import { providerTransport } from "../../apps/web/src/lib/server/oauth-limits.ts";

const port = Number(process.env.STAGE_PORT ?? 18080);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const base = "http://127.0.0.1:" + port;
async function get(path) {
  const response = await fetch(base + path, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 200);
  return response;
}

test("discover the Bluesky authorization server with the deployed client metadata", async (t) => {
  const clientMetadata = await (await get("/client-metadata.json")).json();
  assert.deepEqual(clientMetadata.redirect_uris, [base + "/oauth/callback"]);
  assert.equal(clientMetadata.scope, "atproto");
  assert.equal(clientMetadata.dpop_bound_access_tokens, true);
  const transport = providerTransport();
  t.after(() => transport.destroy());
  const forbid = () => {
    throw Error("Discovery must not access account state");
  };
  const store = { get: forbid, set: forbid, del: forbid };
  const client = new NodeOAuthClient({
    clientMetadata,
    fetch: transport,
    safeFetch: transport,
    requestLock: requestLocalLock,
    stateStore: store,
    sessionStore: store,
  });
  try {
    const issuer = "https://bsky.social";
    const metadata =
      await client.oauthResolver.getAuthorizationServerMetadata(issuer);
    assert.equal(metadata.issuer, issuer);
    assert.ok(metadata.dpop_signing_alg_values_supported.includes("ES256"));
    for (const endpoint of [
      metadata.authorization_endpoint,
      metadata.token_endpoint,
      metadata.pushed_authorization_request_endpoint,
    ])
      assert.equal(new URL(endpoint).protocol, "https:");
  } finally {
    await client[Symbol.asyncDispose]();
  }
});

test("reject unsolicited OAuth callbacks without caching or redirecting", async () => {
  const response = await fetch(
    base + "/oauth/callback?state=synthetic&code=invalid",
    {
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    },
  );
  assert.equal(response.status, 400);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("set-cookie"), null);
});

test("live EPA vehicle picker on mobile", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  page.setDefaultTimeout(10000);
  await page.goto(base + "/fit-report/");
  await page.waitForSelector("select[name=model_year]:enabled");
  assert.doesNotMatch(await page.locator("main").innerText(), /Demo vehicles/);
  await page.locator("[name=model_year]").selectOption("2025");
  await page.locator("[name=manufacturer]").selectOption("Tesla");
  const vehicles = page.locator("[name=vehicle_id] option");
  assert.ok((await vehicles.count()) > 1);
  await page.locator("[name=vehicle_id]").selectOption({ index: 1 });
  assert.match(await page.locator("[name=vehicle_id]").inputValue(), /^\d+$/);
});

for (const [city, bbox, width] of [
  ["Amarillo, TX", "-102.2,34.9,-101.4,35.6", 1366],
  ["Oklahoma City, OK", "-98,35,-97,36", 390],
]) {
  test(`NLR search and station navigation in ${city}`, async (t) => {
    const query = new URLSearchParams({ q: city });
    const start = performance.now();
    const bytes = await (
      await get("/api/stations?bbox=" + bbox + "&" + query)
    ).bytes();
    const elapsed = Math.round(performance.now() - start);
    const result = JSON.parse(new TextDecoder().decode(bytes));
    assert.equal(result.source, "nlr");
    assert.equal(result.truncated, false);
    assert.ok(result.features.length > 0);
    const date = result.features[0].properties.dataDate;
    const today = new Date().toISOString().slice(0, 10);
    const days = (Date.parse(today) - Date.parse(date)) / 86400000;
    assert.ok(days >= 0 && days <= 7, "Check the NLR catalog date");
    const ids = new Set(result.features.map((f) => f.id));
    assert.equal(ids.size, result.features.length);
    for (const { properties } of result.features) {
      assert.equal(properties.source, "nlr");
      assert.ok(properties.ports > 0);
      assert.equal(properties.dataDate, date);
    }
    t.diagnostic(
      `${date} · ${ids.size} stations · ${bytes.length} bytes · ${elapsed} ms`,
    );
    const browser = await chromium.launch({
      args: ["--enable-unsafe-swiftshader"],
    });
    t.after(() => browser.close());
    const phone = width < 600;
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: phone,
    });
    page.setDefaultTimeout(12000);
    // Keep automated map tests off public tile servers.
    await page.route("https://tile.openstreetmap.org/**", (route) =>
      route.abort(),
    );
    await page.goto(base + "/?" + query);
    await page.getByText("NLR", { exact: true }).waitFor();
    if (phone) await page.getByRole("button", { name: /List \([1-9]/ }).tap();
    const row = page.locator("aside button").first();
    if (phone) await row.tap();
    else await row.press("Enter");
    const link = page.getByText("Station page", { exact: true });
    await link.waitFor();
    const path = await link.getAttribute("href");
    assert.ok(ids.has(path.split("/").at(-1)));
    await link.click();
    await page.waitForURL(base + path);
    await page.getByText("My private reports").click();
    await page.getByLabel("Handle").waitFor();
  });
}
