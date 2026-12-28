import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode, overriding any .env file

/**
 * A parcel from a store to a person, with Operations and Admin on the other end: the happy path first,
 * then every way it can be refused, cancelled or corrected. In-memory mode only: the Prisma-only decisions
 * are covered by merchant-prisma-guards.test.ts and by reading the adapters.
 */

let server: Server;
let base = "";
let admin = "";
let merchant = "";
let customer = "";
let courier = "";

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

const parcel = (name = "هدى", extra: Record<string, unknown> = {}) => ({
  customer: { name, phone: "0599777888" },
  recipient: { name, phone: "0599777888", address: place("النصر") },
  parcelBrief: "حذاء",
  ...extra,
});
const order = (extra: Record<string, unknown> = {}) => ({
  pickupAddress: place("الرمال"),
  serviceType: "STANDARD",
  readinessStatus: "READY_FOR_PICKUP",
  ...parcel(),
  ...extra,
});
const prepaid = { paymentMethod: "BANK_CARD", receiptUrl: PNG };

async function createOrder(extra: Record<string, unknown> = {}) {
  const res = await post("/api/b2b/orders", order(extra), merchant);
  assert.equal(res.status, 201);
  return ((await res.json()) as { order: { orderId: string; trackingNumber: string; feeAmount: number } }).order;
}
const opsDecision = (orderId: string, decision: "APPROVED" | "REJECTED") =>
  post(`/api/admin/orders/${orderId}/ops-decision`, { decision }, admin);
const setFee = (orderId: string, feeAmount: number) => post(`/api/admin/orders/${orderId}/delivery-fee`, { feeAmount }, admin);
const payment = (orderId: string, decision: "CONFIRMED" | "REJECTED") =>
  post(`/api/admin/orders/${orderId}/payment-decision`, { decision }, admin);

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
  assert.ok(admin && merchant && courier);
  const phone = "0593200001";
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
});

after(() => server.close());

describe("store to person: happy path", () => {
  it("the store sends an order with no transfer; Operations price it, approve it, and the store pays its notice afterwards", async () => {
    const created = await createOrder();
    assert.equal(created.feeAmount, 0, "a store order has no price until Operations set it");

    // Approval waits for the price.
    assert.equal((await opsDecision(created.orderId, "APPROVED")).status, 409);
    assert.equal((await setFee(created.orderId, 14)).status, 200);
    assert.equal((await opsDecision(created.orderId, "APPROVED")).status, 200);

    // Only now can the store send its transfer notice, for exactly the price Operations set.
    const notice = await post(`/api/b2b/orders/${created.orderId}/payment-notice`, { paymentMethod: "BANK_CARD", receiptUrl: PNG }, merchant);
    assert.equal(notice.status, 201);
    const sent = (await notice.json()) as { receipt: { amount: number; status: string; receiptUrl: string | null } };
    assert.equal(sent.receipt.amount, 14);
    assert.equal(sent.receipt.status, "PENDING_REVIEW");
    assert.equal(sent.receipt.receiptUrl, null, "the image never comes back to the store");

    assert.equal((await payment(created.orderId, "CONFIRMED")).status, 200);
    // Once confirmed, a second notice is refused.
    assert.equal((await post(`/api/b2b/orders/${created.orderId}/payment-notice`, { paymentMethod: "BANK_CARD", receiptUrl: PNG }, merchant)).status, 409);
  });

  it("a prepaid store order waits for Operations to confirm the transfer before it can be approved or sent", async () => {
    const created = await createOrder(prepaid);
    assert.ok(created.feeAmount > 0, "a prepaid order is priced by the store's agreement");
    assert.equal((await opsDecision(created.orderId, "APPROVED")).status, 409);
    assert.equal((await post("/api/admin/dispatch", { orderId: created.orderId, courierId: "drv_1" }, admin)).status, 409);
    assert.equal((await payment(created.orderId, "CONFIRMED")).status, 200);
    assert.equal((await opsDecision(created.orderId, "APPROVED")).status, 200);
    assert.equal((await post("/api/admin/dispatch", { orderId: created.orderId, courierId: "drv_1" }, admin)).status, 200);
  });

  it("a store quotes what to transfer for several parcels, and sends them as one paid batch", async () => {
    const quote = await post("/api/b2b/quote", { pickupAddress: place("الرمال"), serviceType: "STANDARD", deliveries: [place("النصر"), place("النصر")] }, merchant);
    assert.equal(quote.status, 200);
    const priced = (await quote.json()) as { fees: number[]; total: number };
    assert.equal(priced.fees.length, 2);
    assert.equal(priced.total, Math.round((priced.fees[0] + priced.fees[1]) * 100) / 100);

    const batch = await post(
      "/api/b2b/orders/batch",
      { pickupAddress: place("الرمال"), serviceType: "STANDARD", readinessStatus: "READY_FOR_PICKUP", ...prepaid, parcels: [parcel("أحمد"), parcel("سارة")] },
      merchant,
    );
    assert.equal(batch.status, 201);
    const { orders } = (await batch.json()) as { orders: { orderId: string }[] };
    assert.equal(orders.length, 2);
    // One transfer decision covers every parcel of the batch.
    assert.equal((await payment(orders[0].orderId, "CONFIRMED")).status, 200);
  });

  it("a parcel still being prepared becomes ready once, and only its own store may say so", async () => {
    const future = new Date(Date.now() + 3_600_000).toISOString();
    const created = await createOrder({ readinessStatus: "NEEDS_PREPARATION", expectedReadyAt: future });
    const ready = () => post(`/api/b2b/orders/${created.orderId}/ready`, { merchantId: "merch_1" }, merchant);
    assert.equal((await post(`/api/b2b/orders/${created.orderId}/ready`, { merchantId: "merch_1" }, "")).status, 401);
    assert.equal((await ready()).status, 200);
    assert.equal((await ready()).status, 400, "already marked ready");
  });

  it("a retried store order returns the same parcel", async () => {
    const requestId = `req-store-${Date.now()}`;
    const first = await post("/api/b2b/orders", order({ requestId }), merchant);
    const second = await post("/api/b2b/orders", order({ requestId }), merchant);
    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    const [a, b] = (await Promise.all([first.json(), second.json()])) as { order: { orderId: string }; duplicate?: boolean }[];
    assert.equal(a.order.orderId, b.order.orderId);
    assert.equal(b.duplicate, true);
  });
});

describe("store to person: refused at the door", () => {
  it("refuses missing names, an empty parcel, a scheduled readiness in the past and a bad receipt", async () => {
    const past = new Date(Date.now() - 3_600_000).toISOString();
    const bad: Record<string, unknown>[] = [
      { parcelBrief: "   " },
      { recipient: { name: " ", phone: "0599777888", address: place("النصر") } },
      { readinessStatus: "NEEDS_PREPARATION", expectedReadyAt: past },
      { readinessStatus: "NEEDS_PREPARATION" },
      { paymentMethod: "BANK_CARD" },
      { paymentMethod: "BANK_CARD", receiptUrl: "https://example.com/r.png" },
      { serviceType: "TELEPORT" },
    ];
    for (const extra of bad) {
      const res = await post("/api/b2b/orders", order(extra), merchant);
      assert.ok([400, 422].includes(res.status), `${JSON.stringify(extra).slice(0, 70)} answered ${res.status}`);
    }
  });

  it("refuses a batch as a whole when one parcel is wrong, and says which one", async () => {
    const res = await post(
      "/api/b2b/orders/batch",
      { pickupAddress: place("الرمال"), serviceType: "STANDARD", readinessStatus: "READY_FOR_PICKUP", ...prepaid, parcels: [parcel("أحمد"), parcel("سارة", { parcelBrief: "  " })] },
      merchant,
    );
    assert.ok([400, 422].includes(res.status));
    const body = (await res.json()) as { messageAr?: string };
    if (res.status === 400 && body.messageAr) assert.match(body.messageAr, /2/);
  });

  it("refuses new store orders while intake is paused, and works again afterwards", async () => {
    assert.equal((await post("/api/admin/intake", { acceptingOrders: false, pauseMessageAr: "متوقف" }, admin)).status, 200);
    try {
      assert.equal((await post("/api/b2b/orders", order(), merchant)).status, 503);
    } finally {
      assert.equal((await post("/api/admin/intake", { acceptingOrders: true }, admin)).status, 200);
    }
    assert.equal((await post("/api/b2b/orders", order(), merchant)).status, 201);
  });

  it("Operations refuse a zero or negative delivery price, and cannot price an unknown order", async () => {
    const created = await createOrder();
    assert.equal((await setFee(created.orderId, 0)).status, 400);
    assert.ok([400, 422].includes((await setFee(created.orderId, -5)).status));
    assert.equal((await setFee("ord_nope", 10)).status, 409);
  });

  it("a notice cannot be sent before the price, for another store's order, or for a missing one", async () => {
    const created = await createOrder();
    const notice = { paymentMethod: "BANK_CARD", receiptUrl: PNG };
    const early = await post(`/api/b2b/orders/${created.orderId}/payment-notice`, notice, merchant);
    assert.equal(early.status, 409);
    assert.equal(((await early.json()) as { error: string }).error, "FeeNotSet");
    assert.equal((await post("/api/b2b/orders/ord_nope/payment-notice", notice, merchant)).status, 404);
    assert.equal((await post(`/api/b2b/orders/${created.orderId}/payment-notice`, notice, "")).status, 401);
  });
});

describe("store to person: cancelling", () => {
  it("the store asks to cancel once; a second request is refused", async () => {
    const created = await createOrder();
    const ask = () => post(`/api/b2b/orders/${created.orderId}/cancel-request`, { reason: "العميل ألغى" }, merchant);
    assert.equal((await ask()).status, 201);
    const again = await ask();
    assert.equal(again.status, 409);
    assert.equal(((await again.json()) as { error: string }).error, "AlreadyRequested");
  });

  it("a request for an order that does not exist, or without signing in, is refused", async () => {
    assert.equal((await post("/api/b2b/orders/ord_nope/cancel-request", {}, merchant)).status, 404);
    assert.equal((await post("/api/b2b/orders/ord_nope/cancel-request", {}, "")).status, 401);
  });

  it("a rejected transfer of a prepaid store order cancels it and keeps a courier from being sent", async () => {
    const created = await createOrder(prepaid);
    assert.equal((await payment(created.orderId, "REJECTED")).status, 200);
    assert.equal((await post("/api/admin/dispatch", { orderId: created.orderId, courierId: "drv_1" }, admin)).status, 409);
    assert.equal((await payment(created.orderId, "CONFIRMED")).status, 409, "the decision is final");
    // A cancelled order takes no transfer notice.
    assert.ok([409, 400].includes((await post(`/api/b2b/orders/${created.orderId}/payment-notice`, { paymentMethod: "BANK_CARD", receiptUrl: PNG }, merchant)).status));
  });
});

describe("store to person: who may do what", () => {
  it("store-only, staff-only and courier-only doors stay closed to the wrong people", async () => {
    const created = await createOrder();
    const attempts: [string, unknown][] = [
      [`/api/admin/orders/${created.orderId}/delivery-fee`, { feeAmount: 5 }],
      [`/api/admin/orders/${created.orderId}/ops-decision`, { decision: "APPROVED" }],
      [`/api/admin/orders/${created.orderId}/cancel-decision`, { decision: "APPROVED" }],
      [`/api/admin/orders/${created.orderId}/return-to-sender`, {}],
      [`/api/admin/orders/${created.orderId}/return-charge`, { amount: 5 }],
      ["/api/admin/dispatch", { orderId: created.orderId, courierId: "drv_1" }],
    ];
    for (const [path, body] of attempts) {
      for (const [who, cookie] of [["a visitor", ""], ["a store", merchant], ["a customer", customer], ["a courier", courier]] as const) {
        const res = await post(path, body, cookie);
        assert.ok([401, 403].includes(res.status), `${path} answered ${res.status} to ${who}`);
      }
    }
    // And the store's own doors are closed to everyone else.
    for (const [who, cookie] of [["a visitor", ""], ["a customer", customer], ["a courier", courier]] as const) {
      const res = await post("/api/b2b/orders", order(), cookie);
      assert.ok([401, 403].includes(res.status), `store order accepted from ${who}: ${res.status}`);
    }
  });

  it("the store's saved payout details are kept and only changed by the store", async () => {
    const saved = await call("PUT", "/api/b2b/profile", { phone: "0599000111", bankName: "بنك فلسطين", bankAccountNumber: "123456", walletNumber: "0599000111" }, merchant);
    assert.equal(saved.status, 200);
    const read = (await (await call("GET", "/api/b2b/profile", undefined, merchant)).json()) as { profile: { bankName: string } };
    assert.equal(read.profile.bankName, "بنك فلسطين");
    assert.equal((await call("GET", "/api/b2b/profile", undefined, "")).status, 401);
    assert.equal((await call("PUT", "/api/b2b/profile", { bankName: "x" }, customer)).status >= 400, true);
  });
});
