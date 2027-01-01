import { complete, origin } from "../../../lib/server/auth";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ cookies, url }) => {
  const headers = {
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
  };
  try {
    if (url.origin !== origin) throw Error();
    const station = await complete(cookies, url.searchParams);
    return new Response(null, {
      status: 303,
      headers: { ...headers, location: `/stations/${station}/reports` },
    });
  } catch {
    return new Response(
      "Sign-in failed or expired. Return to the station and try again.",
      { status: 400, headers },
    );
  }
};
