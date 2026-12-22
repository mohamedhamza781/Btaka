import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { resolveZoneDistance, resolveZoneFee } from "../../server/modules/pricing/zone-fee.ts";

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
  const login = await send("POST", "/api/auth/login", {
    role: "admin",
    identifier: "ops@example.test",
    password: "123456",
  });
  admin = (login.headers.get("set-cookie") ?? "").split(";")[0];
});

after(() => server.close());

function send(method: string, path: string, body: unknown, cookie = admin) {
  return fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

async function quote(from: string, to: string, governorate = "GAZA", serviceType = "STANDARD") {
  const at = (area: string, gov: string) => ({ governorate: gov, city: "c", area, neighborhood: area, details: "d" });
  const res = await send("POST", "/api/b2c/quote", {
    sender: { name: "A", phone: "0599111222", address: at(from, "GAZA") },
    recipient: { name: "B", phone: "0599333444", address: at(to, governorate) },
    parcelBrief: "p",
    serviceType,
    scheduleType: "IMMEDIATE",
  });
  return (await res.json()).quote.feeAmount as number;
}

describe("Story 11: zone delivery pricing", () => {
  const zones = [{ name: "a", deliveryFee: 12 }, { name: "b", deliveryFee: 20 }, { name: "c" }];

  it("ac_11_1: a pair rule wins, then the higher zone fee, then nothing", () => {
    const rules = [{ fromZone: "a", toZone: "b", fixedFee: 15 }];
    assert.equal(resolveZoneFee(zones, rules, "b", "a", "STANDARD"), 15);
    assert.equal(resolveZoneFee(zones, [], "a", "b", "STANDARD"), 20);
    assert.equal(resolveZoneFee(zones, [], "c", "a", "EXPRESS"), 18);
    assert.equal(resolveZoneFee(zones, [], "c", "c", "STANDARD"), null);
  });

  it("ac_11_2: charges the flat base fee regardless of governorate", async () => {
    assert.equal(await quote("الرمال", "تل الهوا"), 10);
    assert.equal(await quote("الرمال", "رفح — وسط البلد", "RAFAH"), 10);
  });

  it("ac_11_3: applies the fee staff set from the dashboard", async () => {
    assert.equal((await send("PATCH", "/api/admin/zones/z2", { deliveryFee: 25 })).status, 200);
    assert.equal(await quote("الرمال", "تل الهوا"), 25);
    assert.equal(await quote("الرمال", "الشيخ رضوان"), 10);
    assert.equal(
      (await send("POST", "/api/admin/zone-pricing", { fromZone: "الرمال", toZone: "تل الهوا", fixedFee: 17 })).status,
      201,
    );
    assert.equal(await quote("تل الهوا", "الرمال"), 17);
  });

  it("ac_11_4: anonymous callers cannot change zone fees", async () => {
    assert.equal((await send("PATCH", "/api/admin/zones/z1", { deliveryFee: 1 }, "")).status, 401);
  });

  it("ac_11_5: stores and reflects pair price and approximate distanceKm in both directions", async () => {
    const rules = [{ fromZone: "السرايا", toZone: "الجندي", fixedFee: 10, distanceKm: 2.5 }];
    assert.equal(resolveZoneDistance(rules, "الجندي", "السرايا"), 2.5);
    assert.equal(resolveZoneDistance(rules, "الرمال", "السرايا"), null);

    const res1 = await send("POST", "/api/admin/zone-pricing", {
      fromZone: "السرايا",
      toZone: "الجندي",
      fixedFee: 10,
      distanceKm: 2.5,
    });
    assert.equal(res1.status, 201);

    const res2 = await send("POST", "/api/admin/zone-pricing", {
      fromZone: "السرايا",
      toZone: "تل الهوا - مخبز اليازجي",
      fixedFee: 12,
      distanceKm: 4.2,
    });
    assert.equal(res2.status, 201);

    const at = (area: string) => ({ governorate: "GAZA", city: "غزة", area, neighborhood: area, details: "d" });
    const qRes = await send("POST", "/api/b2c/quote", {
      sender: { name: "A", phone: "0599111222", address: at("السرايا") },
      recipient: { name: "B", phone: "0599333444", address: at("تل الهوا - مخبز اليازجي") },
      parcelBrief: "طرد",
      serviceType: "STANDARD",
      scheduleType: "IMMEDIATE",
    });
    const qData = await qRes.json();
    assert.equal(qData.ok, true);
    assert.equal(qData.quote.feeAmount, 12);
    assert.equal(qData.quote.distanceKm, 4.2);
    assert.equal(qData.quote.fixedZonePricing, true);
  });

  it("ac_11_6: admin/ops can update an active order area and automatically reprice it", async () => {
    const at = (area: string) => ({ governorate: "GAZA", city: "غزة", area, neighborhood: area, details: "d" });
    const created = await send("POST", "/api/b2c/orders", {
      sender: { name: "سالم", phone: "0599111222", address: at("السرايا") },
      recipient: { name: "أحمد", phone: "0599333444", address: at("الجندي") },
      parcelBrief: "طرد",
      serviceType: "STANDARD",
      scheduleType: "IMMEDIATE",
      paymentMethod: "E_WALLET",
      receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    const orderId = createdBody.order.orderId as string;
    assert.equal(createdBody.order.quote.feeAmount, 10);

    const unauth = await send("PATCH", `/api/admin/orders/${orderId}/address`, { deliveryArea: "تل الهوا - مخبز اليازجي" }, "");
    assert.equal(unauth.status, 401);

    const patched = await send("PATCH", `/api/admin/orders/${orderId}/address`, {
      deliveryArea: "تل الهوا - مخبز اليازجي",
      deliveryDetails: "بجانب المخبز",
    });
    assert.equal(patched.status, 200);
    const patchedBody = await patched.json();
    assert.equal(patchedBody.ok, true);
    assert.equal(patchedBody.updated.toArea, "تل الهوا - مخبز اليازجي");
    assert.equal(patchedBody.updated.feeAmount, 12);
    assert.equal(patchedBody.updated.distanceKm, 4.2);
  });
});
