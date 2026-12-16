import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
});

after(() => server.close());

describe("Story 29: couriers section endpoint", () => {
  it("ac_29_1: is for signed-in staff and checks the period", async () => {
    const url = `${base}/api/admin/courier-performance?period=month&date=2026-12-16`;
    assert.equal((await fetch(url)).status, 401);

    const login = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "admin", identifier: "ops@example.test", password: "123456" }),
    });
    const headers = { Cookie: (login.headers.get("set-cookie") ?? "").split(";")[0] };
    const ok = await fetch(url, { headers });
    assert.equal(ok.status, 200);
    assert.ok((await ok.json()).couriers.length > 0);
    const bad = await fetch(`${base}/api/admin/courier-performance?period=week&date=2026-12-16`, { headers });
    assert.equal(bad.status, 400);
  });
});
