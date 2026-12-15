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

after(() => {
  server.close();
});

function call(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  return fetch(`${base}${path}`, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(init.cookie ? { Cookie: init.cookie } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
}

async function login(role: string, identifier: string, password = "123456") {
  const res = await call("/api/auth/login", {
    method: "POST",
    body: { role, identifier, password },
  });
  return { res, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}

describe("Story 7: authentication and access control", () => {
  it("ac_7_1 rejects a wrong password and an unknown role", async () => {
    assert.equal((await login("admin", "ops@example.test", "wrong-password")).res.status, 401);
    assert.equal((await login("customer", "0599111222")).res.status, 400);
  });

  it("ac_7_1 rate-limits repeated failures", async () => {
    for (let i = 0; i < 5; i += 1) await login("merchant", "nobody@example.test", "wrong-password");
    assert.equal((await login("merchant", "nobody@example.test", "wrong-password")).res.status, 429);
  });

  it("ac_7_2 issues a HttpOnly cookie and rejects a forged one", async () => {
    const { res, cookie } = await login("admin", "ops@example.test");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("set-cookie") ?? "", /HttpOnly/);
    assert.match(res.headers.get("set-cookie") ?? "", /SameSite=Lax/);
    assert.equal((await call("/api/admin/overview", { cookie })).status, 200);
    const forged = `${cookie.slice(0, -4)}AAAA`;
    assert.equal((await call("/api/admin/overview", { cookie: forged })).status, 401);
  });

  it("ac_7_3 rejects anonymous access to protected endpoints", async () => {
    for (const path of [
      "/api/admin/overview",
      "/api/admin/staff",
      "/api/courier/dashboard",
      "/api/b2b/orders",
      "/api/notifications/history?channel=admin",
    ]) {
      assert.equal((await call(path)).status, 401, path);
    }
    const ads = await call("/api/admin/ads", {
      method: "POST",
      body: { imageData: "data:image/png;base64,AA" },
    });
    assert.equal(ads.status, 401);
    const orders = await (await call("/api/b2c/orders?phone=0599111222")).json();
    assert.deepEqual(orders.orders, []);
  });

  it("ac_7_3 rejects a courier session on admin endpoints", async () => {
    const { cookie } = await login("courier", "0500000003");
    assert.equal((await call("/api/courier/dashboard", { cookie })).status, 200);
    assert.equal((await call("/api/admin/overview", { cookie })).status, 401);
  });

  it("ac_7_4 refuses self-modification of staff permissions", async () => {
    const { cookie } = await login("admin", "ops@example.test");
    const res = await call("/api/admin/staff/staff_ops", {
      method: "PATCH",
      cookie,
      body: { permissions: ["rbac:manage"] },
    });
    assert.equal(res.status, 403);
  });

  it("ac_7_6 refuses to set or change a customer password without proof", async () => {
    const profile = {
      phone: "0599000111",
      name: "Test User",
      password: "secret123",
      area: "Rimal",
      details: "Street 1",
    };
    const complete = await call("/api/auth/customer/complete-profile", {
      method: "POST",
      body: profile,
    });
    assert.equal(complete.status, 401);
    const put = await call("/api/auth/customer/profile", { method: "PUT", body: profile });
    assert.equal(put.status, 401);
    const off = await call("/api/auth/customer/deactivate", { method: "POST", body: profile });
    assert.equal(off.status, 401);
  });

  it("ac_7_7 refuses demo OTP in production", async () => {
    process.env.NODE_ENV = "production";
    try {
      const res = await call("/api/auth/customer/send-otp", {
        method: "POST",
        body: { phone: "0599000111" },
      });
      assert.equal(res.status, 503);
    } finally {
      delete process.env.NODE_ENV;
    }
  });

  it("ac_7_8 check-phone never reveals a customer name to anonymous callers", async () => {
    const res = await call("/api/auth/customer/check-phone", {
      method: "POST",
      body: { phone: "0599000111" },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), ["hasPassword", "ok", "phone", "registered"]);
  });

  it("ac_7_9 logout revokes that session on the server, other devices stay signed in", async () => {
    const first = await login("merchant", "store@example.test");
    const second = await login("merchant", "store@example.test");
    assert.equal(first.res.status, 200);
    assert.notEqual(first.cookie, second.cookie);
    assert.equal((await call("/api/b2b/orders", { cookie: first.cookie })).status, 200);

    const out = await call("/api/auth/logout", {
      method: "POST",
      body: { role: "merchant" },
      cookie: first.cookie,
    });
    assert.equal(out.status, 200);

    // A copy of the cookie that was stolen before logout no longer works.
    assert.equal((await call("/api/b2b/orders", { cookie: first.cookie })).status, 401);
    assert.equal((await call("/api/b2b/orders", { cookie: second.cookie })).status, 200);
  });

  it("ac_7_10 a password reset signs out every older customer session", async () => {
    const phone = "0599777001";
    const otpToken = async () => {
      await call("/api/auth/customer/send-otp", { method: "POST", body: { phone } });
      const verified = await call("/api/auth/customer/verify-otp", {
        method: "POST",
        body: { phone, otp: "1234" },
      });
      return ((await verified.json()) as { resetToken: string }).resetToken;
    };
    const registered = await call("/api/auth/customer/complete-profile", {
      method: "POST",
      body: {
        phone,
        resetToken: await otpToken(),
        name: "Reset Tester",
        password: "first-pass",
        governorate: "GAZA",
        area: "Rimal",
        details: "Street 1",
      },
    });
    assert.equal(registered.status, 200);
    const oldCookie = (registered.headers.get("set-cookie") ?? "").split(";")[0];
    const before = (await (await call("/api/auth/customer/session", { cookie: oldCookie })).json()) as { ok: boolean };
    assert.equal(before.ok, true);

    const reset = await call("/api/auth/customer/reset-password", {
      method: "POST",
      body: { phone, resetToken: await otpToken(), newPassword: "second-pass" },
    });
    assert.equal(reset.status, 200);
    const newCookie = (reset.headers.get("set-cookie") ?? "").split(";")[0];

    const stale = (await (await call("/api/auth/customer/session", { cookie: oldCookie })).json()) as { ok: boolean };
    const fresh = (await (await call("/api/auth/customer/session", { cookie: newCookie })).json()) as { ok: boolean };
    assert.equal(stale.ok, false);
    assert.equal(fresh.ok, true);
  });
});
