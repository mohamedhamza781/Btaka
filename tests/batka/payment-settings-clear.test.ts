import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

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

const save = (body: unknown) =>
  fetch(`${base}/api/admin/payment-settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  }).then((r) => r.json());

describe("Story 14: payment details", () => {
  it("ac_14_11: an admin can clear a field, and an omitted field keeps its value", async () => {
    await save({ walletName: "محفظة", walletNumber: "123", bankName: "بنك" });
    const cleared = await save({ walletNumber: "" });
    assert.equal(cleared.paymentSettings.walletNumber, "");
    assert.equal(cleared.paymentSettings.walletName, "محفظة");
    assert.equal(cleared.paymentSettings.bankName, "بنك");
  });
});
