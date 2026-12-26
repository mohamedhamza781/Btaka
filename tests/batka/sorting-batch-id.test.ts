import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("Orders handed to one courier together carry a batch id", () => {
  it("accepts a batch id on a sorting assignment and rejects an oversized one", async () => {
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
    try {
      const ok = await post({ orderIds: ["none_1", "none_2"], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", driverFee: 5, batchId: "batch-1" });
      assert.notEqual(ok.status, 400);
      const tooLong = await post({ orderIds: ["none_1"], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", driverFee: 5, batchId: "x".repeat(65) });
      assert.equal(tooLong.status, 400);
    } finally {
      server.close();
    }
  });
});
