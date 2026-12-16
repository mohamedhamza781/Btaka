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

const post = (orderId: string, path: string, body: unknown, cookie = admin) =>
  send(`/api/admin/orders/${orderId}/${path}`, body, cookie);
const stage = (orderId: string, value: string, note?: string, cookie = admin) =>
  post(orderId, "stage", { stage: value, ...(note ? { note } : {}) }, cookie);

async function assignedOrder(): Promise<string> {
  const orderId = await placeOrder();
  assert.equal((await post(orderId, "payment-decision", { decision: "CONFIRMED" })).status, 200);
  assert.equal((await post(orderId, "ops-decision", { decision: "APPROVED" })).status, 200);
  const res = await send("/api/admin/dispatch", { orderId, courierId: "drv_1" }, admin);
  assert.equal(res.status, 200);
  return orderId;
}

describe("Story 26: staff record the delivery stage", () => {
  it("ac_26_1: moves forward and writes an audit entry", async () => {
    const orderId = await assignedOrder();
    assert.equal((await stage(orderId, "PARCEL_PICKED_UP")).status, 200);
    assert.equal((await stage(orderId, "DELIVERED")).status, 200);
    const overview = await (await fetch(`${base}/api/admin/overview`, { headers: { Cookie: admin } })).json();
    const entries = overview.auditEntries.filter(
      (e: { actionType: string; targetEntityId: string }) =>
        e.actionType === "ORDER_STAGE_SET" && e.targetEntityId === orderId,
    );
    assert.equal(entries.length, 2);
  });

  it("ac_26_2: refuses a step back, an unassigned order and a closed one", async () => {
    const unassigned = await placeOrder();
    assert.equal((await stage(unassigned, "DELIVERED")).status, 409);
    const orderId = await assignedOrder();
    assert.equal((await stage(orderId, "OUT_FOR_DELIVERY")).status, 200);
    assert.equal((await stage(orderId, "PARCEL_PICKED_UP")).status, 409);
    assert.equal((await stage(orderId, "OUT_FOR_DELIVERY")).status, 409);
    assert.equal((await stage(orderId, "DELIVERED")).status, 200);
    assert.equal((await stage(orderId, "DELIVERY_FAILED", "x")).status, 409);
    assert.equal((await stage(orderId, "DELIVERED", undefined, "")).status, 401);
  });

  it("ac_26_3: needs a reason for a failed delivery", async () => {
    const orderId = await assignedOrder();
    assert.equal((await stage(orderId, "DELIVERY_FAILED")).status, 400);
    assert.equal((await stage(orderId, "DELIVERY_FAILED", "No answer")).status, 200);
  });
});
