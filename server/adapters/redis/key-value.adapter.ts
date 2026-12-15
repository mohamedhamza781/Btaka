import { createClient } from "redis";
import type { KeyValueStore } from "../../shared/key-value.ts";

const TAKE_IF_EQUALS = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0`;

const INCREMENT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return { count, redis.call('PTTL', KEYS[1]) }`;

const PREFIX = "batka:";

/**
 * KeyValueStore on Redis. While Redis is unreachable each operation uses
 * `fallback`, so limits keep applying (per process) instead of failing open.
 */
export function redisKeyValueStore(url: string, fallback: KeyValueStore) {
  let reported = false;
  const report = (error: unknown) => {
    if (reported) return;
    reported = true;
    console.error("[redis] unavailable, using process memory:", (error as Error).message);
  };
  const client = createClient({
    url,
    // Fail at once while disconnected; a queued command would hang the request.
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: (retries) => Math.min(retries * 200, 5000),
    },
  });
  client.on("error", report);
  client.on("ready", () => {
    reported = false;
    console.log("[redis] connected");
  });
  void client.connect().catch(report);

  async function attempt<T>(run: () => Promise<T>, otherwise: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      report(error);
      return otherwise();
    }
  }

  const store: KeyValueStore = {
    set: (key, value, ttlMs) =>
      attempt(
        async () => void (await client.set(PREFIX + key, value, { expiration: { type: "PX", value: ttlMs } })),
        () => fallback.set(key, value, ttlMs),
      ),
    get: (key) =>
      attempt(
        async () => (await client.get(PREFIX + key)) ?? null,
        () => fallback.get(key),
      ),
    delete: (key) =>
      attempt(
        async () => void (await client.del(PREFIX + key)),
        () => fallback.delete(key),
      ),
    takeIfEquals: (key, value) =>
      attempt(
        async () => (await client.eval(TAKE_IF_EQUALS, { keys: [PREFIX + key], arguments: [value] })) === 1,
        () => fallback.takeIfEquals(key, value),
      ),
    increment: (key, ttlMs) =>
      attempt(
        async () => {
          const [count, left] = (await client.eval(INCREMENT, {
            keys: [PREFIX + key],
            arguments: [String(ttlMs)],
          })) as [number, number];
          return { count, ttlMs: left };
        },
        () => fallback.increment(key, ttlMs),
      ),
  };

  return { store, close: () => (client.isOpen ? client.destroy() : undefined) };
}
