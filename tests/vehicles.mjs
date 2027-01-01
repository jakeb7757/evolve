import { chromium } from "playwright";
import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../apps/web/src/lib/vehicles.ts";

// Golden inputs from EVFitReportTest and FuelEconomyCalculatorTest.
const fit = {
  annual_miles: "12000",
  mpg: "30.0",
  gas_price: "3.30",
  electricity_cost: "0.15",
  daily_miles: "40",
  charging_hours: "10",
  reserve_percent: "20",
};
const car = { efficiency: "30.00", range: 300 };
test("Django Fit Report", () => {
  const result = calculate("fit-report", car, fit);
  assert.deepEqual(result.cost, {
    gas: "1320.00",
    electric: "540.00",
    annual: "780.00",
    monthly: "65.00",
    five: "3900.00",
    energy: "3600",
  });
  assert.equal(result.verdict, "Strong everyday fit");
  assert.deepEqual(result.range, {
    usable: "240",
    margin: "200",
    days: "6.0",
    fits: true,
  });
  assert.equal(result.charging.one, "8.6");
  assert.equal(result.charging.two, "1.7");
  assert.equal(
    calculate("fit-report", { ...car, range: null }, fit).verdict,
    "Promising home-charging fit",
  );
  assert.equal(
    calculate("fit-report", car, { ...fit, daily_miles: "241" }).verdict,
    "Look for more range",
  );
  assert.equal(
    calculate("fit-report", car, { ...fit, charging_hours: "1" }).verdict,
    "Charging window is tight",
  );
});
test("Django standalone calculators", () => {
  const vehicle = { efficiency: "25.00", range: 346 };
  const result = calculate("calculator", vehicle, {
    annual_miles: "10000",
    mpg: "25",
    gas_price: "3.50",
    electricity_cost: "0.15",
  });
  assert.deepEqual(result.cost, {
    gas: "1400.00",
    electric: "375.00",
    annual: "1025.00",
    monthly: "85.42",
    five: "5125.00",
    energy: "2500",
  });
  const { charging } = calculate("level2-calculator", vehicle, {
    daily_miles: "40",
    charging_hours: "6",
  });
  assert.equal(charging.one, "7.14");
  assert.equal(charging.two, "1.39");
  assert.equal(charging.oneFits, false);
});
test("report rounds half up, savings ties to even", () => {
  const inputs = { ...fit, annual_miles: "1", mpg: "2", gas_price: "0.01" };
  assert.equal(calculate("calculator", car, inputs).cost.gas, "0.00");
  assert.equal(calculate("fit-report", car, inputs).cost.gas, "0.01");
});

const base = process.env.TEST_URL ?? "http://localhost:5173";
test("legacy report URL, empty coverage, invalid selection and standalone forms", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    page.setDefaultTimeout(5000);
    const query = new URLSearchParams({
      ...fit,
      vehicle_id: "50001",
      manufacturer: "Example Motors",
      model_year: "2026",
      location: "73000",
    });
    const report = async () => {
      await page.goto(base + "/fit-report/?" + query);
      return page.locator("main").innerText();
    };
    const text = await report();
    await page.waitForSelector("select[name=model_year]:enabled");
    assert.match(text, /Strong everyday fit/);
    assert.match(text, /Demo · [1-9] station/);
    assert.equal(
      await page.locator("select[name=vehicle_id]").inputValue(),
      "50001",
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.VEHICLE_SCREENSHOTS)
      await page.screenshot({ path: "docs/v2/fit.png", fullPage: true });
    await page.locator("[name=location]").fill("Example City, OK");
    await page.getByText("Build fit report").tap();
    await page.getByText("Fast charging near Example City, OK").waitFor();
    await page.reload();
    await page.getByText("Strong everyday fit").waitFor();
    query.set("location", "Nowhere, ZZ");
    assert.match(await report(), /Coverage unavailable/);
    query.set("mpg", "0");
    assert.match(await report(), /Check the value/);
    query.set("manufacturer", "Wrong");
    assert.match(await report(), /Choose an active/);
    for (const [tool, fields, expected] of [
      [
        "calculator",
        {
          annual_miles: "10000",
          mpg: "25",
          gas_price: "3.50",
          electricity_cost: "0.15",
        },
        "$1025.00",
      ],
      [
        "level2-calculator",
        { daily_miles: "40", charging_hours: "6" },
        "7.14 h",
      ],
    ]) {
      await page.goto(base + "/" + tool + "/");
      await page.locator("[name=model_year]").selectOption("2025");
      await page.locator("[name=manufacturer]").selectOption("Tesla");
      await page.locator("[name=vehicle_id]").selectOption("50123");
      for (const [key, value] of Object.entries(fields))
        await page.locator("[name=" + key + "]").fill(value);
      await page.getByText("Calculate", { exact: true }).tap();
      await page.getByText(expected).first().waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.VEHICLE_SCREENSHOTS)
        await page.screenshot({
          path: "docs/v2/" + tool + ".png",
          fullPage: true,
        });
    }
  } finally {
    await browser.close();
  }
});
