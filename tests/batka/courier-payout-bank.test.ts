import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
let adminCookie = "";
let courierCookie = "";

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
  courierCookie = cookieOf(
    await req("POST", "/api/auth/login", { role: "courier", identifier: "0500000003", password: "123456" }, ""),
  );
});

after(() => server.close());

describe("Courier weekly payout, bank details, and payout receipt", () => {
  it("allows payout request only once per week and saves bank/wallet details", async () => {
    const bankRes = await req(
      "POST",
      "/api/courier/bank",
      { bankName: "بنك فلسطين", bankAccountNumber: "PS12PALS0001", walletNumber: "0599000111" },
      courierCookie,
    );
    assert.equal(bankRes.status, 200);

    const dash1 = await (await req("GET", "/api/courier/dashboard", undefined, courierCookie)).json();
    assert.equal(dash1.courier.bankName, "بنك فلسطين");
    assert.equal(dash1.courier.bankAccountNumber, "PS12PALS0001");
    assert.equal(dash1.courier.walletNumber, "0599000111");

    const p1 = await req("POST", "/api/courier/payout", { amount: 50 }, courierCookie);
    assert.equal(p1.status, 200);

    // Second request within the same week is blocked
    const p2 = await req("POST", "/api/courier/payout", { amount: 50 }, courierCookie);
    assert.equal(p2.status, 429);

    // Admin updates bank details as well
    const adminBank = await req("PATCH", "/api/admin/couriers/drv_1/bank", {
      bankName: "البنك الإسلامي العربي",
      bankAccountNumber: "PS99ISLB0002",
      walletNumber: "0599222333",
    });
    assert.equal(adminBank.status, 200);
  });
});
