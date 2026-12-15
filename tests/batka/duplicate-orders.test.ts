import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
});

after(() => server.close());

const at = (area: string) => ({ governorate: "GAZA", city: "c", area, neighborhood: area, details: "d" });
const order = (requestId?: string) => ({
  sender: { name: "A", phone: "0599111222", address: at("الرمال") },
  recipient: { name: "B", phone: "0599333444", address: at("تل الهوا") },
  parcelBrief: "p",
  serviceType: "STANDARD",
  scheduleType: "IMMEDIATE",
  paymentMethod: "BANK_CARD",
  receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
  ...(requestId ? { requestId } : {}),
});
const post = (body: unknown, cookie = "") =>
  fetch(`${base}/api/b2c/orders`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) });

async function ordersCreated(): Promise<number> {
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin", identifier: "ops@example.test", password: "123456" }),
  });
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
  return (await (await fetch(`${base}/api/admin/overview`, { headers: { Cookie: cookie } })).json()).b2cCount;
}

describe("Story 18: one order per request", () => {
  it("ac_18_1: a retried request returns the first order", async () => {
    const before = await ordersCreated();
    const first = await post(order("same-request-1"));
    assert.equal(first.status, 201);
    const second = await post(order("same-request-1"));
    assert.equal(second.status, 200);
    const a = await first.json();
    const b = await second.json();
    assert.equal(b.duplicate, true);
    assert.equal(b.order.orderId, a.order.orderId);
    assert.equal(await ordersCreated(), before + 1);
  });

  it("ac_18_1: simultaneous presses create one order", async () => {
    const before = await ordersCreated();
    const results = await Promise.all([1, 2, 3, 4].map(() => post(order("same-request-2"))));
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.ok(results.every((r) => [200, 201, 409].includes(r.status)));
    assert.equal(await ordersCreated(), before + 1);
  });

  it("ac_18_1: requests without an id still work, and different ids are different orders", async () => {
    const before = await ordersCreated();
    assert.equal((await post(order())).status, 201);
    assert.equal((await post(order("id-a"))).status, 201);
    assert.equal((await post(order("id-b"))).status, 201);
    assert.equal(await ordersCreated(), before + 3);
  });
});
