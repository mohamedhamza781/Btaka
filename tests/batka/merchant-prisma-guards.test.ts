import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = "postgresql://stub:stub@127.0.0.1:1/stub";

type Row = {
  id: string;
  status: string;
  opsStatus: string;
  courierId: string | null;
  readinessStatus: string | null;
  batchId: null;
  returnCharge: null;
  driverFee: null;
  feeAmount: number;
  trackingNumber: string;
  parcelBrief: string;
  serviceType: string;
  senderAddress: object;
  recipientAddress: object;
};

let row: Row;
let adminRepo: import("../../server/adapters/prisma/admin-support-repository.adapter.ts").PrismaAdminSupportRepository;
let restore = () => {};

/** Minimal stand-in for Prisma's conditional update on one order row. */
function matches(where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === "OR") return (expected as Record<string, unknown>[]).some(matches);
    if (key === "AND") return (expected as Record<string, unknown>[]).every(matches);
    const actual = row[key as keyof Row];
    if (expected && typeof expected === "object") {
      const filter = expected as { in?: unknown[]; not?: unknown };
      return filter.in ? filter.in.includes(actual) : actual !== filter.not;
    }
    return actual === expected;
  });
}

before(async () => {
  const { prisma } = await import("../../server/adapters/prisma/client.ts");
  const admin = await import("../../server/adapters/prisma/admin-support-repository.adapter.ts");
  adminRepo = new admin.PrismaAdminSupportRepository();
  const stubs = {
    order: {
      findUnique: async () => ({ ...row, payment: null }),
      findMany: async () => [],
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
        if (!matches(where)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    paymentTransaction: { updateMany: async () => ({ count: 1 }), findMany: async () => [] },
    orderTimelineEvent: { create: async () => ({}) },
    discountRedemption: { findUnique: async () => null },
    operationsConfig: { findUnique: async () => null },
  };
  const client = prisma as unknown as Record<string, unknown>;
  const originals = Object.fromEntries([...Object.keys(stubs), "$transaction"].map((k) => [k, client[k]]));
  Object.assign(client, stubs, { $transaction: async (run: (tx: unknown) => unknown) => run(client) });
  restore = () => Object.assign(client, originals);
});

after(() => restore());

function given(status: string, opsStatus: string, readinessStatus: string | null = "READY_FOR_PICKUP") {
  row = {
    id: "o1",
    status,
    opsStatus,
    courierId: null,
    readinessStatus,
    batchId: null,
    returnCharge: null,
    driverFee: null,
    feeAmount: 14,
    trackingNumber: "BTK-1",
    parcelBrief: "Shoes",
    serviceType: "STANDARD",
    senderAddress: { area: "الرمال" },
    recipientAddress: { area: "النصر" },
  };
}

describe("store orders: rejecting a payment notice", () => {
  it("cancels an order Operations have not approved yet", async () => {
    given("AWAITING_COURIER_ASSIGNMENT", "PENDING");
    assert.equal(await adminRepo.reviewPayment({ orderId: "o1", decision: "REJECTED", reviewerId: "s1", note: "غير واضح" }), true);
    assert.equal(row.status, "CANCELLED");
    assert.equal(row.opsStatus, "REJECTED");
  });

  it("leaves an approved order, with or without a courier, running", async () => {
    for (const status of ["AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED", "PARCEL_PICKED_UP"]) {
      given(status, "APPROVED");
      assert.equal(await adminRepo.reviewPayment({ orderId: "o1", decision: "REJECTED", reviewerId: "s1" }), true);
      assert.equal(row.status, status, status);
      assert.equal(row.opsStatus, "APPROVED", status);
    }
  });
});

describe("store orders: offering a parcel to every courier", () => {
  it("refuses a parcel the store is still preparing", async () => {
    given("AWAITING_COURIER_ASSIGNMENT", "APPROVED", "NEEDS_PREPARATION");
    assert.equal(await adminRepo.broadcastOrder("o1"), null);
    assert.equal(row.status, "AWAITING_COURIER_ASSIGNMENT");
  });

  it("offers a ready parcel, and a customer parcel that has no readiness at all", async () => {
    for (const readiness of ["READY_FOR_PICKUP", null]) {
      given("AWAITING_COURIER_ASSIGNMENT", "APPROVED", readiness);
      const out = await adminRepo.broadcastOrder("o1");
      assert.equal(out?.trackingNumber, "BTK-1", String(readiness));
    }
  });
});
