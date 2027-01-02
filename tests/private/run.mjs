import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright";
import postgres from "postgres";
import { OAuthResolver, OAuthServerAgent } from "@atproto/oauth-client-node";

// Stub provider I/O only in this process. Run the actual SDK and built Kit handler.
const issuer = "https://provider.invalid";
const metadata = {
  issuer,
  authorization_endpoint: issuer + "/authorize",
  token_endpoint_auth_methods_supported: ["none"],
  dpop_signing_alg_values_supported: ["ES256"],
};
OAuthResolver.prototype.resolve = async (handle) => ({
  metadata,
  identityInfo: { handle },
});
OAuthResolver.prototype.getAuthorizationServerMetadata = async () => metadata;
const calls = [];
const alice =
  "did:plc:" +
  crypto
    .randomUUID()
    .replaceAll("-", "")
    .replace(/[0189]/g, "a")
    .slice(0, 24);
const bob = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
OAuthServerAgent.prototype.request = async function (action, params) {
  calls.push(action);
  if (action === "revocation") return;
  assert.equal(action, "token");
  return {
    sub: params.code === "bob" ? bob : alice,
    token_type: "DPoP",
    scope:
      params.code === "publish"
        ? "atproto repo:test.evolve.checkin"
        : "atproto",
    access_token: "synthetic",
  };
};
OAuthServerAgent.prototype.verifyIssuer = async () => "https://pds.invalid";
const dbUrl = new URL(process.env.EVOLVE_V2_DATABASE_URL);
assert.equal(dbUrl.hostname, "127.0.0.1");
assert.equal(dbUrl.pathname, "/evolve_v2");
const db = postgres(dbUrl.href);
const server = createServer().listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
process.env.ORIGIN = process.env.EVOLVE_AUTH_ORIGIN = base;
const { handler } = await import("../../apps/web/build/handler.js");
server.on("request", handler);
const browser = await chromium.launch();
async function run() {
  const endpoint = base + "/api/stations?bbox=-98,35,-97,36";
  const before = await (await fetch(endpoint)).text();
  const station = base + "/stations/" + JSON.parse(before).features[0].id;
  const url = station + "/reports";
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  page.setDefaultTimeout(4000);
  const other = await browser.newContext();
  const post = (ctx, action, form) =>
    ctx.request.post(url + "?/" + action, {
      form,
      headers: { origin: base, accept: "text/html" },
      maxRedirects: 0,
    });
  async function login(ctx, name) {
    const res = await post(ctx, "login", { handle: name + ".test" });
    assert.equal(res.status(), 303);
    const params = new URL(res.headers().location).searchParams;
    assert.equal(params.get("scope"), "atproto");
    const callback =
      base +
      "/oauth/callback?" +
      new URLSearchParams({
        iss: issuer,
        state: params.get("state"),
        code: name,
      });
    const get = (c, u) => c.request.get(u, { maxRedirects: 0 });
    assert.equal(
      (await get(ctx, callback.replace("state=", "state=x"))).status(),
      400,
    );
    if (name === "alice")
      assert.equal((await get(other, callback)).status(), 400);
    assert.equal((await get(ctx, callback)).status(), 303);
    assert.equal((await get(ctx, callback)).status(), 400);
  }
  const ctx = page.context();
  await page.goto(station);
  await page.getByText("My private reports").tap();
  await page.getByLabel("Handle").waitFor();
  if (process.env.EVOLVE_TEST_CHECKINS !== "1") {
    // Denied consent and an unexpected issuer must consume the pending
    // state without contacting the token endpoint or creating a session.
    for (const denial of [
      { iss: issuer, error: "access_denied" },
      { iss: "https://wrong.invalid", code: "alice" },
    ]) {
      const start = await post(ctx, "login", { handle: "alice.test" });
      assert.equal(start.status(), 303);
      const state = new URL(start.headers().location).searchParams.get("state");
      assert.ok(state);
      const count = calls.length;
      for (const params of [denial, { iss: issuer, code: "alice" }]) {
        const response = await ctx.request.get(
          base + "/oauth/callback?" + new URLSearchParams({ ...params, state }),
          { maxRedirects: 0 },
        );
        assert.equal(response.status(), 400);
        assert.equal(response.headers()["cache-control"], "no-store");
      }
      assert.equal(calls.length, count);
      assert.equal((await post(ctx, "save", {})).status(), 401);
    }
  }
  await login(ctx, "alice");
  if (process.env.EVOLVE_TEST_CHECKINS === "1") {
    const { checkSharing } = await import("./sharing.mjs");
    return checkSharing({ page, ctx, post, db, alice, url, base, issuer });
  }
  await login(other, "bob");
  const result = await page.goto(url);
  assert.match(result.headers()["cache-control"], /no-store/);
  const data = {
    account: alice,
    observed: "2026-01-01T12:00",
    outcome: "success",
    notes: "Synthetic test note",
  };
  for (const invalid of [
    { outcome: "maybe" },
    { wait: "-1" },
    { peak: "NaN" },
    { price: "2" },
    { observed: "2026-02-31T00:00" },
    { notes: "a".repeat(1001) },
  ]) {
    assert.equal(
      (await post(ctx, "save", { ...data, ...invalid })).status(),
      400,
    );
  }
  const count = calls.length;
  await page.locator("[name=observed]").fill(data.observed);
  await page.locator("[name=outcome]").selectOption("success");
  for (const [name, value] of Object.entries({
    wait: "0",
    peak: "135",
    price: "0.39",
    currency: "USD",
    notes: data.notes,
  }))
    await page.locator("[name=" + name + "]").fill(value);
  await page.locator("[name=unit]").selectOption("kWh");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  if (process.env.REPORT_SCREENSHOTS)
    await page.screenshot({ path: "docs/v2/report-390.png", fullPage: true });
  await page.getByText("Save private report").tap();
  await page.getByText("Edit report").waitFor();
  const id = await page.locator("details input[name=id]").first().inputValue();
  assert.equal(calls.length, count);
  assert.equal(await (await fetch(endpoint)).text(), before);
  for (const link of [station, url, endpoint])
    assert.ok(!(await (await fetch(link)).text()).includes(data.notes));
  assert.ok(
    !(await (await other.request.get(url)).text()).includes(data.notes),
  );
  assert.equal((await post(other, "save", data)).status(), 409);
  for (const action of ["save", "remove"])
    assert.equal(
      (await post(other, action, { ...data, account: bob, id })).status(),
      404,
    );
  await page.getByText("Sign out").tap();
  await page.getByLabel("Handle").waitFor();
  assert.equal((await post(ctx, "save", data)).status(), 401);
  await login(ctx, "renamed");
  await page.goto(url);
  await page.getByText(data.notes, { exact: true }).first().waitFor();
  assert.equal(
    (await post(ctx, "save", { ...data, id, outcome: "busy" })).status(),
    303,
  );
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.reload();
  await page.locator("h3").getByText("Busy").waitFor();
  if (process.env.REPORT_SCREENSHOTS)
    await page.screenshot({ path: "docs/v2/report-1366.png", fullPage: true });
  await page.getByText("Delete report").click();
  await page.getByText("Permanently delete").click();
  await page.getByText("History at this station (0)").waitFor();
  await db`UPDATE sessions SET expires=now() WHERE did=${bob}`;
  assert.equal((await post(other, "save", data)).status(), 401);
  // Five sign-in starts above leave one request before throttling.
  assert.equal((await post(ctx, "login", { handle: "invalid" })).status(), 400);
  const blocked = await post(other, "login", { handle: "bob.test" });
  assert.equal(blocked.status(), 429);
  assert.ok(Number(blocked.headers()["retry-after"]) > 0);
  // Fourteen callbacks above include denied consent and replay attempts.
  for (let i = 0; i < 7; i++) {
    const response = await ctx.request.get(base + "/oauth/callback", {
      headers: { "x-forwarded-for": "192.0.2." + i },
    });
    assert.equal(response.status(), i === 6 ? 429 : 400);
  }
  assert.equal((await ctx.request.get(station)).status(), 200);
  console.log("Private report checks passed");
}
try {
  await run();
} finally {
  await browser.close();
  server.close();
  await db.end();
}

// The adapter keeps its own PostgreSQL pool open after the HTTP server closes.
process.exit(0);
