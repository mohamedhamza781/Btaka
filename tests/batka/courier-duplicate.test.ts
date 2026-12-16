import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = "postgresql://stub:stub@127.0.0.1:1/stub";

type Row = { id: string; status: string; opsStatus: string; courierId: string | null; courierAccept?: string };

let row: Row;
let events = 0;
/** When set, reads return this older copy, as for two requests that arrive together. */
let staleRead: Row | null = null;
let adminRepo: import("../../server/adapters/prisma/admin-support-repository.adapter.ts").PrismaAdminSupportRepository;

function matches(where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === "OR") return (expected as Record<string, unknown>[]).some(matches);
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
  const admin = await import("../../server/adapters/prisma/admin-support-repository.adapter.ts");
  adminRepo = new admin.PrismaAdminSupportRepository();

  const stubs = {
    order: {
      findUnique: async () => ({ ...(staleRead ?? row) }),
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
        if (!matches(where)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    orderTimelineEvent: {
      create: async () => {
        events += 1;
        return {};
      },
    },
    courier: { findUnique: async () => ({ id: "drv_1", name: "D", isActive: true }) },
    payment: { findUnique: async () => null, findFirst: async () => null },
  };
  const client = prisma as unknown as Record<string, unknown>;
  const originals = Object.fromEntries(
    [...Object.keys(stubs), "$transaction"].map((k) => [k, client[k]]),
  );
  Object.assign(client, stubs, {
    $transaction: async (run: (tx: unknown) => unknown) => run(client),
  });
  restore = () => Object.assign(client, originals);
  adminRepo.hasUnconfirmedPayment = async () => false;
});

after(() => restore());

function given(status: string, courierId: string | null, courierAccept = "PENDING") {
  row = { id: "o1", status, opsStatus: "APPROVED", courierId, courierAccept };
  events = 0;
  staleRead = null;
}

describe("Story 25: one order shown once to a courier", () => {
  it("ac_25_1: refuses assigning the same courier again and keeps the answer", async () => {
    given("COURIER_ASSIGNED", "drv_1", "ACCEPTED");
    assert.ok(await adminRepo.assignmentBlocker("o1", "drv_1"));
    assert.equal(await adminRepo.assignCourier("o1", "drv_1"), false);
    assert.equal(row.courierAccept, "ACCEPTED");
    assert.equal(events, 0);
  });

  it("ac_25_1: refuses the second of two requests that read the order together", async () => {
    given("AWAITING_COURIER_ASSIGNMENT", null);
    staleRead = { ...row };
    assert.equal(await adminRepo.assignCourier("o1", "drv_1"), true);
    assert.equal(await adminRepo.assignCourier("o1", "drv_1"), false);
    assert.equal(events, 1);
  });

  it("ac_25_2: still assigns an unassigned order or one held by another courier", async () => {
    for (const [status, courierId] of [
      ["AWAITING_COURIER_ASSIGNMENT", null],
      ["COURIER_ASSIGNED", "drv_2"],
    ] as const) {
      given(status, courierId);
      assert.equal(await adminRepo.assignCourier("o1", "drv_1"), true, status);
      assert.equal(row.courierId, "drv_1");
    }
  });
});
