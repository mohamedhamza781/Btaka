import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { syncOfflineMutations } from "../../server/modules/dispatch/courier-ops.ts";
import {
  canTransition,
  recordDeliveryFailure,
  requestOrCancelOrder,
  resolveDeliveryFailureByAdmin,
  type LifecycleOrder,
} from "../../server/modules/orders/lifecycle.ts";

process.env.DATABASE_URL = ""; // in-memory mode, overriding any .env file

/**
 * A person-to-person parcel from the customer's side, with Operations and Admin on the other end:
 * the happy path first, then every way the journey can be refused, cancelled or fail.
 * (In-memory mode: the Prisma-only decisions are covered by reading the adapters, not by this file.)
 */

let server: Server;
let base = "";
let admin = "";
let courier1 = "";
let courier2 = "";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0];
const at = (area: string) => ({ governorate: "GAZA" as const, city: "غزة", area, neighborhood: area, details: "شارع 1" });

function call(method: string, path: string, body?: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const post = (path: string, body: unknown, cookie = "") => call("POST", path, body, cookie);

let phoneSeed = 0;
const nextPhone = () => `05931${String(++phoneSeed).padStart(5, "0")}`;

async function signUp(phone: string): Promise<string> {
  await post("/api/auth/customer/send-otp", { phone });
  const verified = await post("/api/auth/customer/verify-otp", { phone, otp: "1234" });
  const { resetToken } = (await verified.json()) as { resetToken: string };
  const done = await post("/api/auth/customer/complete-profile", {
    phone,
    resetToken,
    name: "زبون",
    password: "12345678",
    governorate: "GAZA",
    area: "الرمال",
    details: "عنوان",
  });
  assert.equal(done.status, 200);
  return cookieOf(done);
}

function orderBody(senderPhone: string, recipientPhone = nextPhone(), extra: Record<string, unknown> = {}) {
  return {
    sender: { name: "المرسل", phone: senderPhone, address: at("السرايا") },
    recipient: { name: "المستلم", phone: recipientPhone, address: at("الجندي") },
    parcelBrief: "مستندات",
    serviceType: "STANDARD",
    scheduleType: "IMMEDIATE",
    paymentMethod: "E_WALLET",
    receiptUrl: PNG,
    ...extra,
  };
}

async function place(cookie: string, senderPhone: string, recipientPhone?: string) {
  const res = await post("/api/b2c/orders", orderBody(senderPhone, recipientPhone), cookie);
  assert.equal(res.status, 201);
  const body = (await res.json()) as { order: { orderId: string; trackingNumber: string; recipient: { phone: string } } };
  return body.order;
}

const track = async (trackingNumber: string, phone: string) => {
  const res = await call("GET", `/api/b2c/track?trackingNumber=${encodeURIComponent(trackingNumber)}&phone=${phone}`);
  return { status: res.status, body: (await res.json()) as { ok: boolean; order?: { status: string; receipt: { status: string }; courierDisplayName: string | null } } };
};
const payment = (orderId: string, decision: "CONFIRMED" | "REJECTED", note?: string) =>
  post(`/api/admin/orders/${orderId}/payment-decision`, { decision, ...(note ? { note } : {}) }, admin);

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  admin = cookieOf(await post("/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" }));
  courier1 = cookieOf(await post("/api/auth/login", { role: "courier", identifier: "0500000003", password: "123456" }));
  courier2 = cookieOf(await post("/api/auth/login", { role: "courier", identifier: "0599777666", password: "123456" }));
  assert.ok(admin && courier1 && courier2);
});

after(() => server.close());

describe("customer person-to-person journey: happy path", () => {
  it("places the order, Operations confirm the payment, the courier is sent, delivers, and both sides can track it", async () => {
    const phone = nextPhone();
    const cookie = await signUp(phone);
    const recipientPhone = nextPhone();
    const created = await place(cookie, phone, recipientPhone);

    // The sender and the recipient both follow the parcel with its number and their own phone.
    for (const who of [phone, recipientPhone]) {
      const seen = await track(created.trackingNumber, who);
      assert.equal(seen.status, 200);
      assert.equal(seen.body.order?.status, "AWAITING_COURIER_ASSIGNMENT");
      assert.equal(seen.body.order?.receipt.status, "PENDING_REVIEW");
    }

    // Operations cannot send a courier before the transfer is confirmed.
    assert.equal((await post("/api/admin/dispatch", { orderId: created.orderId, courierId: "drv_1" }, admin)).status, 409);

    assert.equal((await payment(created.orderId, "CONFIRMED")).status, 200);
    assert.equal((await post("/api/admin/dispatch", { orderId: created.orderId, courierId: "drv_1" }, admin)).status, 200);

    const assigned = await track(created.trackingNumber, phone);
    assert.equal(assigned.body.order?.status, "COURIER_ASSIGNED");
    assert.ok(assigned.body.order?.courierDisplayName, "the customer sees who is coming");

    // The customer's own list shows the order.
    const mine = (await (await call("GET", "/api/b2c/orders", undefined, cookie)).json()) as { orders: { orderId: string }[] };
    assert.ok(mine.orders.some((o) => o.orderId === created.orderId));
  });

  it("a broadcast parcel goes to the first courier who accepts, and moves picked up -> delivered once, even when replayed", async () => {
    const phone = nextPhone();
    const created = await place("", phone);
    assert.equal((await payment(created.orderId, "CONFIRMED")).status, 200);
    assert.equal((await post("/api/admin/dispatch/broadcast", { orderId: created.orderId }, admin)).status, 200);
    assert.equal((await post("/api/courier/accept", { orderId: created.orderId }, courier1)).status, 200);

    const sync = (mutations: unknown[], cookie = courier1) => post("/api/courier/sync", { mutations }, cookie);
    const step = (key: string, targetStatus: string) => ({ idempotencyKey: key, orderId: created.orderId, targetStatus });

    // Delivering before pickup is refused; the order stays where it is.
    const early = (await (await sync([step("early", "DELIVERED")])).json()) as { outcomes: { status: string }[] };
    assert.equal(early.outcomes[0].status, "CONFLICT");

    const picked = (await (await sync([step("pick", "PARCEL_PICKED_UP")])).json()) as { outcomes: { status: string }[] };
    assert.equal(picked.outcomes[0].status, "APPLIED");
    const done = (await (await sync([step("done", "DELIVERED")])).json()) as { outcomes: { status: string }[] };
    assert.equal(done.outcomes[0].status, "APPLIED");

    // A phone that was offline sends the same update again: nothing is applied twice.
    const replay = (await (await sync([step("done", "DELIVERED")])).json()) as { outcomes: { status: string }[] };
    assert.equal(replay.outcomes[0].status, "IDEMPOTENT_REPLAY");

    // A delivered parcel cannot go backwards.
    const back = (await (await sync([step("back", "PARCEL_PICKED_UP")])).json()) as { outcomes: { status: string }[] };
    assert.equal(back.outcomes[0].status, "CONFLICT");
  });

  it("a retried order request returns the same parcel instead of a second one", async () => {
    const phone = nextPhone();
    const requestId = `req-${phone}`;
    const first = await post("/api/b2c/orders", orderBody(phone, undefined, { requestId }));
    const second = await post("/api/b2c/orders", orderBody(phone, undefined, { requestId }));
    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    const [a, b] = await Promise.all([first.json(), second.json()]) as { order: { orderId: string }; duplicate?: boolean }[];
    assert.equal(a.order.orderId, b.order.orderId);
    assert.equal(b.duplicate, true);
  });
});

describe("customer person-to-person journey: refused at the door", () => {
  it("refuses incomplete parties, an empty parcel description and a missing receipt", async () => {
    const phone = nextPhone();
    const base = orderBody(phone);
    const bad: Record<string, unknown>[] = [
      { ...base, parcelBrief: "   " },
      { ...base, sender: { ...base.sender, name: " " } },
      { ...base, recipient: { ...base.recipient, phone: "12" } },
      { ...base, receiptUrl: undefined },
      { ...base, receiptUrl: "https://example.com/receipt.png" },
      { ...base, serviceType: "TELEPORT" },
    ];
    for (const body of bad) {
      const res = await post("/api/b2c/orders", body);
      assert.ok([400, 422].includes(res.status), `expected a refusal, got ${res.status} for ${JSON.stringify(body).slice(0, 80)}`);
    }
  });

  it("refuses new orders while Operations have paused intake, and accepts them again afterwards", async () => {
    const phone = nextPhone();
    const pause = await post("/api/admin/intake", { acceptingOrders: false, pauseMessageAr: "متوقف مؤقتاً" }, admin);
    assert.equal(pause.status, 200);
    try {
      const blocked = await post("/api/b2c/orders", orderBody(phone));
      assert.equal(blocked.status, 503);
      assert.equal(((await blocked.json()) as { error: string }).error, "OrdersPaused");
      const full = orderBody(phone);
      const quoteOnly = {
        sender: full.sender,
        recipient: full.recipient,
        parcelBrief: full.parcelBrief,
        serviceType: full.serviceType,
        scheduleType: full.scheduleType,
      };
      assert.equal((await post("/api/b2c/quote", quoteOnly)).status, 503);
    } finally {
      assert.equal((await post("/api/admin/intake", { acceptingOrders: true }, admin)).status, 200);
    }
    assert.equal((await post("/api/b2c/orders", orderBody(phone))).status, 201);
  });

  it("does not show a parcel to someone who knows only the number, or the wrong phone", async () => {
    const phone = nextPhone();
    const created = await place("", phone);
    assert.equal((await track(created.trackingNumber, nextPhone())).status, 404);
    assert.equal((await track("BTK-NOT-REAL", phone)).status, 404);
    const noPhone = await call("GET", `/api/b2c/track?trackingNumber=${created.trackingNumber}`);
    assert.equal(noPhone.status, 404, "the number alone is never enough");
  });

  it("never sends the receipt image or internal data back through tracking", async () => {
    const phone = nextPhone();
    const created = await place("", phone);
    const raw = JSON.stringify((await track(created.trackingNumber, phone)).body);
    assert.ok(!raw.includes("iVBORw0KGgo"), "the receipt picture stays with staff");
  });
});

describe("customer person-to-person journey: payment is rejected", () => {
  it("a rejected transfer cancels the parcel, tells the customer and keeps a courier from being sent", async () => {
    const phone = nextPhone();
    const created = await place("", phone);
    assert.equal((await payment(created.orderId, "REJECTED", "الإيصال غير واضح")).status, 200);

    const seen = await track(created.trackingNumber, phone);
    assert.equal(seen.body.order?.status, "CANCELLED");
    assert.equal((await post("/api/admin/dispatch", { orderId: created.orderId, courierId: "drv_1" }, admin)).status, 409);
    assert.equal((await post("/api/admin/dispatch/broadcast", { orderId: created.orderId }, admin)).status, 409);
    // The decision is final: it cannot be flipped to "confirmed" by a second click.
    assert.equal((await payment(created.orderId, "CONFIRMED")).status, 409);
  });

  it("a transfer cannot be decided twice", async () => {
    const created = await place("", nextPhone());
    assert.equal((await payment(created.orderId, "CONFIRMED")).status, 200);
    assert.equal((await payment(created.orderId, "CONFIRMED")).status, 409);
    assert.equal((await payment(created.orderId, "REJECTED")).status, 409);
  });

  it("Operations cannot approve an order whose transfer is still waiting", async () => {
    const created = await place("", nextPhone());
    const approve = await post(`/api/admin/orders/${created.orderId}/ops-decision`, { decision: "APPROVED" }, admin);
    assert.equal(approve.status, 409);
  });
});

describe("customer person-to-person journey: cancelling", () => {
  it("only the owner may cancel; a visitor or another customer is refused", async () => {
    const phone = nextPhone();
    const owner = await signUp(phone);
    const other = await signUp(nextPhone());
    const created = await place(owner, phone);
    const path = `/api/b2c/orders/${created.orderId}/cancel`;
    assert.equal((await post(path, {})).status, 401);
    assert.equal((await post(path, {}, other)).status, 401);
    assert.equal((await post(path, {}, owner)).status, 200);
  });

  it("an order cancelled before a courier is sent shows as cancelled and cannot be dispatched", async () => {
    const phone = nextPhone();
    const owner = await signUp(phone);
    const created = await place(owner, phone);
    const out = (await (await post(`/api/b2c/orders/${created.orderId}/cancel`, {}, owner)).json()) as { mode: string };
    assert.equal(out.mode, "APPLIED_DIRECTLY");
    assert.equal((await track(created.trackingNumber, phone)).body.order?.status, "CANCELLED");
    await payment(created.orderId, "CONFIRMED");
    assert.equal((await post("/api/admin/dispatch", { orderId: created.orderId, courierId: "drv_1" }, admin)).status, 409);
  });

  it("a customer cannot read or change another customer's parcel", async () => {
    const phone = nextPhone();
    const owner = await signUp(phone);
    const stranger = await signUp(nextPhone());
    const created = await place(owner, phone);
    const mine = (await (await call("GET", "/api/b2c/orders", undefined, owner)).json()) as { orders: { orderId: string }[] };
    const theirs = (await (await call("GET", "/api/b2c/orders", undefined, stranger)).json()) as { orders: { orderId: string }[] };
    assert.ok(mine.orders.some((o) => o.orderId === created.orderId));
    assert.ok(!theirs.orders.some((o) => o.orderId === created.orderId));
    const address = { governorate: "GAZA", area: "السرايا", details: "x" };
    assert.equal((await post(`/api/b2c/orders/${created.orderId}/address`, address, stranger)).status, 401);
    assert.equal((await post(`/api/b2c/orders/${created.orderId}/rate`, { stars: 5 }, stranger)).status, 401);
    assert.equal((await call("GET", `/api/b2c/orders/${created.orderId}/refund`, undefined, stranger)).status, 401);
  });
});

describe("customer person-to-person journey: rating", () => {
  it("cannot rate a parcel that was not delivered, and a rating must be 1 to 5", async () => {
    const phone = nextPhone();
    const owner = await signUp(phone);
    const created = await place(owner, phone);
    const rate = (body: unknown) => post(`/api/b2c/orders/${created.orderId}/rate`, body, owner);
    assert.equal((await rate({ stars: 5 })).status, 409);
    assert.ok([400, 422].includes((await rate({ stars: 0 })).status));
    assert.ok([400, 422].includes((await rate({ stars: 6 })).status));
  });
});

describe("customer person-to-person journey: couriers and staff on the other side", () => {
  it("a courier who was not given the parcel cannot move it, and unknown parcels are refused", async () => {
    const created = await place("", nextPhone());
    await payment(created.orderId, "CONFIRMED");
    await post("/api/admin/dispatch/broadcast", { orderId: created.orderId }, admin);
    assert.equal((await post("/api/courier/accept", { orderId: created.orderId }, courier1)).status, 200);

    const sync = async (orderId: string, cookie: string) => {
      const res = await post(
        "/api/courier/sync",
        { mutations: [{ idempotencyKey: `k-${orderId}-${cookie.length}-${Math.random()}`, orderId, targetStatus: "PARCEL_PICKED_UP" }] },
        cookie,
      );
      return ((await res.json()) as { outcomes: { status: string }[] }).outcomes[0].status;
    };
    assert.equal(await sync(created.orderId, courier2), "CONFLICT");
    assert.equal(await sync("ord_does_not_exist", courier1), "CONFLICT");
    // The second courier also cannot take an order the first one already holds.
    assert.equal((await post("/api/courier/accept", { orderId: created.orderId }, courier2)).status, 409);
  });

  it("refuses a sync with a status a courier may never set", async () => {
    const res = await post(
      "/api/courier/sync",
      { mutations: [{ idempotencyKey: "x", orderId: "ord_x", targetStatus: "CANCELLED" }] },
      courier1,
    );
    assert.ok([400, 422].includes(res.status));
  });

  it("staff-only and courier-only doors stay closed to customers and visitors", async () => {
    const cookie = await signUp(nextPhone());
    for (const [path, body] of [
      ["/api/admin/dispatch", { orderId: "ord_1", courierId: "drv_1" }],
      ["/api/admin/orders/ord_1/payment-decision", { decision: "CONFIRMED" }],
      ["/api/admin/orders/ord_1/ops-decision", { decision: "APPROVED" }],
      ["/api/admin/orders/ord_1/staff-cancel", { deduction: 0 }],
      ["/api/admin/orders/ord_1/cancel-decision", { decision: "APPROVED" }],
      ["/api/courier/accept", { orderId: "ord_1" }],
      ["/api/courier/sync", { mutations: [] }],
    ] as const) {
      for (const who of ["", cookie]) {
        const res = await post(path, body, who);
        assert.ok([401, 403].includes(res.status), `${path} answered ${res.status} to ${who ? "a customer" : "a visitor"}`);
      }
    }
  });
});

describe("customer person-to-person journey: the parcel cannot be delivered", () => {
  const now = new Date("2026-12-28T10:00:00Z");
  const order = (status: LifecycleOrder["status"]): LifecycleOrder => ({
    orderId: "ord_1",
    trackingNumber: "BTK-1",
    ownerId: "cust_1",
    status,
    pickupAddress: at("السرايا"),
    deliveryAddress: at("الجندي"),
    assignedCourierId: "drv_1",
    assignedCourierName: "سائق",
    failureReason: null,
    retryFeeAmount: 0,
    timeline: [],
    pendingRequest: null,
  });

  it("each failure reason is recorded by the assigned courier only, and a reason is required", () => {
    for (const reason of ["RECIPIENT_ABSENT", "PHONE_OFF", "REFUSED_DELIVERY", "WRONG_ADDRESS", "UNREACHABLE"] as const) {
      const failed = recordDeliveryFailure(order("OUT_FOR_DELIVERY"), "drv_1", reason, now);
      assert.equal(failed.ok && failed.order.status, "DELIVERY_FAILED");
      assert.equal(failed.ok && failed.order.failureReason, reason);
    }
    const missing = recordDeliveryFailure(order("OUT_FOR_DELIVERY"), "drv_1", null, now);
    assert.equal(!missing.ok && missing.error, "MissingFailureReason");
    const stranger = recordDeliveryFailure(order("OUT_FOR_DELIVERY"), "drv_2", "PHONE_OFF", now);
    assert.equal(!stranger.ok && stranger.error, "UnauthorizedActor");
  });

  it("a failure is possible while the courier is assigned or has the parcel, not once the parcel is delivered or cancelled", () => {
    // The route allows it from assignment, pickup and out-for-delivery (ALLOWED_FROM.courierFail); the
    // lifecycle function only models the out-for-delivery step, so the others are refused here.
    assert.equal(recordDeliveryFailure(order("DELIVERED"), "drv_1", "PHONE_OFF", now).ok, false);
    assert.equal(recordDeliveryFailure(order("CANCELLED"), "drv_1", "PHONE_OFF", now).ok, false);
  });

  it("Operations either retry the delivery (free or paid) or return the parcel and cancel", () => {
    const failed = order("DELIVERY_FAILED");
    const free = resolveDeliveryFailureByAdmin(failed, { action: "RETRY", extraFeeAmount: 0 }, now);
    assert.equal(free.ok && free.order.status, "OUT_FOR_DELIVERY");
    const paid = resolveDeliveryFailureByAdmin(failed, { action: "RETRY", extraFeeAmount: 7 }, now);
    assert.equal(paid.ok && paid.order.retryFeeAmount, 7);
    const negative = resolveDeliveryFailureByAdmin(failed, { action: "RETRY", extraFeeAmount: -5 }, now);
    assert.equal(negative.ok && negative.order.retryFeeAmount, 0, "a negative extra fee never becomes a discount");
    const returned = resolveDeliveryFailureByAdmin(failed, { action: "RETURN_AND_CANCEL" }, now);
    assert.equal(returned.ok && returned.order.status, "CANCELLED");
    // A decision only applies to a failed delivery.
    assert.equal(resolveDeliveryFailureByAdmin(order("DELIVERED"), { action: "RETURN_AND_CANCEL" }, now).ok, false);
    assert.equal(resolveDeliveryFailureByAdmin(order("AWAITING_COURIER_ASSIGNMENT"), { action: "RETRY", extraFeeAmount: 0 }, now).ok, false);
  });

  it("delivered and cancelled parcels have no way out", () => {
    for (const status of ["DELIVERED", "CANCELLED"] as const) {
      for (const next of ["CREATED", "AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED", "PARCEL_PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERY_FAILED", "CANCELLED"] as const) {
        assert.equal(canTransition(status, next), false, `${status} -> ${next}`);
      }
      const asked = requestOrCancelOrder({ ...order(status), ownerId: "cust_1" }, "cust_1", "CUSTOMER", "x", now, "r1");
      assert.equal(!asked.ok && asked.error, "TerminalOrderState");
    }
  });

  it("a cancellation after a courier is assigned waits for Operations, and only one request can wait at a time", () => {
    const assigned = order("COURIER_ASSIGNED");
    const asked = requestOrCancelOrder(assigned, "cust_1", "CUSTOMER", "غيرت رأيي", now, "r1");
    assert.equal(asked.ok && asked.mode, "QUEUED_FOR_ADMIN");
    if (!asked.ok || asked.mode !== "QUEUED_FOR_ADMIN") return;
    assert.equal(asked.order.status, "COURIER_ASSIGNED", "the parcel keeps moving until staff decide");
    const again = requestOrCancelOrder(asked.order, "cust_1", "CUSTOMER", "مرة ثانية", now, "r2");
    assert.equal(!again.ok && again.error, "PendingRequestExists");
    const stranger = requestOrCancelOrder(assigned, "cust_9", "CUSTOMER", "x", now, "r3");
    assert.equal(!stranger.ok && stranger.error, "UnauthorizedActor");
  });
});

describe("customer person-to-person journey: fixes found by this review", () => {
  it("a courier cannot reopen a failed delivery; only Operations move it on", async () => {
    const order = { orderId: "o1", assignedCourierId: "drv_1", status: "DELIVERY_FAILED" };
    const seen = new Set<string>();
    const deps = {
      couriers: { findById: async () => ({ courierId: "drv_1", isActive: true }) },
      tasks: {
        findOrderById: async () => order,
        saveOrder: async (o: { status: string }) => {
          order.status = o.status;
          return true;
        },
      },
      idempotency: {
        hasProcessed: async (k: string) => seen.has(k),
        markProcessed: async (k: string) => void seen.add(k),
      },
    } as unknown as Parameters<typeof syncOfflineMutations>[0];
    for (const targetStatus of ["OUT_FOR_DELIVERY", "DELIVERED"] as const) {
      const result = await syncOfflineMutations(deps, "drv_1", [{ idempotencyKey: targetStatus, orderId: "o1", targetStatus, clientTimestamp: new Date() }]);
      assert.equal(result.ok && result.outcomes[0].status, "CONFLICT", targetStatus);
    }
    assert.equal(order.status, "DELIVERY_FAILED");
  });

  it("a discount use comes back when the order is cancelled or its transfer is rejected", async () => {
    const code = `BACK${Date.now() % 100000}`;
    assert.equal((await post("/api/admin/discounts", { code, kind: "PERCENT", value: 10, maxUses: 1 }, admin)).status, 201);
    const withCode = (phone: string) => post("/api/b2c/orders", orderBody(phone, undefined, { discountCode: code }));

    // The only use goes to the first order, so a second customer is refused.
    const firstPhone = nextPhone();
    const first = await withCode(firstPhone);
    assert.equal(first.status, 201);
    const firstOrder = ((await first.json()) as { order: { orderId: string } }).order;
    assert.equal((await withCode(nextPhone())).status, 400);

    // A rejected transfer cancels the order and frees the use for the next customer.
    assert.equal((await payment(firstOrder.orderId, "REJECTED")).status, 200);
    const ownerPhone = nextPhone();
    const owner = await signUp(ownerPhone);
    const second = await post("/api/b2c/orders", orderBody(ownerPhone, undefined, { discountCode: code }), owner);
    assert.equal(second.status, 201);
    const secondOrder = ((await second.json()) as { order: { orderId: string } }).order;
    assert.equal((await withCode(nextPhone())).status, 400, "in use again by the second order");

    // Cancelling before a courier is sent frees it too.
    assert.equal((await post(`/api/b2c/orders/${secondOrder.orderId}/cancel`, {}, owner)).status, 200);
    assert.equal((await withCode(nextPhone())).status, 201);
  });
});
