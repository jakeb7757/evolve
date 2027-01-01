import { createSafeFetch } from "@atproto-labs/fetch-node";
import { createHmac, randomBytes } from "node:crypto";

// Bound the decoded stream before the SDK parses provider JSON with Zod.
// Use the SDK's guarded dispatcher for both discovery and OAuth requests.
export function providerTransport(fetch = globalThis.fetch, timeout = 8000) {
  return createSafeFetch({
    fetch,
    responseMaxSize: 64 * 1024,
    timeout,
    allowImplicitRedirect: true,
    allowCustomPort: true,
  });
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
