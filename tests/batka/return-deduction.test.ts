import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("A returned parcel: Operations decide what to keep of the delivery fee", () => {
  it("accepts a deduction and rejects a negative amount or an unknown field", async () => {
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
    const post = (body: unknown) =>
      fetch(`${base}/api/admin/orders/none_1/return-to-sender`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
    try {
      assert.notEqual((await post({ deduction: 5 })).status, 400);
      assert.notEqual((await post({})).status, 400);
      assert.equal((await post({ deduction: -1 })).status, 400);
      assert.equal((await post({ deduction: 5, extra: true })).status, 400);
      assert.notEqual((await post({ deduction: 5, courierFee: 4 })).status, 400);
      assert.equal((await post({ courierFee: -2 })).status, 400);
      const setFee = (body: unknown) =>
        fetch(`${base}/api/admin/orders/none_1/return-courier-fee`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) });
      assert.equal((await setFee({ courierFee: -1 })).status, 400);
      assert.equal((await setFee({})).status, 400);
      assert.notEqual((await setFee({ courierFee: 6 })).status, 400);
      const charge = (body: unknown) =>
        fetch(`${base}/api/admin/orders/none_1/return-charge`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) });
      assert.equal((await charge({ amount: 0 })).status, 400);
      assert.equal((await charge({ amount: -3 })).status, 400);
      assert.equal((await charge({ amount: 5, extra: 1 })).status, 400);
      assert.notEqual((await charge({ amount: 5 })).status, 400);
      const decide = (body: unknown) =>
        fetch(`${base}/api/admin/refunds/r1/decision`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) });
      assert.equal((await decide({ status: "APPROVED", amount: 10, courierFee: -1 })).status, 400);
      assert.notEqual((await decide({ status: "APPROVED", amount: 10, courierFee: 5 })).status, 400);
    } finally {
      server.close();
    }
  });
});
