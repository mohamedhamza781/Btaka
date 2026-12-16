import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
let merchant = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  const login = await post("/api/auth/login", { role: "merchant", identifier: "store@example.test", password: "123456" });
  merchant = (login.headers.get("set-cookie") ?? "").split(";")[0];
});

after(() => server.close());

function post(path: string, body: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

const place = (area: string) => ({ governorate: "GAZA", city: "Gaza", area, neighborhood: area, details: "St" });

describe("Story 30: the store is the sender of its order", () => {
  it("ac_30_5: records the store and its pickup phone, not the recipient", async () => {
    const recipient = { name: "Sara", phone: "0599333444" };
    const res = await post(
      "/api/b2b/orders",
      {
        customer: recipient,
        recipient: { ...recipient, address: place("تل الهوا") },
        pickupAddress: place("الرمال"),
        pickupPhone: "0599000111",
        parcelBrief: "Docs",
        serviceType: "STANDARD",
        readinessStatus: "READY_FOR_PICKUP",
        paymentMethod: "BANK_CARD",
        receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
      },
      merchant,
    );
    assert.equal(res.status, 201);
    const { order } = await res.json();
    const { merchantAgreement } = await import("../../server/shared/store.ts");
    assert.deepEqual(order.sender, { name: merchantAgreement.merchantName, phone: "0599000111" });
    assert.equal(order.recipient.name, "Sara");
  });
});
