import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

const area = (a: string) => ({ governorate: "GAZA", city: "Gaza", area: a, neighborhood: a, details: "St 1" });

describe("A store asks Operations to cancel an order before a courier accepts it", () => {
  it("queues one request, refuses a second, and answers 404 for an unknown order", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;
    const login = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "merchant", identifier: "store@example.test", password: "123456" }),
    });
    const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const post = async (path: string, body: unknown) => {
      const res = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any> };
    };
    try {
      const created = await post("/api/b2b/orders", {
        customer: { name: "Sami", phone: "" },
        recipient: { name: "Huda", phone: "0599777888", address: area("Nasser") },
        pickupAddress: area("Rimal"),
        parcelBrief: "Shoes",
        serviceType: "STANDARD",
        readinessStatus: "READY_FOR_PICKUP",
      });
      const orderId = created.json.order.orderId as string;

      const first = await post(`/api/b2b/orders/${orderId}/cancel-request`, { reason: "Wrong address" });
      assert.equal(first.status, 201);
      assert.equal(first.json.ok, true);

      const again = await post(`/api/b2b/orders/${orderId}/cancel-request`, {});
      assert.equal(again.status, 409);
      assert.equal(again.json.error, "AlreadyRequested");

      assert.equal((await post("/api/b2b/orders/no_such_order/cancel-request", {})).status, 404);
      assert.equal((await post(`/api/b2b/orders/${orderId}/cancel-request`, { reason: "x".repeat(301) })).status, 400);
    } finally {
      server.close();
    }
  });
});
