import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { MemoryKeyValueStore } from "../../server/shared/key-value.ts";
import { syncOfflineMutations } from "../../server/modules/dispatch/courier-ops.ts";

process.env.DATABASE_URL = "postgresql://stub:stub@127.0.0.1:1/stub";

/** What the request read, and what the row holds by the time it writes. */
const seen = { id: "o1", status: "COURIER_ASSIGNED", opsStatus: "PENDING", courierId: "drv_1", isB2B: false, cancelRequest: null };
let row: Record<string, unknown> = { ...seen };
let events = 0;
let restore = () => {};

function matches(where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (expected && typeof expected === "object") {
      const filter = expected as { in?: unknown[]; not?: unknown };
      return filter.in ? filter.in.includes(row[key]) : row[key] !== filter.not;
    }
    return row[key] === expected;
  });
}

before(async () => {
  const { prisma } = await import("../../server/adapters/prisma/client.ts");
  const client = prisma as unknown as Record<string, unknown>;
  const originals = { order: client.order, orderTimelineEvent: client.orderTimelineEvent, $transaction: client.$transaction };
  Object.assign(client, {
    order: {
      findUnique: async () => ({ ...seen }),
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
        if (!matches(where)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    orderTimelineEvent: { create: async () => void (events += 1) },
    $transaction: async (run: (tx: unknown) => unknown) => run(client),
  });
  restore = () => Object.assign(client, originals);
});

after(() => restore());

function changedTo(patch: Record<string, unknown>) {
  row = { ...seen, ...patch };
  events = 0;
}

describe("Story 13: concurrent updates", () => {
  it("ac_13_1: a stale courier request does not overwrite a newer state", async () => {
    const { PrismaDispatchRepository } = await import("../../server/adapters/prisma/dispatch-repository.adapter.ts");
    const repo = new PrismaDispatchRepository();
    changedTo({ status: "CANCELLED" });
    assert.equal((await repo.failOrder("drv_1", "o1", "x")).ok, false);
    assert.equal((await repo.respondToAssignment("drv_1", "o1", "REJECTED")).ok, false);
    const stale = { orderId: "o1", assignedCourierId: "drv_1", status: "PARCEL_PICKED_UP" } as never;
    assert.equal(await repo.saveOrder(stale, "COURIER_ASSIGNED"), false);
    assert.equal(row.status, "CANCELLED");
    assert.equal(events, 0);
  });

  it("ac_13_1: a customer cannot cancel an order approved in the meantime", async () => {
    const { PrismaOrderRepository } = await import("../../server/adapters/prisma/order-repository.adapter.ts");
    changedTo({ status: "AWAITING_COURIER_ASSIGNMENT", opsStatus: "APPROVED" });
    seen.opsStatus = "APPROVED";
    const out = await new PrismaOrderRepository().cancelByCustomer("o1");
    seen.opsStatus = "PENDING";
    assert.equal(out.found && out.mode, "CANCEL_REQUESTED");
    assert.equal(row.status, "AWAITING_COURIER_ASSIGNMENT");
  });

  it("ac_13_1: a sync that loses the race is reported as a conflict", async () => {
    let marked = 0;
    const result = await syncOfflineMutations(
      {
        couriers: { findById: async () => ({ isActive: true }) as never },
        tasks: {
          findByCourierId: async () => [],
          findOrderById: async () => ({ orderId: "o1", assignedCourierId: "drv_1", status: "COURIER_ASSIGNED" }) as never,
          saveOrder: async () => false,
        },
        idempotency: { hasProcessed: async () => false, markProcessed: async () => void (marked += 1) },
      },
      "drv_1",
      [{ idempotencyKey: "k", orderId: "o1", targetStatus: "PARCEL_PICKED_UP" } as never],
    );
    assert.equal(result.ok && result.outcomes[0]?.status, "CONFLICT");
    assert.equal(marked, 0);
  });

  it("ac_13_2: parallel attempts cannot exceed the limit", async () => {
    const { takeAttempt } = await import("../../server/modules/iam/login-limiter.ts");
    const results = await Promise.all(Array.from({ length: 20 }, () => takeAttempt("parallel")));
    assert.equal(results.filter(Boolean).length, 5);
  });

  it("ac_13_3: a code is redeemed once", async () => {
    const store = new MemoryKeyValueStore();
    await store.set("otp", "1234", 1000);
    assert.equal(await store.takeIfEquals("otp", "0000"), false);
    const results = await Promise.all([store.takeIfEquals("otp", "1234"), store.takeIfEquals("otp", "1234")]);
    assert.deepEqual(results.sort(), [false, true]);
  });

  it("ac_13_4: limits keep applying while Redis is unreachable", async () => {
    const { redisKeyValueStore } = await import("../../server/adapters/redis/key-value.adapter.ts");
    const quiet = console.error;
    console.error = () => {};
    const redis = redisKeyValueStore("redis://127.0.0.1:1", new MemoryKeyValueStore());
    try {
      assert.equal((await redis.store.increment("k", 1000)).count, 1);
      assert.equal((await redis.store.increment("k", 1000)).count, 2);
      await redis.store.set("otp", "1", 1000);
      assert.equal(await redis.store.takeIfEquals("otp", "1"), true);
    } finally {
      redis.close();
      console.error = quiet;
    }
  });

  it("ac_13_4: counters and values expire", async () => {
    let time = 0;
    const store = new MemoryKeyValueStore(() => time);
    assert.equal((await store.increment("c", 1000)).count, 1);
    time = 400;
    assert.deepEqual(await store.increment("c", 1000), { count: 2, ttlMs: 600 });
    time = 1001;
    assert.equal((await store.increment("c", 1000)).count, 1);
  });
});
