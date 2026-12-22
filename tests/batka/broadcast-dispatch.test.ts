import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
let adminCookie = "";
let courier1Cookie = "";
let courier2Cookie = "";
let courier1Id = "";
let courier2Id = "";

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

  courier1Id = "drv_1";
  courier2Id = "drv_2";

  const login1 = await req(
    "POST",
    "/api/auth/login",
    { role: "courier", identifier: "0500000003", password: "123456" },
    "",
  );
  assert.equal(login1.status, 200);
  courier1Cookie = cookieOf(login1);

  const login2 = await req(
    "POST",
    "/api/auth/login",
    { role: "courier", identifier: "0599777666", password: "123456" },
    "",
  );
  assert.equal(login2.status, 200);
  courier2Cookie = cookieOf(login2);
});

after(() => server.close());

describe("Broadcast dispatch & race-condition protection", () => {
  it("broadcasts an order to all couriers and lets only the first claimant win", async () => {
    const at = (area: string) => ({ governorate: "GAZA", city: "غزة", area, neighborhood: area, details: "d" });
    const created = await req(
      "POST",
      "/api/b2c/orders",
      {
        sender: { name: "مرسل", phone: "0599111222", address: at("السرايا") },
        recipient: { name: "مستلم", phone: "0599333444", address: at("الجندي") },
        parcelBrief: "طرد سريع",
        serviceType: "EXPRESS",
        scheduleType: "IMMEDIATE",
        paymentMethod: "E_WALLET",
        receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
      },
      "",
    );
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    const orderId = createdBody.order.orderId as string;

    const payRes = await req("POST", `/api/admin/orders/${orderId}/payment-decision`, { decision: "CONFIRMED" });
    assert.equal(payRes.status, 200);

    const bcast = await req("POST", "/api/admin/dispatch/broadcast", { orderId });
    assert.equal(bcast.status, 200);
    const bcastBody = await bcast.json();
    assert.equal(bcastBody.ok, true);

    // Both couriers click Accept simultaneously
    const [res1, res2] = await Promise.all([
      req("POST", "/api/courier/accept", { orderId, courierId: courier1Id }, courier1Cookie),
      req("POST", "/api/courier/accept", { orderId, courierId: courier2Id }, courier2Cookie),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const winnerBody = res1.status === 200 ? await res1.json() : await res2.json();
    const loserBody = res1.status === 409 ? await res1.json() : await res2.json();
    assert.equal(winnerBody.ok, true);
    assert.equal(winnerBody.order.orderId, orderId);
    assert.equal(loserBody.ok, false);
    assert.equal(loserBody.conflict, true);
  });

  it("requires a reason and admin/ops approval before unassigning a rejected order", async () => {
    const at = (area: string) => ({ governorate: "GAZA", city: "غزة", area, neighborhood: area, details: "d" });
    const created = await req(
      "POST",
      "/api/b2c/orders",
      {
        sender: { name: "مرسل", phone: "0599111222", address: at("السرايا") },
        recipient: { name: "مستلم", phone: "0599333444", address: at("الجندي") },
        parcelBrief: "طرد تجريبي",
        serviceType: "STANDARD",
        scheduleType: "IMMEDIATE",
        paymentMethod: "E_WALLET",
        receiptUrl: "data:image/png;base64,iVBORw0KGgo=",
      },
      "",
    );
    assert.equal(created.status, 201);
    const { order } = await created.json();
    const orderId = order.orderId as string;

    await req("POST", `/api/admin/orders/${orderId}/payment-decision`, { decision: "CONFIRMED" });
    const assignRes = await req("POST", "/api/admin/dispatch", { orderId, courierId: courier1Id, etaMinutes: 30 });
    assert.equal(assignRes.status, 200);

    // Reject without reason fails
    const noReason = await req("POST", "/api/courier/respond", { orderId, decision: "REJECTED" }, courier1Cookie);
    assert.equal(noReason.status, 400);

    // Reject with reason stays pending admin/ops approval
    const rejRes = await req(
      "POST",
      "/api/courier/respond",
      { orderId, decision: "REJECTED", reason: "عطل في الدراجة" },
      courier1Cookie,
    );
    assert.equal(rejRes.status, 200);
    const rejBody = await rejRes.json();
    assert.equal(rejBody.pendingApproval, true);

    // Courier 2 cannot claim it while rejection is still pending approval
    const earlyClaim = await req("POST", "/api/courier/accept", { orderId }, courier2Cookie);
    assert.equal(earlyClaim.status, 409);

    // Admin/Ops approves the rejection -> order becomes unassigned and ready for broadcast/re-assign
    const approveRej = await req("POST", `/api/admin/orders/${orderId}/courier-reject-decision`, {
      decision: "APPROVED",
    });
    assert.equal(approveRej.status, 200);

    // Now broadcast and courier 2 can claim it
    const bcast = await req("POST", "/api/admin/dispatch/broadcast", { orderId });
    assert.equal(bcast.status, 200);

    const claim2 = await req("POST", "/api/courier/accept", { orderId }, courier2Cookie);
    assert.equal(claim2.status, 200);
  });
});
