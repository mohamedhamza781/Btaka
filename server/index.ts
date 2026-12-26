import { prisma } from "./adapters/prisma/client.ts";
import { redisKeyValueStore } from "./adapters/redis/key-value.adapter.ts";
import { tweetSmsSender } from "./adapters/sms/tweetsms.adapter.ts";
import { createApp } from "./app.ts";
import { registerSmsProvider } from "./modules/sms/sms-sender.ts";
import { MemoryKeyValueStore, useKeyValueStore } from "./shared/key-value.ts";

registerSmsProvider("tweetsms", (config) => tweetSmsSender(config));

// Without REDIS_URL, codes and counters stay in process memory.
const redis = process.env.REDIS_URL
  ? redisKeyValueStore(process.env.REDIS_URL, new MemoryKeyValueStore())
  : null;
if (redis) useKeyValueStore(redis.store);

const app = createApp();
const PORT = Number(process.env.PORT ?? 3001);

const server = app.listen(PORT, () => {
  process.stdout.write(
    JSON.stringify({ level: "info", event: "batka.api.started", port: PORT }) +
      "\n",
  );
});

// Deploys send SIGTERM: finish in-flight requests, then release the database.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    server.close(() => {
      redis?.close();
      void prisma.$disconnect().finally(() => process.exit(0));
    });
    // Event streams never end on their own.
    setTimeout(() => server.closeAllConnections(), 5000).unref();
  });
}
