import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = "postgresql://stub:stub@127.0.0.1:1/stub";

type Row = { id: string; status: string; opsStatus: string; courierId: string | null };

let row: Row;
let writes = 0;
let dispatchRepo: import("../../server/adapters/prisma/dispatch-repository.adapter.ts").PrismaDispatchRepository;
let adminRepo: import("../../server/adapters/prisma/admin-support-repository.adapter.ts").PrismaAdminSupportRepository;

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

let restore = () => {};

before(async () => {
  const { prisma } = await import("../../server/adapters/prisma/client.ts");
  const dispatch = await import("../../server/adapters/prisma/dispatch-repository.adapter.ts");
  const admin = await import("../../server/adapters/prisma/admin-support-repository.adapter.ts");
  dispatchRepo = new dispatch.PrismaDispatchRepository();
  adminRepo = new admin.PrismaAdminSupportRepository();

  const stubs = {
    order: {
      findUnique: async () => ({ ...row }),
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
        if (!matches(where)) return { count: 0 };
        writes += 1;
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    orderTimelineEvent: { create: async () => ({}) },
    courier: { findUnique: async () => ({ id: "drv_1", name: "D", isActive: true }) },
  };
  const client = prisma as unknown as Record<string, unknown>;
  const originals = Object.fromEntries(
    [...Object.keys(stubs), "$transaction"].map((k) => [k, client[k]]),
  );
  Object.assign(client, stubs, {
    $transaction: async (run: (tx: unknown) => unknown) => run(client),
  });
  restore = () => Object.assign(client, originals);
});

after(() => restore());

function given(status: string, opsStatus = "APPROVED", courierId: string | null = null) {
  row = { id: "o1", status, opsStatus, courierId };
  writes = 0;
}

describe("Order state guards", () => {
  it("lets a courier accept only approved, unassigned or own orders", async () => {
    for (const [status, ops, courier] of [
      ["CANCELLED", "APPROVED", null],
      ["DELIVERED", "APPROVED", null],
      ["AWAITING_COURIER_ASSIGNMENT", "PENDING", null],
      ["COURIER_ASSIGNED", "APPROVED", "drv_2"],
    ] as const) {
      given(status, ops, courier);
      assert.equal((await dispatchRepo.acceptOrder("drv_1", "o1")).ok, false, status);
      assert.equal(writes, 0);
    }
    given("AWAITING_COURIER_ASSIGNMENT");
    assert.equal((await dispatchRepo.acceptOrder("drv_1", "o1")).ok, true);
  });

  it("never reassigns, rejects or returns a finished order", async () => {
    for (const status of ["DELIVERED", "CANCELLED"]) {
      given(status);
      assert.equal(await adminRepo.assignCourier("o1", "drv_1"), false);
      assert.equal(await adminRepo.setOpsDecision("o1", "REJECTED"), false);
      assert.equal(await adminRepo.markReturnedToSender("o1"), false);
      assert.equal(await adminRepo.resolveOrderIssue("o1", "new address", true), false);
      assert.equal(writes, 0, status);
    }
  });

  it("does not let a courier reopen a delivered order", async () => {
    given("DELIVERED", "APPROVED", "drv_1");
    assert.equal((await dispatchRepo.failOrder("drv_1", "o1", "x")).ok, false);
    assert.equal((await dispatchRepo.respondToAssignment("drv_1", "o1", "REJECTED")).ok, false);
  });

  it("does not reject a parcel that was already picked up", async () => {
    given("OUT_FOR_DELIVERY");
    assert.equal(await adminRepo.setOpsDecision("o1", "REJECTED"), false);
    // AC 14.5: a picked-up parcel stays with its courier.
    assert.equal(await adminRepo.assignCourier("o1", "drv_1"), false);
  });
});
