import { parseFilters } from "../../../lib/filters";
import { error, json } from "@sveltejs/kit";
import { stationsInBounds, type Bounds } from "@evolve/database";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url }) => {
  const parts = url.searchParams.get("bbox")?.split(",");
  if (
    url.searchParams.getAll("bbox").length !== 1 ||
    parts?.length !== 4 ||
    parts.some((v) => !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v))
  ) {
    error(400, "Expected bbox=west,south,east,north");
  }
  const bounds = parts.map(Number) as Bounds;
  const [w, s, e, n] = bounds;
  if (
    !bounds.every(Number.isFinite) ||
    w < -180 ||
    e > 180 ||
    s < -90 ||
    n > 90 ||
    w >= e ||
    s >= n
  )
    error(400, "Invalid bounds");
  const limit = Number(url.searchParams.get("limit") ?? 500);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500)
    error(400, "Limit must be between 1 and 500");
  const filters = parseFilters(url.searchParams);
  try {
    return json(await stationsInBounds(bounds, limit, filters));
  } catch {
    error(503, "Station data unavailable");
  }
};
