import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("A batch of sorting requests alerts the courier once", () => {
  it("accepts the notify and batchCount fields and rejects an invalid count", async () => {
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
    const post = async (body: unknown) =>
      fetch(`${base}/api/admin/sorting`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
    const base_ = { orderIds: ["none_1"], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", driverFee: 5, batchId: "b-1" };
    try {
      const ok = await post({ ...base_, notify: false, batchCount: 3 });
      assert.notEqual(ok.status, 400);
      const zero = await post({ ...base_, batchCount: 0 });
      assert.equal(zero.status, 400);
      const wrongType = await post({ ...base_, notify: "no" });
      assert.equal(wrongType.status, 400);
    } finally {
      server.close();
    }
  });
});
