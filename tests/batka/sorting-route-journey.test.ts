import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode, overriding any .env file

/**
 * The sorting route of a standard parcel from the door of the API: a store or a customer sends it, Operations
 * route a courier to the sorting point and then a delivery courier by area, and an express parcel skips all
 * of it. The money and state rules of each step are covered in sorting-prisma-guards.test.ts.
 */

let server: Server;
let base = "";
let admin = "";
let merchant = "";
let courier = "";
let customer = "";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0];
const place = (area: string) => ({ governorate: "GAZA" as const, city: "غزة", area, neighborhood: area, details: "شارع 1" });

function call(method: string, path: string, body?: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const post = (path: string, body: unknown, cookie = "") => call("POST", path, body, cookie);

async function storeOrder(serviceType: "STANDARD" | "EXPRESS") {
  const res = await post(
    "/api/b2b/orders",
    {
      pickupAddress: place("الرمال"),
      serviceType,
      readinessStatus: "READY_FOR_PICKUP",
      customer: { name: "هدى", phone: "0599777888" },
      recipient: { name: "هدى", phone: "0599777888", address: place("النصر") },
      parcelBrief: "حذاء",
      paymentMethod: "BANK_CARD",
      receiptUrl: PNG,
    },
    merchant,
  );
  assert.equal(res.status, 201);
  const { order } = (await res.json()) as { order: { orderId: string } };
  assert.equal((await post(`/api/admin/orders/${order.orderId}/payment-decision`, { decision: "CONFIRMED" }, admin)).status, 200);
  return order.orderId;
}

const sorting = (body: Record<string, unknown>, cookie = admin) => post("/api/admin/sorting", body, cookie);
const storeView = async (orderId: string) => {
  const res = (await (await call("GET", "/api/b2b/orders", undefined, merchant)).json()) as {
    orders: { orderId: string; status: string; sortingStage?: string | null }[];
  };
  return res.orders.find((o) => o.orderId === orderId);
};

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  const login = async (role: string, identifier: string) =>
    cookieOf(await post("/api/auth/login", { role, identifier, password: "123456" }));
  admin = await login("admin", "ops@example.test");
  merchant = await login("merchant", "store@example.test");
  courier = await login("courier", "0500000003");
  const phone = "0593300001";
  await post("/api/auth/customer/send-otp", { phone });
  const verified = await post("/api/auth/customer/verify-otp", { phone, otp: "1234" });
  const { resetToken } = (await verified.json()) as { resetToken: string };
  customer = cookieOf(
    await post("/api/auth/customer/complete-profile", {
      phone,
      resetToken,
      name: "زبون",
      password: "12345678",
      governorate: "GAZA",
      area: "الرمال",
      details: "عنوان",
    }),
  );
  assert.ok(admin && merchant && courier && customer);
});

after(() => server.close());

describe("sorting route: a standard store parcel, step by step", () => {
  it("goes to the sorting point with one courier and is delivered by another, and the store sees each step", async () => {
    const orderId = await storeOrder("STANDARD");

    const pickup = await sorting({ orderIds: [orderId], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", driverFee: 8, hubName: "غزة" });
    assert.equal(pickup.status, 200);
    assert.equal((await storeView(orderId))?.sortingStage, "PICKUP_FOR_SORTING");

    const arrived = await sorting({ orderIds: [orderId], stage: "IN_SORTING_CENTER", hubName: "غزة" });
    assert.equal(arrived.status, 200);
    assert.equal((await storeView(orderId))?.sortingStage, "IN_SORTING_CENTER");

    const sorted = await sorting({ orderIds: [orderId], stage: "SORTED_FOR_DELIVERY", courierId: "drv_2", hubName: "غزة" });
    assert.equal(sorted.status, 200);
    const seen = await storeView(orderId);
    assert.equal(seen?.sortingStage, "SORTED_FOR_DELIVERY");
    assert.equal(seen?.status, "COURIER_ASSIGNED");
  });

  it("an express parcel never enters the route, and a mixed request moves only the standard one", async () => {
    const express = await storeOrder("EXPRESS");
    const standard = await storeOrder("STANDARD");
    const only = await sorting({ orderIds: [express], stage: "IN_SORTING_CENTER" });
    assert.equal(only.status, 409);

    const mixed = await sorting({ orderIds: [express, standard], stage: "IN_SORTING_CENTER" });
    assert.equal(mixed.status, 200);
    assert.deepEqual(((await mixed.json()) as { updatedIds: string[] }).updatedIds, [standard]);
    assert.equal((await storeView(express))?.sortingStage ?? null, null);
  });

  it("a customer's own standard parcel follows the same route as a store's", async () => {
    const res = await post(
      "/api/b2c/orders",
      {
        sender: { name: "أحمد", phone: "0593300001", address: place("الرمال") },
        recipient: { name: "سارة", phone: "0593300002", address: place("النصر") },
        parcelBrief: "كتاب",
        serviceType: "STANDARD",
        scheduleType: "IMMEDIATE",
        paymentMethod: "E_WALLET",
        receiptUrl: PNG,
      },
      customer,
    );
    assert.equal(res.status, 201);
    const { order } = (await res.json()) as { order: { orderId: string } };
    await post(`/api/admin/orders/${order.orderId}/payment-decision`, { decision: "CONFIRMED" }, admin);
    assert.equal((await sorting({ orderIds: [order.orderId], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", driverFee: 5 })).status, 200);
  });
});

describe("sorting route: refused by Operations' own rules", () => {
  it("a delivery courier is required to sort a parcel for delivery", async () => {
    const orderId = await storeOrder("STANDARD");
    const res = await sorting({ orderIds: [orderId], stage: "SORTED_FOR_DELIVERY" });
    assert.equal(res.status, 400);
  });

  it("the courier who carries the parcel to the sorting point needs a typed fee or the commission, never nothing", async () => {
    const orderId = await storeOrder("STANDARD");
    for (const extra of [{}, { driverFee: 0 }]) {
      const res = await sorting({ orderIds: [orderId], stage: "PICKUP_FOR_SORTING", courierId: "drv_1", ...extra });
      assert.equal(res.status, 400, JSON.stringify(extra));
    }
    // Without a courier the parcel only moves to the sorting stage, so no fee is asked for.
    assert.equal((await sorting({ orderIds: [orderId], stage: "PICKUP_FOR_SORTING" })).status, 200);
  });

  it("an unknown parcel is refused and an empty or oversized request is a bad request", async () => {
    assert.equal((await sorting({ orderIds: ["ord_nope"], stage: "IN_SORTING_CENTER" })).status, 409);
    assert.ok([400, 422].includes((await sorting({ orderIds: [], stage: "IN_SORTING_CENTER" })).status));
    assert.ok([400, 422].includes((await sorting({ orderIds: Array.from({ length: 101 }, (_, i) => `o${i}`), stage: "IN_SORTING_CENTER" })).status));
    assert.ok([400, 422].includes((await sorting({ orderIds: ["o1"], stage: "SOMEWHERE_ELSE" })).status));
  });
});

describe("sorting route: who may do what", () => {
  it("only staff move parcels through sorting", async () => {
    const orderId = await storeOrder("STANDARD");
    for (const [who, cookie] of [["a visitor", ""], ["a store", merchant], ["a customer", customer], ["a courier", courier]] as const) {
      const res = await sorting({ orderIds: [orderId], stage: "IN_SORTING_CENTER" }, cookie);
      assert.ok([401, 403].includes(res.status), `${who} got ${res.status}`);
    }
    assert.equal((await storeView(orderId))?.sortingStage ?? null, null);
  });

  it("a courier cannot hand over a parcel that is not theirs", async () => {
    assert.equal((await post("/api/courier/handover-sorting", { orderId: "ord_nope" }, courier)).status, 409);
    assert.equal((await post("/api/courier/handover-sorting", { orderId: "ord_nope" }, "")).status, 401);
    assert.ok([401, 403].includes((await post("/api/courier/handover-sorting", { orderId: "ord_nope" }, customer)).status));
  });
});
