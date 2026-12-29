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

const register = (body: unknown) =>
  fetch(`${base}/api/auth/merchant-register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("Store self-registration", () => {
  it("accepts a complete request and waits for approval", async () => {
    const res = await register({
      name: "Test Store",
      email: "new-store@example.test",
      password: "longenough1",
      phone: "0599123456",
      bankName: "Bank of Palestine",
      bankAccountNumber: "123456",
    });
    assert.equal(res.status, 201);
    assert.equal(((await res.json()) as { ok: boolean }).ok, true);
  });

  it("requires the store phone", async () => {
    const res = await register({ name: "Test Store", email: "x@example.test", password: "longenough1" });
    assert.equal(res.status, 400);
  });

  it("rejects a malformed phone", async () => {
    const res = await register({ name: "Test Store", email: "y@example.test", password: "longenough1", phone: "abc" });
    assert.equal(res.status, 400);
  });
});
