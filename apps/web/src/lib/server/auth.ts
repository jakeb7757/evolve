import { enabled, scope, sync } from "./checkins";
import { createHash, randomBytes } from "node:crypto";
import {
  NodeOAuthClient,
  requestLocalLock,
  type NodeSavedSession,
  type OAuthClientMetadataInput,
} from "@atproto/oauth-client-node";
import {
  publish,
  type Intent,
  consumeLogin,
  storeLogin,
  owner,
  startSession,
  logout,
} from "@evolve/database";
import type { Cookies } from "@sveltejs/kit";

import { providerTransport } from "./oauth-limits";

const transport = providerTransport();
export const origin = process.env.EVOLVE_AUTH_ORIGIN ?? "http://127.0.0.1:5173";
const callback = origin + "/oauth/callback";
const secure = origin.startsWith("https://");
const options = { path: "/", httpOnly: true, sameSite: "lax", secure } as const;
const cookie = secure ? "__Host-evolve" : "evolve";
const nonce = () => randomBytes(32).toString("base64url");
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

export const metadata: OAuthClientMetadataInput = {
  client_id: secure
    ? origin + "/client-metadata.json"
    : "http://localhost?" +
      new URLSearchParams({ redirect_uri: callback, scope }),
  client_name: "Evolve",
  redirect_uris: [callback],
  application_type: secure ? "web" : "native",
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
  scope,
  dpop_bound_access_tokens: true,
};

function client(browser: string) {
  // A grant lives only for this callback. Evolve needs no ongoing PDS access.
  const grants = new Map<string, NodeSavedSession>();
  return new NodeOAuthClient({
    clientMetadata: metadata,
    fetch: transport,
    safeFetch: transport,
    requestLock: requestLocalLock,
    stateStore: {
      set: (state, data) => storeLogin(state, hash(browser), data),
      get: (state) => consumeLogin(state, hash(browser)),
      async del() {}, // consumeLogin atomically deletes on read
    },
    sessionStore: {
      async set(key, value) {
        grants.set(key, value);
      },
      async get(key) {
        return grants.get(key);
      },
      async del(key) {
        grants.delete(key);
      },
    },
  });
}
export async function login(
  cookies: Cookies,
  handle: string,
  station: string,
  intent?: Intent,
) {
  const browser = nonce();
  const oauth = client(browser);
  try {
    const url = await oauth.authorize(handle, {
      state: JSON.stringify({ station, intent }),
      scope: intent ? scope : "atproto",
      signal: AbortSignal.timeout(12000),
    });
    cookies.set(cookie + "-login", browser, { ...options, maxAge: 600 });
    return url.href;
  } finally {
    await oauth[Symbol.asyncDispose]();
  }
}
export async function complete(cookies: Cookies, params: URLSearchParams) {
  const browser = cookies.get(cookie + "-login");
  if (!browser) throw Error();
  const oauth = client(browser);
  try {
    const { session, state } = await oauth.callback(params);
    if (!state) throw Error();
    const { station, intent }: { station: string; intent?: Intent } =
      JSON.parse(state);
    try {
      if (intent) {
        if (
          !enabled ||
          session.did !== intent.owner ||
          (await current(cookies)) !== intent.owner
        )
          throw Error();
        try {
          await publish(intent, (item) =>
            sync(session.fetchHandler.bind(session), session.did, item),
          );
          return { station, status: "saved" };
        } catch {
          return { station, status: "uncertain" };
        }
      }
    } finally {
      await session.signOut().catch(() => {});
    }
    await signOut(cookies);
    const token = nonce();
    await startSession(session.did, hash(token));
    cookies.set(cookie, token, { ...options, maxAge: 604800 });
    return { station, status: null };
  } finally {
    await oauth[Symbol.asyncDispose]();
  }
}
export async function current(cookies: Cookies) {
  const token = cookies.get(cookie);
  return token ? owner(hash(token)) : null;
}
export async function signOut(cookies: Cookies) {
  const token = cookies.get(cookie);
  if (token) await logout(hash(token));
  cookies.delete(cookie, options);
  cookies.delete(cookie + "-login", options);
}
