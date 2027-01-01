import { recentReports } from "@evolve/database";
import { stationById } from "./station.server";
import type { PageServerLoad } from "./$types";
export const load: PageServerLoad = async ({ params }) => {
  const { station } = await stationById(params.id);
  return {
    station,
    community: station ? await recentReports(station.id) : null,
  };
};
