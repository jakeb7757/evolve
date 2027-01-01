import type { Observation } from "@evolve/database";
export const outcomes = {
  success: "Charged successfully",
  failed: "Tried and failed",
  busy: "Busy",
  queued: "Queued",
  untried: "Didn’t try",
};
export const units = ["kWh", "minute", "hour", "session"];
export function parse(form: FormData): Observation | string {
  const field = (key: string) => String(form.get(key) ?? "").trim();
  const outcome = field("outcome");
  if (!Object.hasOwn(outcomes, outcome)) return "Choose an outcome.";
  const raw = field("observed");
  const observed = new Date(raw + "Z");
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(raw) ||
    !Number.isFinite(+observed) ||
    observed.toISOString().slice(0, 16) !== raw ||
    +observed > Date.now()
  )
    return "Enter a valid past time in UTC.";
  const wait = field("wait"),
    peak = field("peak"),
    price = field("price"),
    currency = field("currency").toUpperCase(),
    unit = field("unit"),
    notes = field("notes");
  if (wait && (!/^\d{1,4}$/.test(wait) || +wait > 1440))
    return "Wait must be 0–1440 whole minutes.";
  if (peak && (!/^\d{1,4}(\.\d{1,2})?$/.test(peak) || +peak <= 0))
    return "Enter a positive peak below 10,000 kW with up to two decimal places.";
  if (
    (price || currency || unit) &&
    (!/^\d{1,6}(\.\d{1,4})?$/.test(price) ||
      !Intl.supportedValuesOf("currency").includes(currency) ||
      !units.includes(unit))
  )
    return "Include a nonnegative price, currency code and billing unit together.";
  if (notes.length > 1000 || notes.includes("\0"))
    return "Use up to 1,000 characters for notes.";
  return {
    observed,
    outcome,
    wait: wait ? +wait : null,
    peak: peak ? +peak : null,
    price: price || null,
    currency: currency || null,
    unit: unit || null,
    notes: notes || null,
  };
}
