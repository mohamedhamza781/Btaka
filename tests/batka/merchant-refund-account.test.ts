import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("A store's refund for a returned, paid parcel", () => {
  it("is limited to the signed-in store and validates the number it types", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;
    const json = { "Content-Type": "application/json" };
    try {
      // Without a session nothing is readable or writable.
      assert.equal((await fetch(`${base}/api/b2b/orders/o1/refund`)).status, 401);
      assert.equal(
        (await fetch(`${base}/api/b2b/orders/o1/refund-account`, { method: "POST", headers: json, body: JSON.stringify({ account: "0599123456" }) })).status,
        401,
      );
      const login = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ role: "merchant", identifier: "store@example.test", password: "123456" }),
      });
      const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      const post = (body: unknown) =>
        fetch(`${base}/api/b2b/orders/o1/refund-account`, { method: "POST", headers: { ...json, Cookie: cookie }, body: JSON.stringify(body) });
      assert.equal((await post({ account: "x" })).status, 400);
      assert.equal((await post({ account: "0599123456", extra: 1 })).status, 400);
      // Valid input for an order the store does not own is not found.
      assert.equal((await post({ account: "0599123456" })).status, 404);
    } finally {
      server.close();
    }
  });
});
