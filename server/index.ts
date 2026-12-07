import { createApp } from "./app.ts";

const app = createApp();
const PORT = Number(process.env.PORT ?? 3001);

app.listen(PORT, () => {
  process.stdout.write(
    JSON.stringify({ level: "info", event: "batka.api.started", port: PORT }) +
      "\n",
  );
});
