import { createSafeFetch } from "@atproto-labs/fetch-node";
import { createHmac, randomBytes } from "node:crypto";

// A small JSON document can still generate many validation errors. Check the
// decoded body regardless of provider status or Content-Type before SDK access.
function checkProviderBody(body: string) {
  if (!/^\s*[\[{]/.test(body)) return; // e.g. plain text handle resolution
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error("Invalid provider JSON");
  }

  let remaining = 1024;
  function visit(value: unknown, depth: number) {
    if (!value || typeof value !== "object") return;
    if (depth > 16) throw new Error("Provider JSON too deep");
    const entries = Array.isArray(value) ? value : Object.values(value);
    remaining -= entries.length;
    if (entries.length > 128 || remaining < 0)
      throw new Error("Provider JSON too complex");
    for (const item of entries) visit(item, depth + 1);
  }
  visit(data, 1);
}

// Use the SDK's guarded dispatcher for both discovery and OAuth requests.
export function providerTransport(fetch = globalThis.fetch, timeout = 8000) {
  const guarded = createSafeFetch({
    fetch,
    responseMaxSize: 64 * 1024,
    timeout,
    allowImplicitRedirect: true,
    allowCustomPort: true,
  });

  let active = 0;
  const request: typeof globalThis.fetch = async (input, init) => {
    if (active >= 16) throw new Error("Provider request limit reached");
    active++;
    try {
      const response = await guarded(input, init);
      // Clone after the byte cap so the SDK retains the original URL, headers
      // and body, including error details needed for DPoP nonce retries.
      checkProviderBody(await response.clone().text());
      return response;
    } finally {
      active--;
    }
  };
  return Object.assign(request, { destroy: () => guarded.destroy() });
}

// One fixed window per process. The total budget also bounds map growth.
// Never persist addresses or trust caller-supplied forwarding headers here.
export function minuteBudget(perAddress: number, total: number) {
  const key = randomBytes(32);
  const counts = new Map<string, number>();
  let used = 0;
  let reset = 0;
  return (address: string, now = Date.now()) => {
    if (now >= reset) {
      counts.clear();
      used = 0;
      reset = now + 60_000;
    }
    const id = createHmac("sha256", key).update(address).digest("hex");
    const count = counts.get(id) ?? 0;
    if (used >= total || count >= perAddress)
      return Math.ceil((reset - now) / 1000);
    counts.set(id, count + 1);
    used++;
    return 0;
  };
}

export const loginDelay = minuteBudget(6, 120);
export const callbackDelay = minuteBudget(20, 240);
