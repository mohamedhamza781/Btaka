import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("The pickup courier's fee is never left to a default", () => {
  it("rejects a pickup assignment with neither a fee nor the commission share, and allows one without a courier", async () => {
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
    const post = async (body: unknown) => {
      const res = await fetch(`${base}/api/admin/sorting`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any> };
    };
    try {
      const missing = await post({ orderIds: ["o1"], stage: "PICKUP_FOR_SORTING", courierId: "drv_1" });
      assert.equal(missing.status, 400);
      assert.match(String(missing.json.messageAr), /أجرة/);
      assert.equal((await post({ orderIds: ["o1"], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", driverFee: 0 })).status, 400);
      // Choosing the saved commission share is an explicit answer too.
      assert.notEqual((await post({ orderIds: ["o1"], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", useCommission: true })).status, 400);
      // With a fee, or with no courier named yet, the request is not refused for the fee.
      assert.notEqual((await post({ orderIds: ["o1"], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", driverFee: 4 })).status, 400);
      assert.notEqual((await post({ orderIds: ["o1"], stage: "PICKUP_FOR_SORTING" })).status, 400);
    } finally {
      server.close();
    }
  });
});
