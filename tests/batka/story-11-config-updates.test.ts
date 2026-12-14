import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = "postgresql://stub:stub@127.0.0.1:1/stub";

// Values an admin saved earlier; none of them equal the in-memory defaults.
let stored: Record<string, unknown> = {
  id: "singleton",
  acceptingOrders: true,
  pauseMessageAr: "saved message",
  blackoutEnabled: true,
  blackoutStart: "01:00",
  blackoutEnd: "02:00",
  baseFee: 42,
  perKmRate: 7,
  driverCommissionPct: 60,
  expressMult: 1.5,
  minFee: 10,
  bankName: "saved bank",
  bankTransferEnabled: false,
  eWalletEnabled: true,
};

let server: Server;
let base = "";
let cookie = "";
let restore = () => {};

before(async () => {
  const { prisma } = await import("../../server/adapters/prisma/client.ts");
  const { hashPassword } = await import("../../server/modules/iam/passwords.ts");
  const staff = {
    id: "s1",
    email: "ops@example.test",
    passwordHash: hashPassword("123456"),
    roleName: "Lead",
    permissions: ["dispatch:assign", "pricing:edit"],
  };
  const client = prisma as unknown as Record<string, unknown>;
  const originals = { staffUser: client.staffUser, operationsConfig: client.operationsConfig };
  Object.assign(client, {
    staffUser: { findFirst: async () => staff },
    operationsConfig: {
      findUnique: async () => ({ ...stored }),
      upsert: async ({ update }: { update: Record<string, unknown> }) => {
        stored = { ...stored, ...update };
        return { ...stored };
      },
    },
  });
  restore = () => Object.assign(client, originals);

  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
  const login = await post("/api/auth/login", {
    role: "admin",
    identifier: "ops@example.test",
    password: "123456",
  });
  cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
});

after(() => {
  server.close();
  restore();
});

function post(path: string, body: unknown) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

describe("Configuration updates", () => {
  it("keeps stored values for fields the request omits", async () => {
    assert.equal((await post("/api/admin/intake", { acceptingOrders: false })).status, 200);
    assert.equal(stored.pauseMessageAr, "saved message");
    assert.equal(stored.blackoutStart, "01:00");
    assert.equal(stored.blackoutEnabled, true);

    assert.equal((await post("/api/admin/pricing", { baseFee: 50 })).status, 200);
    assert.equal(stored.perKmRate, 7);
    assert.equal(stored.driverCommissionPct, 60);

    assert.equal((await post("/api/admin/payment-settings", { walletName: "w" })).status, 200);
    assert.equal(stored.bankName, "saved bank");
    assert.equal(stored.bankTransferEnabled, false);
  });
});
