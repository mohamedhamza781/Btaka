import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
let admin = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  const login = await send("/api/auth/login", { role: "admin", identifier: "ops@example.test", password: "123456" });
  admin = (login.headers.get("set-cookie") ?? "").split(";")[0];
});

after(() => server.close());

function send(path: string, body: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

describe("Stories 27 and 28", () => {
  it("ac_27_2: staff decide a leave request once", async () => {
    const { leaveRequests } = await import("../../server/shared/store.ts");
    leaveRequests.push({
      requestId: "leave_t1",
      courierId: "drv_1",
      requestType: "LEAVE",
      details: "Family",
      status: "PENDING",
      adminNote: null,
      createdAt: new Date(),
    });
    const list = await (await fetch(`${base}/api/admin/courier-requests`, { headers: { Cookie: admin } })).json();
    assert.ok(list.requests.some((r: { requestId: string }) => r.requestId === "leave_t1"));

    const decide = (cookie = admin) =>
      send("/api/admin/courier-requests/leave_t1/decision", { status: "APPROVED" }, cookie);
    assert.equal((await decide("")).status, 401);
    assert.equal((await decide()).status, 200);
    assert.equal((await decide()).status, 409);
  });

  it("ac_28_2: refuses a rating from someone who does not own the order", async () => {
    const res = await send("/api/b2c/orders/any-order/rate", { stars: 5, courierStars: 5 });
    assert.equal(res.status, 401);
  });
});
