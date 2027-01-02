import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.TEST_URL ?? "http://localhost:5173";
const endpoint = base + "/api/stations";
test("validate bounds, cap, exclude off-screen points and preserve unknown power", async () => {
  for (const query of [
    "",
    "?bbox=1,,2,3",
    "?bbox=1,2,1,3",
    "?bbox=-181,-90,180,90",
    "?bbox=0,0,1,91",
    "?bbox=0,NaN,1,2",
    "?bbox=0,0,1,2&limit=501",
  ]) {
    assert.equal((await fetch(endpoint + query)).status, 400, query);
  }
  const world = "?bbox=-180,-90,180,90";
  const all = await (await fetch(endpoint + world)).json();
  assert.equal(all.features.length, 5);
  assert.equal(
    all.features.find((f) => f.properties.externalId === "1004").properties
      .power,
    null,
  );
  const capped = await (await fetch(endpoint + world + "&limit=2")).json();
  assert.equal(capped.features.length, 2);
  assert.equal(capped.truncated, true);
  const { features } = await (
    await fetch(endpoint + "?bbox=-98,35,-97,36")
  ).json();
  assert.equal(features.length, 1);
  assert.deepEqual(features[0].geometry.coordinates, [-97.5, 35.5]);
  assert.equal(features[0].properties.externalId, "1001");
});
for (const [name, width, height] of [
  ["desktop", 1366, 840],
  ["phone", 390, 844],
]) {
  test(name + " selects station 1001", async (t) => {
    const browser = await chromium.launch({
      args: ["--enable-unsafe-swiftshader"],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: name === "phone",
      isMobile: name === "phone",
    });
    if (!process.env.SCREENSHOTS) await mockTiles(page);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(9000);

    await page.goto(base);
    const press = async (locator) =>
      name === "phone" ? locator.tap() : locator.click();
    await page.getByText("5 stations in view").waitFor();
    const alpha = page.getByRole("button", { name: "Alpha Plaza" });
    if (!(await alpha.count())) await press(page.locator(".cluster").first());
    await press(alpha);
    await page.getByRole("heading", { name: "Alpha Plaza" }).waitFor();
    for (const value of ["350 kW", "CCS 2", "Tesla Supercharger", "#1001"])
      assert.ok((await page.locator("section").innerText()).includes(value));
    assert.deepEqual(errors, []);
    if (process.env.SCREENSHOTS) await page.waitForTimeout(1600);
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: "docs/v2/" + name + ".png" });
    await press(page.getByLabel("Close details"));
    await page.locator("section").waitFor({ state: "detached" });
  });
}

test("failed request can retry into empty and truncated states", async (t) => {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await mockTiles(page);
  page.setDefaultTimeout(8000);
  let mode = "failed";
  await page.route("**/api/stations?*", async (route) => {
    if (mode === "failed") return route.fulfill({ status: 503 });
    if (mode === "empty")
      return route.fulfill({ json: { features: [], truncated: false } });
    return route.continue({ url: route.request().url() + "&limit=1" });
  });
  await page.goto(base);
  await page.getByText("Couldn’t load stations").waitFor();
  mode = "empty";
  await page.getByText("Retry").click();
  await page.getByText("No stations in view").waitFor();
  mode = "limited";
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.getByText(/Showing first 1/).waitFor();
});

async function mockTiles(page) {
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
}

test("NLR label survives empty views and replaces demo details", async (t) => {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  await mockTiles(page);
  page.setDefaultTimeout(9000);
  const data = await (await fetch(endpoint + "?bbox=-98,35,-97,36")).json();
  data.source = data.features[0].properties.source = "nlr";
  let empty = true;
  await page.route("**/api/stations?*", (route) =>
    route.fulfill({ json: empty ? { ...data, features: [] } : data }),
  );
  await page.goto(base);
  await page.getByText("No stations in view").waitFor();
  await page.getByText("NLR", { exact: true }).waitFor();
  empty = false;
  await page.getByRole("button", { name: "Zoom in", exact: true }).tap();
  await page.getByRole("button", { name: "Alpha Plaza" }).tap();
  await page.locator("section").waitFor();
  assert.match(await page.locator("section").innerText(), /Dataset 2026-07-27/);
  assert.doesNotMatch(await page.locator("body").innerText(), /Demo/);
});

test("city, ZIP, station and compatibility filters precede the limit", async () => {
  const url = endpoint + "?bbox=-180,-90,180,90&limit=1&";
  for (const [query, id] of [
    ["q=Tulsa%2C+ok", "1003"],
    ["q=73301", "1002"],
    ["q=PlAzA", "1001"],
    ["network=Tesla+Supercharger&connector=j3400&minPower=250", "1002"],
    ["network=Electrify+America&connector=ccs&minPower=1", "1003"],
    ["q=Denver&minPower=0", undefined],
    ["q=Denver&connector=mcs", undefined],
    ["q=Alpha&network=Electrify+America", undefined],
  ]) {
    const data = await (await fetch(url + query)).json();
    assert.equal(data.truncated, false, query);
    assert.equal(data.features[0]?.properties.externalId, id, query);
  }
  for (const query of [
    "radius=0",
    "radius=26",
    "radius=5&radius=10",
    "hideDealers=no",
    "connector=no",
    "minPower=-1",
    "q=a&q=b",
    "q=%00",
  ])
    assert.equal((await fetch(url + query)).status, 400);
});

test("radius crosses ZIP boundaries, ranks before the cap and retains unknown facilities", async () => {
  const nearby = async (query) => {
    const response = await fetch(endpoint + "?bbox=-180,-90,180,90&" + query);
    assert.equal(response.status, 200);
    return (await response.json()).features.map((f) => f.properties);
  };
  const [alpha] = await nearby("q=73069");
  assert.equal(alpha.externalId, "1001");
  assert.ok(alpha.distanceMiles > 19 && alpha.distanceMiles < 20);
  assert.deepEqual(await nearby("q=73069&radius=10"), []);
  assert.equal((await nearby("q=Oklahoma+City%2COK"))[0].externalId, "1001");
  const query = "q=74010&radius=100";
  assert.deepEqual(
    (await nearby(query)).map((p) => p.externalId),
    ["1003", "1009", "1001"],
  );
  assert.equal(
    (await nearby(query + "&limit=1&hideDealers=true"))[0].externalId,
    "1009",
  );
  assert.deepEqual(await nearby("q=Tulsa&hideDealers=true"), []);
});

test("shared search, keyboard selection and permanent station page", async (t) => {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await mockTiles(page);
  await page.goto(
    base + "/?q=73000&connector=ccs&minPower=350&network=Tesla+Supercharger",
  );
  await page.getByText("1 station in view").waitFor();
  assert.equal(
    await page.locator("select[name=connector]").inputValue(),
    "ccs",
  );
  assert.equal(
    await page.locator("select[name=network]").inputValue(),
    "Tesla Supercharger",
  );
  const row = page.locator("aside button");
  assert.equal(await row.count(), 1);
  await row.press("Enter");
  assert.equal(await page.locator(".pin").getAttribute("aria-pressed"), "true");
  await page.getByText("Station page").click();
  await page.waitForURL("**/stations/*");
  await page.reload();
  await page.getByRole("heading", { name: "Alpha Plaza" }).waitFor();
  await page.goto(base + "/stations/00000000-0000-4000-8000-000000000000");
  await page.getByText("Station unavailable", { exact: true }).waitFor();
  await page.getByText("Find another charger").waitFor();
});

test("phone search and list still work after location denial", async (t) => {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  page.setDefaultTimeout(6000);
  await mockTiles(page);
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_, deny) => deny({ code: 1 });
  });
  await page.goto(base);
  await page.getByText("5 stations in view").waitFor();
  await page.getByText("Use my location").tap();
  await page.getByText(/Location unavailable/).waitFor();
  assert.equal(page.url(), base + "/");
  assert.equal(await page.locator("[name=radius]").inputValue(), "25");
  await page.getByRole("searchbox").fill("74010");
  await page.locator("[name=radius]").selectOption("100");
  await page.getByLabel("Hide dealerships").check();
  await page.getByRole("button", { name: "Search" }).tap();
  await page.getByText("2 stations in view").waitFor();
  await page.getByText("List (2)").tap();
  assert.match(
    await page.locator("aside button").first().innerText(),
    /60.4 mi/,
  );
  assert.equal(await page.getByLabel("Hide dealerships").isChecked(), true);
  await page.getByRole("searchbox").fill("Denver");
  await page.getByRole("button", { name: "Search" }).tap();
  await page.getByText("1 station in view").waitFor();
  await page.getByText("List (1)").tap();
  await page.locator("aside button").tap();
  await page.getByRole("heading", { name: "Missing Power" }).waitFor();
  await page.locator("section").getByText("Unknown").waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
});

test("network scores, methodology and CSV use the same demo snapshot", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
  });
  await page.goto(base + "/charging-networks");
  await page.getByText("Tesla Supercharger").waitFor({ timeout: 5000 });
  assert.equal(await page.getByText("Unranked").count(), 2);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const csv = await fetch(base + "/charging-networks/export.csv");
  assert.match(csv.headers.get("content-disposition"), /attachment/);
  assert.match(await csv.text(), /2026-07-27,Tesla,Tesla Supercharger,3,12,/);
  await page.getByRole("link", { name: "Methodology" }).tap();
  await page
    .getByText("Community reports", { exact: true })
    .waitFor({ timeout: 5000 });
});
