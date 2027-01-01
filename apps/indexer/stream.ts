import type postgres from "postgres";
import { setTimeout as delay } from "node:timers/promises";
import { ingest, subscription } from "./index.ts";

export async function consume(
  db: postgres.Sql,
  endpoint: string,
  Socket = WebSocket,
) {
  const socket = new Socket(await subscription(db, endpoint));
  let pending = 0;
  let stopped = false;
  let tail = Promise.resolve();
  const stop = () => {
    stopped = true;
    socket.close();
  };
  const timer = setInterval(stop, 60000);
  try {
    await new Promise<void>((resolve) => {
      socket.onclose = () => resolve();
      socket.onerror = () => {
        stopped = true;
        resolve();
      };
      socket.onmessage = ({ data }) => {
        if (stopped) return;
        timer.refresh();
        if (
          typeof data !== "string" ||
          data.length > 1_000_000 ||
          pending >= 256
        )
          return stop();
        pending++;
        tail = tail
          .then(async () => {
            let event: unknown;
            try {
              event = JSON.parse(data);
            } catch {
              return;
            }
            await ingest(db, event);
          })
          .finally(() => pending--);
        // A failed write rejects the chain so no later event can advance progress.
        void tail.catch(stop);
      };
    });
    await tail;
  } finally {
    clearInterval(timer);
  }
}
export async function follow(db: postgres.Sql, endpoint: string) {
  if (!endpoint.startsWith("wss://"))
    throw Error("Expected secure Jetstream URL");
  let backoff = 1000;
  for (;;) {
    const start = Date.now();
    try {
      await consume(db, endpoint);
    } catch {
      console.error("Stream interrupted");
    }
    if (Date.now() - start > 60000) backoff = 1000;
    await delay(backoff);
    backoff = Math.min(30000, backoff * 2);
  }
}
