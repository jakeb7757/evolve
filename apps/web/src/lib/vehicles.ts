import { Decimal } from "decimal.js";

export const tools = {
  "fit-report": "EV Fit Report",
  calculator: "Fuel Savings Calculator",
  "level2-calculator": "Level 2 Calculator",
};
export type Tool = keyof typeof tools;
type Values = Record<string, string>;
const D = Decimal.clone({ precision: 28, rounding: Decimal.ROUND_HALF_EVEN });

export function fields(tool: Tool) {
  const fit = tool === "fit-report";
  return [
    ...(tool === "level2-calculator"
      ? []
      : [
          {
            name: "annual_miles",
            label: "Annual miles",
            min: 1,
            max: 9999999,
            step: "1",
          },
          {
            name: "mpg",
            label: "Gas vehicle MPG",
            min: 0.1,
            max: 99999.9,
            step: fit ? "0.1" : "any",
          },
          {
            name: "gas_price",
            label: "Gas ($/gal)",
            min: 0.01,
            max: 9999.99,
            step: fit ? "0.01" : "any",
          },
          {
            name: "electricity_cost",
            label: "Electricity ($/kWh)",
            min: 0.01,
            max: 999.999,
            step: fit ? "0.001" : "any",
          },
        ]),
    ...(tool === "calculator"
      ? []
      : [
          {
            name: "daily_miles",
            label: "Typical daily miles",
            min: fit ? 1 : 0,
            max: 99999,
            step: "1",
          },
          {
            name: "charging_hours",
            label: "Hours parked overnight",
            min: 1,
            max: 24,
            step: "1",
          },
        ]),
    ...(fit
      ? [
          {
            name: "reserve_percent",
            label: "Range reserve (%)",
            min: 0,
            max: 50,
            step: "1",
          },
        ]
      : []),
  ];
}

export function invalidField(tool: Tool, values: Values) {
  return fields(tool).find(({ name, min, max, step }) => {
    const raw = values[name] ?? "";
    if (!/^\d{1,10}(?:\.\d{1,10})?$/.test(raw)) return true;
    const n = new D(raw);
    return n.lt(min) || n.gt(max) || (step !== "any" && !n.mod(step).isZero());
  });
}

export function calculate(
  tool: Tool,
  vehicle: { efficiency: string; range: number | null },
  v: Values,
) {
  const fit = tool === "fit-report";
  const round = fit ? Decimal.ROUND_HALF_UP : Decimal.ROUND_HALF_EVEN;
  const money = (value: Decimal) => value.toFixed(2, round);
  const energyFor = (miles: string) =>
    new D(miles).times(vehicle.efficiency).div(100);
  let cost, charging, range, verdict;
  if (tool !== "level2-calculator") {
    const gas = new D(v.annual_miles).div(v.mpg).times(v.gas_price);
    const energy = energyFor(v.annual_miles);
    const electric = energy.times(v.electricity_cost);
    const annual = gas.minus(electric);
    cost = {
      gas: money(gas),
      electric: money(electric),
      annual: money(annual),
      monthly: money(annual.div(12)),
      five: money(annual.times(5)),
      energy: energy.toFixed(0, Decimal.ROUND_HALF_UP),
    };
  }
  if (tool !== "calculator") {
    const daily = energyFor(v.daily_miles);
    const one = daily.div("1.4"),
      two = daily.div("7.2");
    // The standalone Django tool compares rounded hours. Fit uses exact hours.
    const fits = (hours: Decimal) =>
      (fit ? hours : hours.toDecimalPlaces(2)).lte(v.charging_hours);
    charging = {
      daily: daily.toFixed(1, Decimal.ROUND_HALF_UP),
      one: one.toFixed(fit ? 1 : 2, round),
      two: two.toFixed(fit ? 1 : 2, round),
      oneFits: fits(one),
      twoFits: fits(two),
    };
    if (fit && vehicle.range !== null) {
      const usable = new D(vehicle.range)
        .times(new D(100).minus(v.reserve_percent))
        .div(100);
      const margin = usable.minus(v.daily_miles);
      range = {
        usable: usable.toFixed(0, round),
        margin: margin.toFixed(0, round),
        days: usable.div(v.daily_miles).toFixed(1, round),
        fits: margin.gte(0),
      };
    }
    if (fit)
      verdict =
        range?.fits === false
          ? "Look for more range"
          : !charging.twoFits
            ? "Charging window is tight"
            : !range
              ? "Promising home-charging fit"
              : charging.oneFits
                ? "Strong everyday fit"
                : "Strong fit with Level 2";
  }
  return { cost, charging, range, verdict };
}
