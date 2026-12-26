import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
let adminCookie = "";
let merchantCookie = "";

function cookieOf(res: Response): string {
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function req(method: string, path: string, body?: unknown, cookie = adminCookie) {
  return fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;

  adminCookie = cookieOf(
    await req("POST", "/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" }, ""),
  );
  merchantCookie = cookieOf(
    await req("POST", "/api/auth/login", { role: "merchant", identifier: "store@example.test", password: "123456" }, ""),
  );
});

after(() => server.close());

describe("B2B Sorting Center & Express Bypass", () => {
  it("moves standard merchant batch orders through sorting and assigns by area, while express skips sorting", async () => {
    const addr = (area: string) => ({ governorate: "GAZA", city: "غزة", area, neighborhood: area, details: "d" });

    // Create a standard batch of 2 parcels for 2 different areas
    const batchRes = await req(
      "POST",
      "/api/b2b/orders/batch",
      {
        pickupAddress: addr("الرمال"),
        serviceType: "STANDARD",
        readinessStatus: "READY_FOR_PICKUP",
        paymentMethod: "BANK_CARD",
        receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
        parcels: [
          {
            customer: { name: "زبون 1", phone: "0599111001" },
            recipient: { name: "زبون 1", phone: "0599111001", address: addr("خانيونس — البلد") },
            parcelBrief: "طرد 1",
          },
          {
            customer: { name: "زبون 2", phone: "0599111002" },
            recipient: { name: "زبون 2", phone: "0599111002", address: addr("تل الهوا") },
            parcelBrief: "طرد 2",
          },
        ],
      },
      merchantCookie,
    );
    assert.equal(batchRes.status, 201);
    const batchBody = await batchRes.json();
    const orderIds = (batchBody.orders as Array<{ orderId: string }>).map((o) => o.orderId);
    assert.equal(orderIds.length, 2);

    // 0. Default hubs exist in overview and staff can add a new sorting hub
    const ov = await (await req("GET", "/api/admin/overview")).json();
    assert.equal(ov.sortingHubs.some((h: { name: string }) => h.name === "غزة"), true);
    assert.equal(ov.sortingHubs.some((h: { name: string }) => h.name === "خانيونس"), true);
    assert.equal(ov.sortingHubs.some((h: { name: string }) => h.name === "الوسطى"), true);

    const newHub = await req("POST", "/api/admin/sorting-hubs", { name: "شمال غزة", governorate: "NORTH_GAZA" });
    assert.equal(newHub.status, 201);

    // 1. Move to PICKUP_FOR_SORTING with hubName & pickup courier drv_1
    const s1 = await req("POST", "/api/admin/sorting", {
      orderIds,
      stage: "PICKUP_FOR_SORTING",
      courierId: "drv_1",
      hubName: "خانيونس",
      driverFee: 8,
    });
    assert.equal(s1.status, 200);
    const s1Body = await s1.json();
    assert.equal(s1Body.stage, "PICKUP_FOR_SORTING");
    assert.equal(s1Body.hubName, "خانيونس");
    assert.equal(s1Body.updatedIds.length, 2);

    // 2. Confirm arrival at sorting center
    const s2 = await req("POST", "/api/admin/sorting", {
      orderIds,
      stage: "IN_SORTING_CENTER",
    });
    assert.equal(s2.status, 200);

    // 3. Assign area 1 to drv_1 and area 2 to drv_2
    const s3a = await req("POST", "/api/admin/sorting", {
      orderIds: [orderIds[0]],
      stage: "SORTED_FOR_DELIVERY",
      courierId: "drv_1",
    });
    assert.equal(s3a.status, 200);

    const s3b = await req("POST", "/api/admin/sorting", {
      orderIds: [orderIds[1]],
      stage: "SORTED_FOR_DELIVERY",
      courierId: "drv_2",
    });
    assert.equal(s3b.status, 200);

    // Create an EXPRESS merchant order (skips sorting)
    const expRes = await req(
      "POST",
      "/api/b2b/orders",
      {
        pickupAddress: addr("الرمال"),
        serviceType: "EXPRESS",
        readinessStatus: "READY_FOR_PICKUP",
        paymentMethod: "BANK_CARD",
        receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
        customer: { name: "سريع", phone: "0599111003" },
        recipient: { name: "سريع", phone: "0599111003", address: addr("تل الهوا") },
        parcelBrief: "طرد مستعجل",
      },
      merchantCookie,
    );
    assert.equal(expRes.status, 201);
    const expBody = await expRes.json();
    assert.equal(expBody.order.serviceType, "EXPRESS");

    // Express order cannot be pushed into sorting
    const expSort = await req("POST", "/api/admin/sorting", {
      orderIds: [expBody.order.orderId],
      stage: "PICKUP_FOR_SORTING",
    });
    assert.equal(expSort.status, 409);
  });
});
