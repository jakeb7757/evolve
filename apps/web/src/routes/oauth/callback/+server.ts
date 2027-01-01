import { callbackDelay } from "../../../lib/server/oauth-limits";
import { complete, origin } from "../../../lib/server/auth";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({
  cookies,
  url,
  getClientAddress,
}) => {
  const headers = {
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
  };
  try {
    if (url.origin !== origin) throw Error();
    const delay = callbackDelay(getClientAddress());
    if (delay)
      return new Response("Too many callbacks. Try again in a minute.", {
        status: 429,
        headers: { ...headers, "retry-after": String(delay) },
      });
    const { station, status } = await complete(cookies, url.searchParams);
    return new Response(null, {
      status: 303,
      headers: {
        ...headers,
        location:
          `/stations/${station}/reports` +
          (status ? "?checkin=" + status + "#public" : ""),
      },
    });
  } catch {
    return new Response(
      "Sign-in failed or expired. Return to the station and try again.",
      { status: 400, headers },
    );
  }
};
