import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { checkAddressChange } from "../../server/modules/orders/address-change.ts";

process.env.DATABASE_URL = ""; // force in-memory mode, overriding any .env file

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

const post = (path: string, body: unknown, cookie = "") =>
  fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0];

async function customer(phone: string) {
  await post("/api/auth/customer/send-otp", { phone });
  const verified = await post("/api/auth/customer/verify-otp", { phone, otp: "1234" });
  const { resetToken } = (await verified.json()) as { resetToken: string };
  const done = await post("/api/auth/customer/complete-profile", {
    phone, resetToken, name: "زبون", password: "12345678", governorate: "GAZA", area: "الرمال", details: "عنوان تجربة",
  });
  assert.equal(done.status, 200);
  return cookieOf(done);
}

const order = { status: "CREATED", opsStatus: "PENDING", feeAmount: 10, area: "A" };

describe("Story 21: delivery address change", () => {
  it("ac_21_7 allows the same price and refuses a different one", () => {
    assert.deepEqual(checkAddressChange(order, "A", null), { ok: true });
    assert.deepEqual(checkAddressChange(order, "B", 10), { ok: true });
    assert.deepEqual(checkAddressChange(order, "B", 15), { ok: false, error: "FeeWouldChange" });
  });

  it("ac_21_8 refuses once approved or picked up", () => {
    assert.equal(checkAddressChange({ ...order, opsStatus: "APPROVED" }, "A", null).ok, false);
    assert.equal(checkAddressChange({ ...order, status: "PARCEL_PICKED_UP" }, "A", null).ok, false);
  });

  it("ac_21_7 the owner changes the details; another customer cannot", async () => {
    const owner = await customer("0592000001");
    const other = await customer("0592000002");
    const at = { governorate: "GAZA", city: "c", area: "الرمال", neighborhood: "n", details: "old street" };
    const made = await post(
      "/api/b2c/orders",
      {
        sender: { name: "A", phone: "0592000001", address: at },
        recipient: { name: "B", phone: "0592000003", address: at },
        parcelBrief: "p", serviceType: "STANDARD", scheduleType: "IMMEDIATE", paymentMethod: "BANK_CARD",
        receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
      },
      owner,
    );
    assert.equal(made.status, 201);
    const { order: created } = (await made.json()) as { order: { orderId: string } };
    const path = `/api/b2c/orders/${created.orderId}/address`;
    const change = { governorate: "GAZA", area: "الرمال", details: "new street 5" };
    assert.equal((await post(path, change, other)).status, 401);
    assert.equal((await post(path, change, owner)).status, 200);
  });
});
