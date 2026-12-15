import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { adminSchemas } from "../../server/shared/schemas.ts";
import { isPaymentConfigured } from "../../server/modules/payments/review.ts";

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

async function signIn(role: string, identifier: string) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role, identifier, password: "123456" }),
  });
  assert.equal(res.status, 200);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  return (method: string, path: string, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
}

describe("Story 16: delivery time set by Operations", () => {
  it("ac_16_1: accepts 5 to 720 whole minutes only", () => {
    const body = adminSchemas.opsDecision.body;
    assert.equal(body.safeParse({ decision: "APPROVED", etaMinutes: 45 }).success, true);
    for (const etaMinutes of [4, 721, 30.5, "45"]) {
      assert.equal(body.safeParse({ decision: "APPROVED", etaMinutes }).success, false, String(etaMinutes));
    }
    assert.equal(adminSchemas.dispatch.body.safeParse({ orderId: "o1", courierId: "c1", etaMinutes: 20 }).success, true);
  });
});

describe("Story 17: merchant inbox", () => {
  it("ac_17_1_and_2: staff see a message with its photo, reply, and the merchant sees the reply", async () => {
    const merchant = await signIn("merchant", "store@example.test");
    const staff = await signIn("admin", "ops@example.test");
    const photo = "data:image/png;base64,iVBORw0KGgo=";

    assert.equal((await merchant("POST", "/api/b2b/chat", {})).status, 400);
    assert.equal((await merchant("POST", "/api/b2b/chat", { attachment: "https://example.com/x.png" })).status, 400);
    const sent = await (await merchant("POST", "/api/b2b/chat", { text: "فاتورة اليوم", attachment: photo })).json();
    assert.equal(sent.message.hasAttachment, true);

    const threads = (await (await staff("GET", "/api/admin/merchant-messages")).json()).threads;
    const mine = threads.flatMap((t: { messages: Array<{ id: string; text: string; hasAttachment: boolean }> }) => t.messages).find((m: { id: string }) => m.id === sent.message.id);
    assert.equal(mine.hasAttachment, true);
    assert.equal(JSON.stringify(threads).includes("base64"), false);
    const attachment = await (await staff("GET", `/api/admin/merchant-messages/${sent.message.id}/attachment`)).json();
    assert.equal(attachment.attachment, photo);

    const merchantId = threads[0].merchantId;
    assert.equal((await staff("POST", `/api/admin/merchant-messages/${merchantId}/reply`, { text: "وصلتنا الفاتورة" })).status, 201);
    const seen = await (await merchant("GET", "/api/b2b/orders")).json();
    assert.ok(seen.chats.some((c: { sender: string; text: string }) => c.sender === "ADMIN" && c.text === "وصلتنا الفاتورة"));
  });

  it("ac_17_1: the inbox needs a staff session", async () => {
    const res = await fetch(`${base}/api/admin/merchant-messages`);
    assert.equal(res.status, 401);
    const merchant = await signIn("merchant", "store@example.test");
    assert.equal((await merchant("GET", "/api/admin/merchant-messages")).status, 401);
  });
});

describe("Story 14: payment details", () => {
  it("ac_14_10: a method takes orders only when its account is filled in", () => {
    const cfg = { bankTransferEnabled: true, eWalletEnabled: true, bankAccountNumber: "", walletNumber: "" };
    assert.equal(isPaymentConfigured(cfg, "BANK_CARD"), false);
    assert.equal(isPaymentConfigured({ ...cfg, bankAccountNumber: "123" }, "BANK_CARD"), true);
    assert.equal(isPaymentConfigured({ ...cfg, bankAccountNumber: "123" }, "E_WALLET"), false);
    assert.equal(isPaymentConfigured({ ...cfg, walletNumber: "9", eWalletEnabled: false }, "E_WALLET"), false);
  });
});
