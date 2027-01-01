import { ready } from "@evolve/database";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async () => {
  const ok = await ready().catch(() => false);
  return new Response(ok ? "ready" : "unavailable", {
    status: ok ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
};
