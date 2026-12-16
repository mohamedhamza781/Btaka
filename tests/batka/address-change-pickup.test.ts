import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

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

describe("Story 21: pickup address change", () => {
  it("ac_21_7 moves both ends of an unapproved order", async () => {
    const phone = "0593000001";
    await post("/api/auth/customer/send-otp", { phone });
    const verified = await post("/api/auth/customer/verify-otp", { phone, otp: "1234" });
    const { resetToken } = (await verified.json()) as { resetToken: string };
    const done = await post("/api/auth/customer/complete-profile", {
      phone, resetToken, name: "زبون", password: "12345678", governorate: "GAZA", area: "الرمال", details: "عنوان تجربة",
    });
    const cookie = (done.headers.get("set-cookie") ?? "").split(";")[0];
    const at = { governorate: "GAZA", city: "c", area: "الرمال", neighborhood: "n", details: "old street" };
    const made = await post(
      "/api/b2c/orders",
      {
        sender: { name: "A", phone, address: at },
        recipient: { name: "B", phone: "0593000002", address: at },
        parcelBrief: "p", serviceType: "STANDARD", scheduleType: "IMMEDIATE", paymentMethod: "BANK_CARD",
        receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
      },
      cookie,
    );
    const { order } = (await made.json()) as { order: { orderId: string; trackingNumber: string } };

    const changed = await post(
      `/api/b2c/orders/${order.orderId}/address`,
      {
        governorate: "GAZA", area: "الرمال", details: "new drop-off",
        pickup: { governorate: "GAZA", area: "الرمال", details: "new pickup" },
      },
      cookie,
    );
    assert.equal(changed.status, 200);

    const tracked = await fetch(
      `${base}/api/b2c/track?trackingNumber=${order.trackingNumber}&phone=${phone}`,
    );
    const body = (await tracked.json()) as {
      order: { sender: { address: { details: string } }; recipient: { address: { details: string } } };
    };
    assert.equal(body.order.sender.address.details, "new pickup");
    assert.equal(body.order.recipient.address.details, "new drop-off");
  });
});
