import { defineParams } from "@sveltejs/kit/params";
import { tools, type Tool } from "./lib/vehicles";
export const params = defineParams({
  vehicle: (value) =>
    Object.hasOwn(tools, value) ? (value as Tool) : undefined,
});
