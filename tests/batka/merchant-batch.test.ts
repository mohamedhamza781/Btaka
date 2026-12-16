import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
let merchant = "";
let admin = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  const login = async (role: string, identifier: string) =>
    ((await post("/api/auth/login", { role, identifier, password: "123456" })).headers.get("set-cookie") ?? "").split(";")[0];
  merchant = await login("merchant", "store@example.test");
  admin = await login("admin", "ops@example.test");
});

after(() => server.close());

function post(path: string, body: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

const place = (area: string) => ({ governorate: "GAZA", city: "Gaza", area, neighborhood: area, details: "St" });
const parcel = (name: string, brief = "Docs") => ({
  customer: { name, phone: "0599333444" },
  recipient: { name, phone: "0599333444", address: place("تل الهوا") },
  parcelBrief: brief,
});
const batch = (parcels: unknown[], requestId?: string) => ({
  pickupAddress: place("الرمال"),
  serviceType: "STANDARD",
  readinessStatus: "READY_FOR_PICKUP",
  paymentMethod: "BANK_CARD",
  receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
  ...(requestId ? { requestId } : {}),
  parcels,
});

describe("Story 30: several parcels in one merchant order", () => {
  it("ac_30_1 and 30_4: separate orders, one payment decision", async () => {
    const res = await post("/api/b2b/orders/batch", batch([parcel("A"), parcel("B")], "req-batch-1"), merchant);
    assert.equal(res.status, 201);
    const { orders } = await res.json();
    assert.equal(orders.length, 2);
    assert.notEqual(orders[0].trackingNumber, orders[1].trackingNumber);
    assert.equal(orders[0].batchId, orders[1].batchId);

    const retry = await post("/api/b2b/orders/batch", batch([parcel("A"), parcel("B")], "req-batch-1"), merchant);
    assert.equal((await retry.json()).duplicate, true);

    const decide = (orderId: string) =>
      post(`/api/admin/orders/${orderId}/payment-decision`, { decision: "CONFIRMED" }, admin);
    assert.equal((await decide(orders[0].orderId)).status, 200);
    assert.equal((await decide(orders[1].orderId)).status, 409);
  });

  it("ac_30_2: stores nothing when one parcel is invalid", async () => {
    const { b2bOrders } = await import("../../server/shared/store.ts");
    const before = b2bOrders.length;
    const res = await post("/api/b2b/orders/batch", batch([parcel("A"), parcel("B", " ")]), merchant);
    assert.equal(res.status, 400);
    assert.equal(b2bOrders.length, before);
  });

  it("ac_30_3: quotes every parcel and the total", async () => {
    const res = await post(
      "/api/b2b/quote",
      { pickupAddress: place("الرمال"), serviceType: "STANDARD", deliveries: [place("تل الهوا"), place("تل الهوا")] },
      merchant,
    );
    const body = await res.json();
    assert.equal(body.fees.length, 2);
    assert.equal(body.total, body.fees[0] * 2);
  });
});
