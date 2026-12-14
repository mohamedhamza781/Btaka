import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { Express } from "express";

process.env.DATABASE_URL = ""; // in-memory mode

let app: Express;
let server: Server;
let base = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  app = createApp();
  server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
});

after(() => {
  server.close();
});

function post(path: string, body: unknown, cookie = "") {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

async function cookieFor(role: string, identifier: string) {
  const res = await post("/api/auth/login", { role, identifier, password: "123456" });
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
  handle: { stack?: Layer[] };
}

function routes(stack: Layer[]): NonNullable<Layer["route"]>[] {
  return stack.flatMap((layer) =>
    layer.route ? [layer.route] : layer.handle.stack ? routes(layer.handle.stack) : [],
  );
}

describe("Input validation", () => {
  it("is declared on every route", () => {
    const all = routes((app as unknown as { _router: { stack: Layer[] } })._router.stack);
    assert.ok(all.length >= 60, `only ${all.length} routes found`);
    const missing = all
      .filter((r) => !r.stack.some((l) => (l.handle as { isValidator?: boolean }).isValidator))
      .map((r) => `${Object.keys(r.methods)[0]} ${r.path}`);
    assert.deepEqual(missing, []);
  });

  it("rejects unknown properties, wrong types and injection-shaped ids", async () => {
    const courier = await cookieFor("courier", "0500000003");
    const admin = await cookieFor("admin", "ops@example.test");
    const cases: [string, unknown, string][] = [
      ["/api/courier/sync", { mutations: "all" }, courier],
      ["/api/courier/fail", { orderId: "x' OR '1'='1" }, courier],
      ["/api/admin/pricing", { baseFee: -5 }, admin],
      ["/api/admin/pricing", { baseFee: "abc" }, admin],
      ["/api/admin/couriers", { name: "N", phone: "0599000000", isAdmin: true }, admin],
      ["/api/b2c/orders", { sender: "me" }, ""],
    ];
    for (const [path, body, cookie] of cases) {
      const res = await post(path, body, cookie);
      assert.equal(res.status, 400, `${path} ${JSON.stringify(body)}`);
      assert.equal((await res.json()).error, "ValidationError");
    }
    assert.equal((await fetch(`${base}/api/ads?sort=id;drop`)).status, 400);
  });
});

describe("HTTP protections", () => {
  it("sets security headers and hides the framework", async () => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.ok(res.headers.get("content-security-policy"));
    assert.ok(res.headers.get("strict-transport-security"));
    assert.equal(res.headers.get("x-powered-by"), null);
  });

  it("limits body size on ordinary routes", async () => {
    const res = await post("/api/complaints", { message: "x".repeat(200_000) });
    assert.equal(res.status, 413);
  });

  it("limits repeated OTP requests for one phone", async () => {
    let last = 0;
    for (let i = 0; i < 6; i += 1) {
      last = (await post("/api/auth/customer/send-otp", { phone: "0599000222" })).status;
    }
    assert.equal(last, 429);
  });
});

describe("Schemas accept what the web client sends", () => {
  it("parses the client payload shapes", async () => {
    const s = await import("../../server/shared/schemas.ts");
    const addr = { governorate: "GAZA", city: "غزة", area: "الرمال", neighborhood: "الرمال", details: "d" };
    const person = { name: "A", phone: "0599111222", address: addr };
    const order = { sender: person, recipient: person, parcelBrief: "p", serviceType: "STANDARD" };
    const samples: [{ safeParse(v: unknown): { success: boolean } }, unknown][] = [
      [s.b2cSchemas.create.body, { ...order, customerId: null, isGuest: true, scheduleType: "IMMEDIATE", paymentMethod: "E_WALLET", receiptUrl: null }],
      [s.b2bSchemas.create.body, { merchantId: "merch_1", customer: { name: "A", phone: "" }, recipient: person, pickupAddress: addr, parcelBrief: "p", serviceType: "STANDARD", readinessStatus: "NEEDS_PREPARATION", expectedReadyAt: new Date().toISOString(), paymentMethod: "BANK_CARD", receiptUrl: null }],
      [s.courierSchemas.sync.body, { courierId: "drv_1", mutations: [{ idempotencyKey: "idem_o_DELIVERED_1", orderId: "ord_1_2", targetStatus: "DELIVERED", clientTimestamp: new Date().toISOString() }] }],
      [s.adminSchemas.dispatch.body, { orderId: "ord_1", courierId: "drv_1", actorId: undefined, driverFee: 12 }],
      [s.adminSchemas.createStaff.body, { email: "a@b.ps", password: "12345678", roleName: "r", permissions: ["dispatch:assign", "orders:monitor"], shiftStart: "08:00", shiftEnd: "16:00" }],
      [s.adminSchemas.createAd.body, { title: "t", imageData: "data:image/webp;base64,AA", linkUrl: null, objectPos: "center" }],
      [s.adminSchemas.zonePricing.body, { fromZone: "a", toZone: "b", fixedFee: 15, expressFee: 22 }],
      [s.adminSchemas.merchantMoney.body, { merchantId: "merch_1", amount: 15.5 }],
    ];
    samples.forEach(([schema, value], i) => assert.ok(schema.safeParse(value).success, `sample ${i}`));
  });
});
