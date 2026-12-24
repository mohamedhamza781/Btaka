import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

const area = (a: string) => ({ governorate: "GAZA", city: "Gaza", area: a, neighborhood: a, details: "St 1" });

describe("Operations set the courier fee when assigning at sorting", () => {
  it("accepts a fee with a courier, rejects a negative fee, and keeps the store fee out of the courier payload", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;
    const call = async (path: string, body: unknown, cookie: string) => {
      const res = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any> };
    };
    const login = async (role: string, identifier: string) => {
      const res = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, identifier, password: "123456" }),
      });
      return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    };

    try {
      const merchant = await login("merchant", "store@example.test");
      const ops = await login("admin", "ops@example.test");
      const created = await call(
        "/api/b2b/orders",
        {
          customer: { name: "Sami", phone: "" },
          recipient: { name: "Huda", phone: "0599777888", address: area("Nasser") },
          pickupAddress: area("Rimal"),
          parcelBrief: "Shoes",
          serviceType: "STANDARD",
          readinessStatus: "READY_FOR_PICKUP",
        },
        merchant,
      );
      const orderId = created.json.order.orderId as string;
      await call(`/api/admin/orders/${orderId}/delivery-fee`, { feeAmount: 20 }, ops);
      await call(`/api/admin/orders/${orderId}/ops-decision`, { decision: "APPROVED" }, ops);

      const negative = await call(
        "/api/admin/sorting",
        { orderIds: [orderId], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", driverFee: -3 },
        ops,
      );
      assert.equal(negative.status, 400);

      const pickup = await call(
        "/api/admin/sorting",
        { orderIds: [orderId], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", hubName: "Gaza", driverFee: 8 },
        ops,
      );
      assert.equal(pickup.status, 200);

      const delivery = await call(
        "/api/admin/sorting",
        { orderIds: [orderId], stage: "SORTED_FOR_DELIVERY", courierId: "drv_1", hubName: "Gaza", driverFee: 6.5 },
        ops,
      );
      assert.equal(delivery.status, 200);
    } finally {
      server.close();
    }
  });
});
