import assert from "node:assert/strict";
import { OAuthSession } from "@atproto/oauth-client-node";

export async function checkSharing({
  page,
  ctx,
  post,
  db,
  alice,
  url,
  base,
  issuer,
}) {
  let remote,
    writes = 0;
  const collection = "test.evolve.checkin";
  OAuthSession.prototype.fetchHandler = async (path, init) => {
    if (path.startsWith("/xrpc/com.atproto.repo.getRecord?")) {
      return remote
        ? Response.json(remote)
        : Response.json({ error: "RecordNotFound" }, { status: 400 });
    }
    const body = JSON.parse(init.body);
    assert.equal(body.repo, alice);
    assert.equal(body.collection, collection);
    assert.equal(body.swapRecord, remote?.cid ?? null);
    writes++;
    if (path.endsWith("deleteRecord")) {
      remote = null;
      throw Error("Lost delete response");
    }
    assert.ok(path.endsWith("putRecord"));
    remote = {
      uri: `at://${alice}/${collection}/${body.rkey}`,
      cid: "mock" + writes,
      value: body.record,
    };
    if (writes === 1) throw Error("Lost publish response");
    return Response.json(remote);
  };
  await page.route(url + "?*/share", async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    assert.equal(response.status(), 303);
    const provider = new URL(response.headers().location);
    assert.equal(provider.origin, issuer);
    const params = provider.searchParams;
    assert.equal(params.get("scope"), "atproto repo:" + collection);
    const target = new URL("/oauth/callback", base);
    target.search = new URLSearchParams({
      iss: issuer,
      state: params.get("state"),
      code: "publish",
    });
    await route.fulfill({
      response,
      headers: { ...response.headers(), location: target.href },
    });
  });
  const data = {
    account: alice,
    observed: "2026-01-01T12:00",
    outcome: "success",
    wait: "0",
    peak: "143",
    notes: "Synthetic private VIN and GPS",
    price: "1",
    currency: "USD",
    unit: "kWh",
  };
  assert.equal((await post(ctx, "save", data)).status(), 303);
  await page.goto(url);
  const tap = async (label) =>
    page.getByText(label, { exact: true }).first().click();
  const id = await page
    .locator('form[action="?/remove"] [name=id]')
    .first()
    .inputValue();
  const station = url.split("/").at(-2);
  const [source] =
    await db`SELECT external_id FROM source_ids WHERE station_id=${station}`;
  const row = async () =>
    (
      await db`SELECT * FROM checkins WHERE owner=${alice} AND station=${station}`
    )[0];
  const draft = {
    account: alice,
    id,
    mode: "publish",
    revision: "-1",
    preview: "{}",
  };
  assert.equal((await post(ctx, "share", draft)).status(), 400);
  assert.equal(
    (await post(ctx, "share", { ...draft, confirm: "yes" })).status(),
    409,
  );
  await tap("Preview public check-in");
  await page.getByLabel("Include wait").check();
  await tap("Cancel");
  assert.equal(writes, 0);
  assert.equal(await row(), undefined);
  await tap("Preview public check-in");
  assert.equal(await page.getByLabel("Include wait").isChecked(), false);
  await page.getByLabel("Include wait").check();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  if (process.env.REPORT_SCREENSHOTS)
    await page
      .locator("details[open]")
      .screenshot({ path: "docs/v2/checkin-390.png" });
  await tap("Publish publicly");
  await page.getByText("Publication unconfirmed").waitFor();
  assert.deepEqual(remote.value, {
    $type: collection,
    version: 1,
    source: "fixture",
    externalId: source.external_id,
    outcome: "success",
    waitMinutes: 0,
  });
  assert.ok(!remote.uri.includes(id));
  await tap("Review and retry");
  await tap("Confirm public write");
  await page.getByText("Published", { exact: true }).waitFor();
  assert.equal(writes, 1);
  assert.equal((await row()).cid, remote.cid);
  const uri = remote.uri;
  assert.equal(
    (await post(ctx, "save", { ...data, id, outcome: "busy" })).status(),
    303,
  );
  assert.equal(remote.value.outcome, "success");
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.reload();
  await tap("Preview public update");
  await tap("Confirm public write");
  await page.getByText("Published", { exact: true }).waitFor();
  assert.equal(remote.uri, uri);
  assert.equal(remote.value.outcome, "busy");
  assert.ok(!("waitMinutes" in remote.value));
  assert.equal((await row()).cid, "mock2");
  assert.equal(
    (await post(ctx, "remove", { account: alice, id })).status(),
    303,
  );
  await page.reload();
  assert.equal((await row()).report, null);
  assert.equal(writes, 2);
  for (const status of ["Removal unconfirmed", "Public check-ins updated."]) {
    await tap("Remove public check-in");
    await tap("Confirm removal");
    await page.getByText(status, { exact: true }).waitFor();
  }
  assert.equal(writes, 3);
  assert.equal(await row(), undefined);
  assert.equal(remote, null);
  console.log("Check-in browser checks passed");
}
