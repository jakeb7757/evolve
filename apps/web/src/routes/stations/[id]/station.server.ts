import { stationsInBounds } from "@evolve/database";
import { error } from "@sveltejs/kit";

export const stationById = async (id: string) => {
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id))
    error(404, "Invalid station ID");
  const result = await stationsInBounds(
    [-180, -90, 180, 90],
    1,
    undefined,
    id,
  ).catch(() => error(503, "Station data unavailable"));
  const feature = result.features[0];
  return {
    station: feature ? { ...feature.properties, id: feature.id } : null,
  };
};
