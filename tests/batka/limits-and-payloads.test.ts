import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { clientAddress } from "../../server/shared/client-address.ts";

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

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

describe("Story 15: limits and payloads", () => {
  it("ac_15_1: uses the first forwarded address", () => {
    const headers = { "x-forwarded-for": "203.0.113.7, 10.0.0.1" };
    assert.equal(clientAddress({ headers, ip: "10.0.0.1" }), "203.0.113.7");
    assert.equal(clientAddress({ headers: { "x-forwarded-for": "junk" }, ip: "10.0.0.2" }), "10.0.0.2");
  });

  it("ac_15_2: locks an account guessed from many addresses", async () => {
    const statuses: number[] = [];
    for (let i = 1; i <= 12; i++) {
      const res = await post(
        "/api/auth/login",
        { role: "admin", identifier: "many@example.test", password: "wrong-pass" },
        { "X-Forwarded-For": `203.0.113.${i}` },
      );
      statuses.push(res.status);
    }
    assert.equal(statuses.filter((s) => s === 401).length, 10);
    assert.equal(statuses.filter((s) => s === 429).length, 2);
  });

  it("ac_15_4: lists carry no image and only staff can load one", async () => {
    const at = { governorate: "GAZA", city: "c", area: "الرمال", neighborhood: "n", details: "d" };
    const created = await (
      await post("/api/b2c/orders", {
        sender: { name: "A", phone: "0599111222", address: at },
        recipient: { name: "B", phone: "0599333444", address: at },
        parcelBrief: "p",
        serviceType: "STANDARD",
        scheduleType: "IMMEDIATE",
        paymentMethod: "BANK_CARD",
        receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
      })
    ).json();
    assert.equal(created.receipt.receiptUrl, null);
    const id = created.order.orderId;

    const login = await post("/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" });
    const headers = { Cookie: (login.headers.get("set-cookie") ?? "").split(";")[0] };
    const overview = await (await fetch(`${base}/api/admin/overview`, { headers })).json();
    const row = overview.orders.find((o: { orderId: string }) => o.orderId === id);
    assert.equal(row.payment.receiptUrl, null);
    assert.equal(row.payment.hasReceipt, true);

    assert.equal((await fetch(`${base}/api/admin/orders/${id}/receipt`)).status, 401);
    const image = await (await fetch(`${base}/api/admin/orders/${id}/receipt`, { headers })).json();
    assert.match(image.receiptUrl, /^data:image/);
  });
});
