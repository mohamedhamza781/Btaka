import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { checkPayout, courierOwed, merchantOwed } from "../../server/modules/finance/ledger.ts";

process.env.DATABASE_URL = ""; // force in-memory mode, overriding any .env file

let server: Server;
let base = "";
let cookie = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin", identifier: "ops@example.test", password: "123456" }),
  });
  cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
});

after(() => server.close());

const post = (path: string, body: unknown) =>
  fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });

const order = (status: string, feeAmount: number, paymentConfirmed = false, driverFee?: number) => ({
  status,
  feeAmount,
  paymentConfirmed,
  driverFee,
});

describe("Story 21: payout ledger", () => {
  it("ac_21_2 computes what a courier and a merchant are owed", () => {
    const orders = [
      order("DELIVERED", 10),
      order("DELIVERED", 20, true, 12.5),
      order("OUT_FOR_DELIVERY", 30),
      order("CANCELLED", 40),
    ];
    assert.equal(courierOwed(orders, 0.75), 20);
    assert.equal(merchantOwed(orders), 40);
  });

  it("ac_21_3 refuses a payout above the balance, at zero, or twice over", () => {
    assert.deepEqual(checkPayout(10, 20, 0), { ok: true, balanceAfter: 10 });
    assert.equal(checkPayout(10, 20, 15).ok, false);
    assert.equal(checkPayout(0, 20, 0).ok, false);
    assert.equal(checkPayout(0.1 + 0.2, 0.3, 0).ok, true);
  });

  it("ac_21_3 the API refuses to pay more than is due and stores nothing", async () => {
    const refused = await post("/api/admin/finance/approve-payout", { courierId: "drv_1", amount: 999999 });
    assert.equal(refused.status, 409);
    const history = await fetch(`${base}/api/admin/finance/payouts?partyType=COURIER&partyId=drv_1`, {
      headers: { Cookie: cookie },
    });
    assert.deepEqual(((await history.json()) as { payouts: unknown[] }).payouts, []);
  });
});
