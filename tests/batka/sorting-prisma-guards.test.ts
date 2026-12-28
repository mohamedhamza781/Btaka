import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = "postgresql://stub:stub@127.0.0.1:1/stub";

/**
 * The sorting route of a standard parcel, below the HTTP layer: Operations send a courier to carry the parcel
 * to the sorting point, the courier hands it over, then a delivery courier is chosen by area. These tests
 * run the real Prisma repositories against a small in-memory stand-in for the order table.
 */

type Row = {
  id: string;
  trackingNumber: string;
  merchantId: string | null;
  serviceType: "STANDARD" | "EXPRESS";
  status: string;
  opsStatus: string;
  courierId: string | null;
  courierAccept: string;
  sortingStage: string | null;
  sortingHub: string | null;
  sortingAddress: string | null;
  assignBatchId: string | null;
  driverFee: number | null;
  feeAmount: number;
};

let rows: Row[] = [];
let legs: { orderId: string; courierId: string; amount: number }[] = [];
let timeline: { orderId: string; status: string; note?: string }[] = [];
let adminRepo: import("../../server/adapters/prisma/admin-support-repository.adapter.ts").PrismaAdminSupportRepository;
let dispatchRepo: import("../../server/adapters/prisma/dispatch-repository.adapter.ts").PrismaDispatchRepository;
let restore = () => {};

function matches(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === "OR") return (expected as Record<string, unknown>[]).some((w) => matches(row, w));
    const actual = row[key as keyof Row];
    if (expected !== null && typeof expected === "object") {
      const filter = expected as { in?: unknown[]; not?: unknown };
      if (filter.in) return filter.in.includes(actual);
      return actual !== filter.not;
    }
    return actual === expected;
  });
}

before(async () => {
  const { prisma } = await import("../../server/adapters/prisma/client.ts");
  const admin = await import("../../server/adapters/prisma/admin-support-repository.adapter.ts");
  const dispatch = await import("../../server/adapters/prisma/dispatch-repository.adapter.ts");
  adminRepo = new admin.PrismaAdminSupportRepository();
  dispatchRepo = new dispatch.PrismaDispatchRepository();
  const stubs = {
    order: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => rows.filter((r) => matches(r, where)).map((r) => ({ ...r })),
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = rows.find((r) => r.id === where.id);
        return found ? { ...found } : null;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
        const hit = rows.filter((r) => matches(r, where));
        for (const r of hit) Object.assign(r, data);
        return { count: hit.length };
      },
    },
    orderTimelineEvent: {
      create: async ({ data }: { data: (typeof timeline)[number] }) => void timeline.push(data),
      createMany: async ({ data }: { data: typeof timeline }) => void timeline.push(...data),
    },
    operationsConfig: { findUnique: async () => ({ driverCommissionPct: 70 }) },
    sortingHub: { findUnique: async () => null },
    sortingLegFee: {
      upsert: async ({ create }: { create: (typeof legs)[number] }) => {
        legs = [...legs.filter((l) => l.orderId !== create.orderId), create];
      },
    },
  };
  const client = prisma as unknown as Record<string, unknown>;
  const originals = Object.fromEntries([...Object.keys(stubs), "$transaction"].map((k) => [k, client[k]]));
  Object.assign(client, stubs, { $transaction: async (run: (tx: unknown) => unknown) => run(client) });
  restore = () => Object.assign(client, originals);
});

after(() => restore());

const row = (over: Partial<Row> = {}): Row => ({
  id: "o1",
  trackingNumber: "BTK-1",
  merchantId: "merch_1",
  serviceType: "STANDARD",
  status: "AWAITING_COURIER_ASSIGNMENT",
  opsStatus: "APPROVED",
  courierId: null,
  courierAccept: "NONE",
  sortingStage: null,
  sortingHub: null,
  sortingAddress: null,
  assignBatchId: null,
  driverFee: null,
  feeAmount: 20,
  ...over,
});

beforeEach(() => {
  rows = [];
  legs = [];
  timeline = [];
});

const sort = (ids: string[], stage: "PICKUP_FOR_SORTING" | "IN_SORTING_CENTER" | "SORTED_FOR_DELIVERY", courierId?: string, driverFee?: number, useCommission?: boolean) =>
  adminRepo.updateSortingStage(ids, stage, courierId, "غزة", driverFee, undefined, undefined, useCommission);

describe("sorting route: Operations step", () => {
  it("only standard parcels that are still open enter the route", async () => {
    rows = [
      row({ id: "std" }),
      row({ id: "express", serviceType: "EXPRESS" }),
      row({ id: "rejected", opsStatus: "REJECTED", status: "CANCELLED" }),
      row({ id: "cancelled", status: "CANCELLED" }),
      row({ id: "delivered", status: "DELIVERED" }),
      row({ id: "failed", status: "DELIVERY_FAILED" }),
      row({ id: "ontheway", status: "OUT_FOR_DELIVERY" }),
    ];
    const out = await sort(rows.map((r) => r.id), "IN_SORTING_CENTER");
    assert.deepEqual(out.updatedIds, ["std"]);
    for (const untouched of ["express", "rejected", "cancelled", "delivered", "failed", "ontheway"]) {
      assert.equal(rows.find((r) => r.id === untouched)?.sortingStage, null, untouched);
    }
  });

  it("an unknown or express-only request changes nothing and reports no updated parcel", async () => {
    rows = [row({ id: "express", serviceType: "EXPRESS" })];
    assert.deepEqual((await sort(["express", "ghost"], "PICKUP_FOR_SORTING", "drv_1", 8)).updatedIds, []);
    assert.equal(timeline.length, 0);
  });

  it("sending a courier to the sorting point makes the parcel theirs to accept, with the fee Operations typed", async () => {
    rows = [row()];
    await sort(["o1"], "PICKUP_FOR_SORTING", "drv_1", 8);
    assert.equal(rows[0].status, "COURIER_ASSIGNED");
    assert.equal(rows[0].courierId, "drv_1");
    assert.equal(rows[0].courierAccept, "PENDING");
    assert.equal(rows[0].sortingStage, "PICKUP_FOR_SORTING");
    assert.equal(rows[0].driverFee, 8);
  });

  it("choosing the commission share clears an earlier typed fee", async () => {
    rows = [row({ driverFee: 8 })];
    await sort(["o1"], "PICKUP_FOR_SORTING", "drv_1", undefined, true);
    assert.equal(rows[0].driverFee, null);
  });

  it("without a courier the pickup stage releases whoever was assigned before", async () => {
    rows = [row({ courierId: "drv_1", courierAccept: "ACCEPTED", status: "COURIER_ASSIGNED" })];
    await sort(["o1"], "PICKUP_FOR_SORTING");
    assert.equal(rows[0].courierId, null);
    assert.equal(rows[0].status, "AWAITING_COURIER_ASSIGNMENT");
    assert.equal(rows[0].courierAccept, "NONE");
  });

  it("the delivery step gives the parcel to the delivery courier, who must accept it", async () => {
    rows = [row({ sortingStage: "IN_SORTING_CENTER" })];
    await sort(["o1"], "SORTED_FOR_DELIVERY", "drv_2", 6);
    assert.equal(rows[0].courierId, "drv_2");
    assert.equal(rows[0].courierAccept, "PENDING");
    assert.equal(rows[0].status, "COURIER_ASSIGNED");
    assert.equal(rows[0].sortingStage, "SORTED_FOR_DELIVERY");
  });
});

describe("sorting route: the courier who carries the parcel to the sorting point", () => {
  it("is paid once and released when Operations or the courier close the leg", async () => {
    rows = [row({ courierId: "drv_1", courierAccept: "ACCEPTED", status: "PARCEL_PICKED_UP", sortingStage: "PICKUP_FOR_SORTING", driverFee: 8 })];
    const done = await dispatchRepo.handoverToSorting("drv_1", "o1");
    assert.equal(done?.trackingNumber, "BTK-1");
    assert.deepEqual(legs, [{ orderId: "o1", courierId: "drv_1", amount: 8 }]);
    assert.equal(rows[0].courierId, null);
    assert.equal(rows[0].sortingStage, "IN_SORTING_CENTER");
    assert.equal(rows[0].status, "AWAITING_COURIER_ASSIGNMENT");
    assert.equal(rows[0].driverFee, null, "the delivery leg starts from its own fee");
    // A second hand-over of the same parcel pays nothing more.
    assert.equal(await dispatchRepo.handoverToSorting("drv_1", "o1"), null);
    assert.equal(legs.length, 1);
  });

  it("is paid the saved commission share when no fee was typed", async () => {
    rows = [row({ courierId: "drv_1", courierAccept: "ACCEPTED", status: "COURIER_ASSIGNED", sortingStage: "PICKUP_FOR_SORTING" })];
    await dispatchRepo.handoverToSorting("drv_1", "o1");
    assert.equal(legs[0].amount, 14, "70% of a 20 fee");
  });

  it("is paid when Operations record the arrival themselves, and only once", async () => {
    rows = [row({ courierId: "drv_1", courierAccept: "ACCEPTED", status: "PARCEL_PICKED_UP", sortingStage: "PICKUP_FOR_SORTING", driverFee: 8 })];
    await sort(["o1"], "IN_SORTING_CENTER");
    assert.equal(legs.length, 1);
    assert.equal(rows[0].courierId, null);
    await sort(["o1"], "IN_SORTING_CENTER");
    assert.deepEqual(legs, [{ orderId: "o1", courierId: "drv_1", amount: 8 }]);
  });

  it("is not paid for a parcel they never accepted", async () => {
    rows = [row({ courierId: "drv_1", courierAccept: "PENDING", status: "COURIER_ASSIGNED", sortingStage: "PICKUP_FOR_SORTING", driverFee: 8 })];
    await sort(["o1"], "IN_SORTING_CENTER");
    assert.equal(legs.length, 0);
    assert.equal(rows[0].courierId, null, "the offer is withdrawn");
  });

  it("cannot hand over a parcel that is not theirs, not accepted, express, or already past the sorting point", async () => {
    const mine = { courierId: "drv_1", courierAccept: "ACCEPTED", status: "COURIER_ASSIGNED", sortingStage: "PICKUP_FOR_SORTING" };
    const cases: [string, Partial<Row>, string][] = [
      ["another courier", mine, "drv_2"],
      ["not accepted yet", { ...mine, courierAccept: "PENDING" }, "drv_1"],
      ["express parcel", { ...mine, serviceType: "EXPRESS" }, "drv_1"],
      ["already in the sorting centre", { ...mine, sortingStage: "IN_SORTING_CENTER" }, "drv_1"],
      ["delivery leg", { ...mine, sortingStage: "SORTED_FOR_DELIVERY" }, "drv_1"],
      ["already delivered", { ...mine, status: "DELIVERED" }, "drv_1"],
      ["cancelled", { ...mine, status: "CANCELLED" }, "drv_1"],
    ];
    for (const [label, over, courier] of cases) {
      rows = [row(over)];
      legs = [];
      assert.equal(await dispatchRepo.handoverToSorting(courier, "o1"), null, label);
      assert.equal(legs.length, 0, label);
    }
  });
});
