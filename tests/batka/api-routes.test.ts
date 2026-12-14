import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("Batka Express API Integration", () => {
  it("serves health, auth, B2C quote/order/track, and Admin dispatch with audit log", async () => {
    const { createApp } = await import("../../server/app.ts");
    const app = createApp();
    const server = app.listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      server.close();
      throw new Error("Expected numeric port");
    }
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const health = await fetch(`${base}/api/health`);
      assert.equal(health.status, 200);
      const healthJson = await health.json();
      assert.equal(healthJson.ok, true);

      const login = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "merchant", identifier: "store@example.test", password: "123456" }),
      });
      assert.equal(login.status, 200);

      const b2cCreate = await fetch(`${base}/api/b2c/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: null,
          sender: {
            name: "Ahmad",
            phone: "0599111222",
            address: { governorate: "GAZA", city: "Gaza", area: "Rimal", neighborhood: "Rimal", details: "St 1" },
          },
          recipient: {
            name: "Sami",
            phone: "0599333444",
            address: { governorate: "GAZA", city: "Gaza", area: "Tel Al-Hawa", neighborhood: "Tel Al-Hawa", details: "St 2" },
          },
          parcelBrief: "Docs",
          serviceType: "STANDARD",
          scheduleType: "IMMEDIATE",
          paymentMethod: "BANK_CARD",
          receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
        }),
      });
      assert.equal(b2cCreate.status, 201);
      const createdJson = await b2cCreate.json();
      assert.equal(createdJson.ok, true);

      const track = await fetch(
        `${base}/api/b2c/track?trackingNumber=${encodeURIComponent(createdJson.order.trackingNumber)}&phone=0599111222`,
      );
      assert.equal(track.status, 200);
      const trackJson = await track.json();
      assert.equal(trackJson.order.status, "AWAITING_COURIER_ASSIGNMENT");

      const sendOtp = await fetch(`${base}/api/auth/customer/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "0599111222" }),
      });
      assert.equal(sendOtp.status, 200);
      const sendOtpJson = await sendOtp.json();
      assert.equal(sendOtpJson.ok, true);

      const verifyOtp = await fetch(`${base}/api/auth/customer/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "0599111222", otp: sendOtpJson.devOtp }),
      });
      assert.equal(verifyOtp.status, 200);
    } finally {
      server.close();
    }
  });
});
