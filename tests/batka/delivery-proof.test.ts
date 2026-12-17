import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // in-memory mode

let server: Server;
let base = "";
const cookies: Record<string, string> = {};

const photo = "data:image/png;base64,iVBORw0KGgo=";
const orderId = "ord_10258"; // out for delivery, assigned to drv_1

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  const login = async (role: string, identifier: string) =>
    ((await post("/api/auth/login", { role, identifier, password: "123456" })).headers.get("set-cookie") ?? "").split(";")[0];
  cookies.owner = await login("courier", "0500000003");
  cookies.admin = await login("admin", "ops@example.test");
});

after(() => server.close());

function post(path: string, body: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

const sendPhoto = (who: string, courierId: string, image = photo, order = orderId) =>
  post("/api/courier/proof", { courierId, orderId: order, photo: image }, cookies[who]);

describe("Story 33: optional delivery photo", () => {
  it("ac_33_3: refuses a photo before the order is delivered", async () => {
    assert.equal((await sendPhoto("owner", "drv_1")).status, 409);
  });

  it("ac_33_1: the delivery itself needs no photo", async () => {
    const res = await post(
      "/api/courier/sync",
      {
        courierId: "drv_1",
        mutations: [{ idempotencyKey: "proof-test-1", orderId, targetStatus: "DELIVERED", clientTimestamp: new Date().toISOString() }],
      },
      cookies.owner,
    );
    assert.equal(res.status, 200);
    assert.equal((await res.json()).outcomes[0].status, "APPLIED");
  });

  it("ac_33_3: only the order's courier may send it, and only once", async () => {
    assert.equal((await sendPhoto("owner", "drv_1", photo, "ord_not_mine")).status, 409);
    assert.equal((await sendPhoto("owner", "drv_1", "data:text/html;base64,PGI+")).status, 400);
    assert.equal((await sendPhoto("owner", "drv_1")).status, 201);
    assert.equal((await sendPhoto("owner", "drv_1")).status, 409);
  });

  it("ac_33_4: staff can view it and couriers cannot", async () => {
    const seen = await fetch(`${base}/api/admin/orders/${orderId}/delivery-proof`, { headers: { Cookie: cookies.admin } });
    assert.equal((await seen.json()).photoUrl, photo);
    const denied = await fetch(`${base}/api/admin/orders/${orderId}/delivery-proof`, { headers: { Cookie: cookies.owner } });
    assert.equal(denied.status, 401);
  });
});
