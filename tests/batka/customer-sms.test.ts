import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("Staff SMS to customers", () => {
  it("validates the request, and refuses to send without an SMS provider", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;
    const login = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "admin", identifier: "ops@example.test", password: "123456" }),
    });
    const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const post = (body: unknown, withCookie = true) =>
      fetch(`${base}/api/admin/customers/sms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(withCookie ? { Cookie: cookie } : {}) },
        body: JSON.stringify(body),
      });
    try {
      assert.equal((await post({ customerIds: [], message: "hello" })).status, 400);
      assert.equal((await post({ customerIds: ["c1"], message: "   " })).status, 400);
      assert.equal((await post({ customerIds: ["c1"], message: "x".repeat(451) })).status, 400);
      assert.equal((await post({ customerIds: ["c1"], message: "hi", extra: 1 })).status, 400);
      // Valid input, but no provider or database here: the service is reported unavailable.
      assert.equal((await post({ customerIds: ["c1"], message: "hi" })).status, 503);
      assert.equal((await post({ customerIds: ["c1"], message: "hi" }, false)).status, 401);
    } finally {
      server.close();
    }
  });
});
