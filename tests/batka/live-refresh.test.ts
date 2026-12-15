import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
const stops: Array<() => void> = [];

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
});

after(() => {
  for (const stop of stops) stop();
  server.closeAllConnections();
  server.close();
});

async function post(path: string, body: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0];

/** Opens a live stream and records what it receives. */
async function listen(channel: string, cookie: string) {
  const ctl = new AbortController();
  stops.push(() => ctl.abort());
  const res = await fetch(`${base}/api/notifications/stream?channel=${channel}`, { headers: { Cookie: cookie }, signal: ctl.signal });
  assert.equal(res.status, 200);
  let text = "";
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        text += decoder.decode(value);
      }
    } catch {
      // closed by the test
    }
  })();
  return { refreshes: () => (text.match(/"type":"REFRESH"/g) ?? []).length, close: () => ctl.abort() };
}
const settle = () => new Promise((r) => setTimeout(r, 250));

async function customer(phone: string) {
  await post("/api/auth/customer/send-otp", { phone });
  const verified = await post("/api/auth/customer/verify-otp", { phone, otp: "1234" });
  const { resetToken } = await verified.json();
  const done = await post("/api/auth/customer/complete-profile", {
    phone, resetToken, name: "زبون", password: "12345678", governorate: "GAZA", area: "الرمال", details: "عنوان تجربة",
  });
  assert.equal(done.status, 200);
  return cookieOf(done);
}

describe("Story 19: live dashboards", () => {
  it("ac_19_1_and_2: a change reaches staff and only the order's own customer", async () => {
    const owner = await customer("0591000001");
    const other = await customer("0591000002");
    const at = { governorate: "GAZA", city: "c", area: "الرمال", neighborhood: "n", details: "d" };
    const made = await (
      await post("/api/b2c/orders", {
        sender: { name: "A", phone: "0591000001", address: at },
        recipient: { name: "B", phone: "0591000003", address: at },
        parcelBrief: "p", serviceType: "STANDARD", scheduleType: "IMMEDIATE", paymentMethod: "BANK_CARD",
        receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
      }, owner)
    ).json();
    const orderId = made.order.orderId;

    const staff = cookieOf(await post("/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" }));
    const ops = await listen("ops", staff);
    const mine = await listen("customer", owner);
    const theirs = await listen("customer", other);
    await settle();

    assert.equal((await post(`/api/admin/orders/${orderId}/payment-decision`, { decision: "CONFIRMED" }, staff)).status, 200);
    await settle();
    assert.ok(ops.refreshes() >= 1, "staff are told");
    assert.ok(mine.refreshes() >= 1, "the owner is told");
    assert.equal(theirs.refreshes(), 0, "another customer is not");
  });

  it("ac_19_2: a merchant hears about its own order", async () => {
    const merchant = cookieOf(await post("/api/auth/login", { role: "merchant", identifier: "store@example.test", password: "123456" }));
    const staff = cookieOf(await post("/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" }));
    const stream = await listen("merchant", merchant);
    await settle();
    assert.equal((await post("/api/admin/orders/b2b_10257/ops-decision", { decision: "APPROVED" }, staff)).status, 200);
    await settle();
    assert.ok(stream.refreshes() >= 1);
  });

  it("ac_19_2: a merchant hears when staff reply to its messages", async () => {
    const merchant = cookieOf(await post("/api/auth/login", { role: "merchant", identifier: "store@example.test", password: "123456" }));
    const staff = cookieOf(await post("/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" }));
    const stream = await listen("merchant", merchant);
    await settle();
    assert.equal((await post("/api/admin/merchant-messages/merch_1/reply", { text: "رد" }, staff)).status, 201);
    await settle();
    assert.ok(stream.refreshes() >= 1);
  });

  it("ac_19_1: a failed change announces nothing, and reads announce nothing", async () => {
    const staff = cookieOf(await post("/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" }));
    const ops = await listen("ops", staff);
    await settle();
    await post("/api/admin/orders/no_such_order/payment-decision", { decision: "CONFIRMED" }, staff);
    await fetch(`${base}/api/admin/overview`, { headers: { Cookie: staff } });
    await settle();
    assert.equal(ops.refreshes(), 0);
  });

  it("ac_19_2: a stream needs a session of its role", async () => {
    for (const channel of ["ops", "admin", "customer", "merchant", "courier"]) {
      const res = await fetch(`${base}/api/notifications/stream?channel=${channel}`);
      assert.equal(res.status, 401, channel);
    }
    const staff = cookieOf(await post("/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" }));
    const res = await fetch(`${base}/api/notifications/stream?channel=customer`, { headers: { Cookie: staff } });
    assert.equal(res.status, 401, "a staff session cannot read a customer stream");
  });
});
