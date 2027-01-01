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
