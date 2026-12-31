import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("A store keeps its phone and payout numbers in its settings", () => {
  it("saves and returns them for the signed-in store only", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;
    const json = { "Content-Type": "application/json" };
    try {
      assert.equal((await fetch(`${base}/api/b2b/profile`)).status, 401);
      const login = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ role: "merchant", identifier: "store@example.test", password: "123456" }),
      });
      const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      const put = (body: unknown) =>
        fetch(`${base}/api/b2b/profile`, { method: "PUT", headers: { ...json, Cookie: cookie }, body: JSON.stringify(body) });
      assert.equal((await put({ phone: "0599123456", extra: 1 })).status, 400);
      assert.equal((await put({ walletNumber: "x".repeat(41) })).status, 400);
      const saved = await put({ phone: " 0599123456 ", bankName: "بنك فلسطين", bankAccountNumber: "123-456", walletNumber: "0599000111", addressArea: "الرمال", addressDetails: "شارع الوحدة" });
      assert.equal(saved.status, 200);
      const read = await (await fetch(`${base}/api/b2b/profile`, { headers: { Cookie: cookie } })).json();
      assert.deepEqual(read.profile, { phone: "0599123456", bankName: "بنك فلسطين", bankAccountNumber: "123-456", walletNumber: "0599000111", addressArea: "الرمال", addressDetails: "شارع الوحدة" });
    } finally {
      server.close();
    }
  });

  it("rejects a phone number that is not a phone number, and lets the store clear it", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;
    const json = { "Content-Type": "application/json" };
    try {
      const login = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ role: "merchant", identifier: "store@example.test", password: "123456" }),
      });
      const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      const put = (body: unknown) =>
        fetch(`${base}/api/b2b/profile`, { method: "PUT", headers: { ...json, Cookie: cookie }, body: JSON.stringify(body) });
      assert.equal((await put({ phone: "abc" })).status, 400);
      assert.equal((await put({ phone: "123" })).status, 400);
      assert.equal((await put({ phone: "0599<script>" })).status, 400);
      assert.equal((await put({ phone: "+970 599 123 456" })).status, 200);
      assert.equal((await put({ phone: "" })).status, 200);
      const read = await (await fetch(`${base}/api/b2b/profile`, { headers: { Cookie: cookie } })).json();
      assert.equal(read.profile.phone, "");
    } finally {
      server.close();
    }
  });
});
