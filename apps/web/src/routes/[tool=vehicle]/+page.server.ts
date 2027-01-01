import { vehicleCatalog, chargingCoverage } from "@evolve/database";
import { calculate, invalidField, type Tool } from "../../lib/vehicles";
import { error, fail } from "@sveltejs/kit";
import type { PageServerLoad, Actions } from "./$types";

const catalog = () =>
  vehicleCatalog().catch(() => error(503, "Vehicle catalog unavailable"));
async function evaluate(
  tool: Tool,
  cars: Awaited<ReturnType<typeof catalog>>,
  values: Record<string, string>,
) {
  const car = cars.find(
    (c) =>
      String(c.id) === values.vehicle_id &&
      String(c.year) === values.model_year &&
      c.make === values.manufacturer,
  );
  if (!car) return { message: "Choose an active year, make and model." };
  const invalid = invalidField(tool, values);
  if (invalid) return { message: "Check the value for " + invalid.label };
  const fit = tool === "fit-report";
  const location = values.location?.trim().replace(/,\s*/, ", ");
  if (fit && (!location || location.length > 100))
    return { message: "Enter a ZIP or city and state." };
  const coverage = fit
    ? await chargingCoverage(location).catch(() => null)
    : null;
  return { result: { car, coverage, ...calculate(tool, car, values) } };
}
export const load = (async ({ params, url }) => {
  const tool: Tool = params.tool;
  const cars = await catalog();
  const values: Record<string, string> =
    tool === "fit-report" ? Object.fromEntries(url.searchParams) : {};
  const response =
    values.vehicle_id || values.model_year
      ? await evaluate(tool, cars, values)
      : {};
  return { cars, tool, values, ...response };
}) satisfies PageServerLoad;

export const actions = {
  default: async ({ params, request }) => {
    const values = Object.fromEntries(
      Array.from(await request.formData(), ([k, v]) => [k, String(v)]),
    );
    const response = await evaluate(params.tool, await catalog(), values);
    if (response.message) return fail(400, { values, ...response });
    return { values, ...response };
  },
} satisfies Actions;
