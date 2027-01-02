import { error } from "@sveltejs/kit";
import { searchOptions, searchBounds } from "@evolve/database";
import { parseFilters } from "../lib/filters";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url }) => {
  const filters = parseFilters(url.searchParams);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (
      value !== null &&
      value !== "" &&
      value !== false &&
      !(key === "radius" && (!filters.q || value === 25))
    )
      params.set(key, String(value));
  const [options, bounds] = await Promise.all([
    searchOptions(),
    params.size ? searchBounds(filters) : null,
  ]).catch(() => error(503, "Station search unavailable"));
  return { filters, query: params.toString(), ...options, bounds };
};
