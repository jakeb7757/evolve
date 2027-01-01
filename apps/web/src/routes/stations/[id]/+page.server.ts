import { stationsInBounds } from "@evolve/database";
import { error } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params }) => {
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(params.id))
    error(404, "Invalid station ID");
  const result = await stationsInBounds(
    [-180, -90, 180, 90],
    1,
    undefined,
    params.id,
  ).catch(() => error(503, "Station data unavailable"));
  const feature = result.features[0];
  return {
    station: feature ? { ...feature.properties, id: feature.id } : null,
  };
};
