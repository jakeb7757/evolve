import { error } from "@sveltejs/kit";
import type { Filters } from "@evolve/database";

export function parseFilters(params: URLSearchParams): Filters {
  const get = (key: string) => {
    const values = params.getAll(key);
    if (
      values.length > 1 ||
      values[0]?.length > 100 ||
      values[0]?.includes("\0")
    )
      error(400, "Invalid search filter");
    return values[0]?.trim() ?? "";
  };
  const connector = get("connector");
  if (
    connector !== "" &&
    connector !== "ccs" &&
    connector !== "chademo" &&
    connector !== "j3400" &&
    connector !== "mcs"
  )
    error(400, "Unknown connector");
  const power = get("minPower");
  if (power && !/^\d{1,4}$/.test(power))
    error(400, "Expected whole kW between 0 and 9999");
  const radius = get("radius") || "25";
  if (!["5", "10", "25", "50", "100"].includes(radius))
    error(400, "Invalid radius");
  const dealers = get("hideDealers");
  if (dealers && dealers !== "true") error(400, "Invalid dealership filter");
  return {
    q: get("q").replace(/\s*,\s*/, ", "),
    radius: Number(radius),
    hideDealers: dealers === "true",
    network: get("network"),
    connector,
    minPower: power ? Number(power) : null,
  };
}
