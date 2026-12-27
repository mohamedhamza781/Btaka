import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("A refund is sent to the number the customer typed", () => {
  it("guards the customer's refund routes and validates the finance transfer", async () => {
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
    const json = { "Content-Type": "application/json" };
    try {
      // Only the order's own signed-in customer may read or set the refund account.
      assert.equal((await fetch(`${base}/api/b2c/orders/o1/refund`)).status, 401);
      assert.equal(
        (await fetch(`${base}/api/b2c/orders/o1/refund-account`, { method: "POST", headers: json, body: JSON.stringify({ account: "0599123456" }) })).status,
        401,
      );
      const transfer = (body: unknown, withCookie = true) =>
        fetch(`${base}/api/admin/refunds/r1/transfer`, {
          method: "POST",
          headers: { ...json, ...(withCookie ? { Cookie: cookie } : {}) },
          body: JSON.stringify(body),
        });
      assert.equal((await transfer({ extra: true })).status, 400);
      assert.equal((await transfer({}, false)).status, 401);
      // Valid input, but no database here: nothing to transfer.
      assert.equal((await transfer({})).status, 409);
    } finally {
      server.close();
    }
  });
});
