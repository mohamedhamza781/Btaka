import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

const RECEIPT = "data:image/png;base64,iVBORw0KGgo=";
const area = (a: string) => ({ governorate: "GAZA", city: "Gaza", area: a, neighborhood: a, details: "St 1" });

describe("store payment notice per order", () => {
  it("uploads a notice only for the store's own priced order and queues it for review", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;

    const call = async (path: string, body: unknown, cookie: string, method = "POST") => {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { res, json: (await res.json().catch(() => ({}))) as Record<string, any> };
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
      assert.equal(created.res.status, 201);
      const orderId = created.json.order.orderId as string;
      const notice = { paymentMethod: "BANK_CARD", receiptUrl: RECEIPT };

      const beforeFee = await call(`/api/b2b/orders/${orderId}/payment-notice`, notice, merchant);
      assert.equal(beforeFee.res.status, 409);
      assert.equal(beforeFee.json.error, "FeeNotSet");

      const priced = await call(`/api/admin/orders/${orderId}/delivery-fee`, { feeAmount: 14 }, ops);
      assert.equal(priced.res.status, 200);

      const notImage = await call(
        `/api/b2b/orders/${orderId}/payment-notice`,
        { paymentMethod: "BANK_CARD", receiptUrl: "javascript:alert(1)" },
        merchant,
      );
      assert.ok(notImage.res.status >= 400);

      const anonymous = await call(`/api/b2b/orders/${orderId}/payment-notice`, notice, "");
      assert.equal(anonymous.res.status, 401);

      const missing = await call(`/api/b2b/orders/none/payment-notice`, notice, merchant);
      assert.equal(missing.res.status, 404);

      const ok = await call(`/api/b2b/orders/${orderId}/payment-notice`, notice, merchant);
      assert.equal(ok.res.status, 201);
      assert.equal(ok.json.receipt.status, "PENDING_REVIEW");
      assert.equal(ok.json.receipt.amount, 14);
      assert.equal(ok.json.receipt.receiptUrl, null);

      const listed = await fetch(`${base}/api/b2b/orders?merchantId=merch_1`, { headers: { Cookie: merchant } });
      const row = ((await listed.json()) as { orders: Array<{ orderId: string; receipt?: { status: string; receiptUrl: string | null } }> }).orders.find(
        (o) => o.orderId === orderId,
      );
      assert.equal(row?.receipt?.status, "PENDING_REVIEW");
      assert.equal(row?.receipt?.receiptUrl, null);

      const confirmed = await call(`/api/admin/orders/${orderId}/payment-decision`, { decision: "CONFIRMED" }, ops);
      assert.equal(confirmed.res.status, 200);
      const again = await call(`/api/b2b/orders/${orderId}/payment-notice`, notice, merchant);
      assert.equal(again.res.status, 409);
    } finally {
      server.close();
    }
  });
});
