import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
const cookies: Record<string, string> = {};
const orderId = "ord_10258"; // assigned to the courier named أحمد خالد (drv_1)

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  const login = async (role: string, identifier: string) =>
    ((await post("/api/auth/login", { role, identifier, password: "123456" })).headers.get("set-cookie") ?? "").split(";")[0];
  cookies.courier = await login("courier", "0500000003");
  cookies.admin = await login("admin", "ops@example.test");
  cookies.merchant = await login("merchant", "store@example.test");
});

after(() => server.close());

function post(path: string, body: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

const get = (path: string, who: string) => fetch(`${base}${path}`, { headers: { Cookie: cookies[who] } });
const deduct = (body: unknown, who = "admin", order = orderId) =>
  post(`/api/admin/orders/${order}/courier-deduction`, body, cookies[who]);
const good = { reason: "DAMAGED", amount: 12.5, note: "زجاج مكسور عند التسليم" };

describe("Story 35: courier deductions", () => {
  it("ac_35_4: refuses zero, a missing note and an order without a courier", async () => {
    assert.equal((await deduct({ ...good, amount: 0 })).status, 400);
    assert.equal((await deduct({ ...good, note: "" })).status, 400);
    assert.equal((await deduct({ ...good, reason: "BORED" })).status, 400);
    assert.equal((await deduct(good, "admin", "ord_unknown")).status, 409);
  });

  it("ac_35_7: couriers and merchants cannot record one", async () => {
    assert.equal((await deduct(good, "courier")).status, 401);
    assert.equal((await deduct(good, "merchant")).status, 401);
  });

  it("ac_35_1/35_2/35_5: staff record it and the courier sees it in the wallet", async () => {
    const res = await deduct(good);
    assert.equal(res.status, 201);
    const { deduction } = await res.json();
    assert.equal(deduction.courierId, "drv_1");
    assert.equal(deduction.trackingNumber, "BTK-2026-10258");

    const wallet = (await (await get("/api/courier/dashboard", "courier")).json()).wallet;
    assert.equal(wallet.deductedTotal, 12.5);
    assert.equal(wallet.earningsBalance, -12.5); // a debt carries forward
    assert.equal(wallet.deductions[0].note, good.note);

    const overview = await (await get("/api/admin/overview", "admin")).json();
    const row = overview.couriers.find((c: { courierId: string }) => c.courierId === "drv_1");
    assert.equal(row.deductedTotal, 12.5);
    assert.equal(row.balanceDue, 0); // never shown below zero (35.3)
  });

  it("ac_35_6: a void removes it from the balance once", async () => {
    const list = await (await get(`/api/admin/orders/${orderId}/courier-deductions`, "admin")).json();
    const id = list.deductions[0].id;
    const path = `/api/admin/orders/${orderId}/courier-deduction/${id}/void`;
    assert.equal((await post(path, {}, cookies.admin)).status, 200);
    assert.equal((await post(path, {}, cookies.admin)).status, 409);
    const wallet = (await (await get("/api/courier/dashboard", "courier")).json()).wallet;
    assert.equal(wallet.deductedTotal, 0);
    assert.ok(wallet.deductions[0].voidedAt);
  });
});
