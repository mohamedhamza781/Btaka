import { prisma } from "./adapters/prisma/client.ts";
import { createApp } from "./app.ts";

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
      void prisma.$disconnect().finally(() => process.exit(0));
    });
    // Event streams never end on their own.
    setTimeout(() => server.closeAllConnections(), 5000).unref();
  });
}
