import { stationById } from "./station.server";
import type { PageServerLoad } from "./$types";
export const load: PageServerLoad = ({ params }) => stationById(params.id);
