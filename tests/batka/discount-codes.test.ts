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
  const res = await post("/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" });
  admin = (res.headers.get("set-cookie") ?? "").split(";")[0];
});

after(() => server.close());

function post(path: string, body: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

const address = { governorate: "GAZA", city: "غزة", area: "الرمال", neighborhood: "x", details: "شارع" };
const order = (extra: Record<string, unknown> = {}, phone = "0599000001") => ({
  sender: { name: "مرسل", phone, address },
  recipient: { name: "مستلم", phone: "0599000002", address: { ...address, area: "الشجاعية" } },
  parcelBrief: "كتب",
  serviceType: "STANDARD",
  scheduleType: "IMMEDIATE",
  ...extra,
});
const quote = async (code?: string, phone?: string) => {
  const res = await post("/api/b2c/quote", order(code ? { discountCode: code } : {}, phone));
  return { status: res.status, body: await res.json() };
};
const create = (code: string, phone: string) =>
  post("/api/b2c/orders", order({ discountCode: code, paymentMethod: "BANK_CARD", receiptUrl: "data:image/png;base64,iVBORw0KGgo=" }, phone));
const newCode = (body: Record<string, unknown>, who = admin) => post("/api/admin/discounts", body, who);

describe("Story 37: discount codes", () => {
  it("ac_37_1: staff create a code; codes are unique and upper case", async () => {
    const res = await newCode({ code: "eid10", kind: "PERCENT", value: 10 });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).discount.code, "EID10");
    assert.equal((await newCode({ code: "EID10", kind: "PERCENT", value: 10 })).status, 409);
    assert.equal((await newCode({ code: "BAD", kind: "PERCENT", value: 150 })).status, 400);
  });

  it("ac_37_9: a customer cannot create or list codes", async () => {
    assert.equal((await newCode({ code: "HACK", kind: "FIXED", value: 5 }, "")).status, 401);
    assert.equal((await fetch(`${base}/api/admin/discounts`)).status, 401);
  });

  it("ac_37_2: a valid code lowers the quote", async () => {
    const plain = (await quote()).body.quote.feeAmount;
    const { body } = await quote("eid10");
    assert.equal(body.quote.originalFee, plain);
    assert.equal(body.quote.discountAmount, Math.round(plain * 10) / 100);
    assert.equal(body.quote.feeAmount, Math.round((plain - body.quote.discountAmount) * 100) / 100);
  });

  it("ac_37_3: unknown, off and below-minimum codes are refused", async () => {
    const unknown = await quote("NOPE");
    assert.equal(unknown.status, 400);
    assert.equal(unknown.body.error, "InvalidDiscount");
    const made = await (await newCode({ code: "BIGONLY", kind: "FIXED", value: 3, minFee: 100000 })).json();
    assert.equal((await quote("BIGONLY")).status, 400);
    await newCode({ code: "SWITCHED", kind: "FIXED", value: 2 });
    const list = (await (await fetch(`${base}/api/admin/discounts`, { headers: { Cookie: admin } })).json()).discounts;
    const id = list.find((d: { code: string }) => d.code === "SWITCHED").id;
    const off = await fetch(`${base}/api/admin/discounts/${id}/active`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(off.status, 200);
    assert.equal((await quote("SWITCHED")).status, 400);
    assert.ok(made.ok);
  });

  it("ac_37_3: a fixed discount never exceeds the fee", async () => {
    await newCode({ code: "HUGE", kind: "FIXED", value: 100000 });
    const { body } = await quote("HUGE");
    assert.equal(body.quote.feeAmount, 0);
  });

  it("ac_37_4/37_5/37_6: the order keeps the discount and the limit holds", async () => {
    await newCode({ code: "ONCE", kind: "PERCENT", value: 20, maxUses: 1 });
    const first = await create("ONCE", "0599111001");
    assert.equal(first.status, 201);
    const body = await first.json();
    assert.equal(body.order.quote.discountCode, "ONCE");
    assert.ok(body.order.quote.discountAmount > 0);
    assert.equal(body.receipt.amount, body.order.quote.feeAmount);
    const second = await create("ONCE", "0599111002");
    assert.equal(second.status, 400);
    assert.equal((await second.json()).error, "InvalidDiscount");
  });

  it("ac_37_3: the same customer cannot use a code twice", async () => {
    await newCode({ code: "PERSON", kind: "PERCENT", value: 5 });
    assert.equal((await create("PERSON", "0599222001")).status, 201);
    assert.equal((await create("PERSON", "0599222001")).status, 400);
    assert.equal((await create("PERSON", "0599222002")).status, 201);
  });
});
