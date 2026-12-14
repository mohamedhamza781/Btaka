import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
let admin = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  const login = await send("/api/auth/login", {
    role: "admin",
    identifier: "ops@example.test",
    password: "123456",
  });
  admin = (login.headers.get("set-cookie") ?? "").split(";")[0];
});

after(() => server.close());

function send(path: string, body: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

const place = (area: string) => ({ governorate: "GAZA", city: "Gaza", area, neighborhood: area, details: "St" });
const receipt = "data:image/png;base64,iVBORw0KGgo=";

function order(receiptUrl?: string) {
  return {
    sender: { name: "A", phone: "0599111222", address: place("الرمال") },
    recipient: { name: "B", phone: "0599333444", address: place("تل الهوا") },
    parcelBrief: "Docs",
    serviceType: "STANDARD",
    scheduleType: "IMMEDIATE",
    paymentMethod: "BANK_CARD",
    ...(receiptUrl ? { receiptUrl } : {}),
  };
}

async function placeOrder(): Promise<string> {
  const res = await send("/api/b2c/orders", order(receipt));
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.receipt.status, "PENDING_REVIEW");
  return body.order.orderId;
}

const decide = (orderId: string, decision: string, cookie = admin) =>
  send(`/api/admin/orders/${orderId}/payment-decision`, { decision }, cookie);
const dispatch = (orderId: string) => send("/api/admin/dispatch", { orderId, courierId: "drv_1" }, admin);

describe("Story 10: manual transfer payment review", () => {
  it("ac_10_1: refuses an order without an uploaded receipt image", async () => {
    for (const receiptUrl of [undefined, "https://example.com/r.png", "data:image/svg+xml;base64,PHN2Zz4="]) {
      const res = await send("/api/b2c/orders", order(receiptUrl));
      assert.equal(res.status, 400, String(receiptUrl));
      assert.equal((await res.json()).error, "ReceiptRequired");
    }
  });

  it("ac_10_2: blocks approval and dispatch until the payment is confirmed", async () => {
    const orderId = await placeOrder();
    const approve = () =>
      send(`/api/admin/orders/${orderId}/ops-decision`, { decision: "APPROVED" }, admin);
    assert.equal((await approve()).status, 409);
    assert.equal((await dispatch(orderId)).status, 409);

    assert.equal((await decide(orderId, "CONFIRMED")).status, 200);
    assert.equal((await approve()).status, 200);
    assert.equal((await dispatch(orderId)).status, 200);
  });

  it("ac_10_3: cancels a rejected payment and decides only once", async () => {
    const orderId = await placeOrder();
    assert.equal((await decide(orderId, "REJECTED")).status, 200);
    assert.equal((await decide(orderId, "CONFIRMED")).status, 409);
    assert.equal((await dispatch(orderId)).status, 409);
  });

  it("ac_10_4: only signed-in staff decide, and the decision is audited", async () => {
    const orderId = await placeOrder();
    assert.equal((await decide(orderId, "CONFIRMED", "")).status, 401);
    assert.equal((await decide(orderId, "CONFIRMED")).status, 200);
    const overview = await (await fetch(`${base}/api/admin/overview`, { headers: { Cookie: admin } })).json();
    assert.ok(
      overview.auditEntries.some(
        (e: { actionType: string; targetEntityId: string }) =>
          e.actionType === "PAYMENT_CONFIRMED" && e.targetEntityId === orderId,
      ),
    );
  });
});
