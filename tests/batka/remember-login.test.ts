import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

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

const login = (role: string, identifier: string, remember?: boolean) =>
  fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role, identifier, password: "123456", ...(remember === undefined ? {} : { remember }) }),
  });

const days = (res: Response) => {
  const maxAge = /Max-Age=(\d+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
  return Number(maxAge) / 86400;
};

describe("Story 36: remember login", () => {
  it("ac_36_2: lifetimes follow the role and the switch", async () => {
    // A courier stays signed in until they sign out, with or without the switch.
    assert.equal(days(await login("courier", "0500000003")), 400);
    assert.equal(days(await login("courier", "0500000003", true)), 400);
    assert.equal(days(await login("merchant", "store@example.test")), 0.5);
    assert.equal(days(await login("merchant", "store@example.test", true)), 30);
    assert.equal(days(await login("admin", "ops@example.test", true)), 7);
    assert.equal(days(await login("ops", "ops@example.test", true)), 7);
  });

  it("ac_36_3: a valid cookie is confirmed without the password", async () => {
    const cookie = ((await login("courier", "0500000003", true)).headers.get("set-cookie") ?? "").split(";")[0];
    const res = await fetch(`${base}/api/auth/session?role=courier`, { headers: { Cookie: cookie } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.userId, "drv_1");
    assert.equal(JSON.stringify(body).includes("passwordHash"), false);
  });

  it("ac_36_4: no cookie, or the cookie of another role, is refused", async () => {
    assert.equal((await fetch(`${base}/api/auth/session?role=courier`)).status, 401);
    const cookie = ((await login("merchant", "store@example.test", true)).headers.get("set-cookie") ?? "").split(";")[0];
    assert.equal((await fetch(`${base}/api/auth/session?role=courier`, { headers: { Cookie: cookie } })).status, 401);
    assert.equal((await fetch(`${base}/api/auth/session?role=customer`)).status, 400);
  });

  it("ac_36_5: a signed-out cookie stops working", async () => {
    const cookie = ((await login("ops", "ops@example.test", true)).headers.get("set-cookie") ?? "").split(";")[0];
    await fetch(`${base}/api/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ role: "ops" }),
    });
    assert.equal((await fetch(`${base}/api/auth/session?role=ops`, { headers: { Cookie: cookie } })).status, 401);
  });
});
