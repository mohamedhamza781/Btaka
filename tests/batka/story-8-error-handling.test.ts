import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

// An unreachable database: every query fails.
process.env.DATABASE_URL = "postgresql://nobody:nothing@127.0.0.1:1/none?connect_timeout=1";

let server: Server;
let base = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
});

after(() => {
  server.close();
});

describe("Error handling: database failures", () => {
  it("answers 503 and keeps serving when a query fails", async () => {
    for (const path of ["/api/health", "/api/ads", "/api/b2c/payment-settings"]) {
      const res = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(20_000) });
      assert.equal(res.status, 503, path);
      assert.equal((await res.json()).ok, false);
    }
    const login = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "admin", identifier: "ops@example.test", password: "123456" }),
      signal: AbortSignal.timeout(20_000),
    });
    assert.equal(login.status, 503);
  });

  it("answers 400 for malformed JSON without leaking a stack trace", async () => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    assert.equal(res.status, 400);
    assert.doesNotMatch(await res.text(), /at |node_modules/);
  });
});
