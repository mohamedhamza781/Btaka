import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { dispatchBlocker } from "../../server/modules/orders/dispatch-rules.ts";
import { b2cSchemas } from "../../server/shared/schemas.ts";

process.env.DATABASE_URL = "postgresql://stub:stub@127.0.0.1:1/stub";

type Data = Record<string, unknown>;
let order: Data;
let created: Data[] = [];
let written: Data[] = [];
let restore = () => {};

before(async () => {
  const { prisma } = await import("../../server/adapters/prisma/client.ts");
  const client = prisma as unknown as Record<string, unknown>;
  const names = ["order", "orderTimelineEvent", "refundRequest", "merchantMessage", "$transaction"];
  const originals = Object.fromEntries(names.map((n) => [n, client[n]]));
  Object.assign(client, {
    order: {
      findUnique: async () => ({ ...order }),
      updateMany: async ({ data }: { data: Data }) => {
        written.push(data);
        return { count: 1 };
      },
    },
    orderTimelineEvent: { create: async () => ({}) },
    refundRequest: {
      create: async ({ data }: { data: Data }) => void created.push(data),
      findUnique: async () => ({ id: "r1", amount: null, order: { payment: { amount: 20 } } }),
      updateMany: async () => ({ count: 1 }),
    },
    merchantMessage: {
      findMany: async ({ where }: { where: Data }) =>
        [{ id: "1", merchantId: "a", text: "x", createdAt: new Date() }].filter((m) => m.merchantId === where.merchantId),
    },
    $transaction: async (run: (tx: unknown) => unknown) => run(client),
  });
  restore = () => Object.assign(client, originals);
});

after(() => restore());

const cancelled = (timeline: string[], paymentStatus = "CONFIRMED") => ({
  id: "o1",
  status: "CANCELLED",
  payment: { status: paymentStatus, amount: 20 },
  refunds: [],
  timeline: timeline.map((status) => ({ status })),
});

async function refundFor(row: Data) {
  const { prisma } = await import("../../server/adapters/prisma/client.ts");
  const { openRefundIfDue } = await import("../../server/adapters/prisma/refunds.ts");
  order = row;
  created = [];
  await openRefundIfDue(prisma, "o1");
  return created[0];
}

describe("Story 14: operational rules", () => {
  it("ac_14_1: a merchant only reads its own messages", async () => {
    const { PrismaMerchantRepository } = await import("../../server/adapters/prisma/merchant-repository.adapter.ts");
    assert.equal((await new PrismaMerchantRepository().listMessages("a")).length, 1);
    assert.equal((await new PrismaMerchantRepository().listMessages("b")).length, 0);
  });

  it("ac_14_2: a retry keeps the courier or releases the order", async () => {
    const { PrismaAdminSupportRepository } = await import("../../server/adapters/prisma/admin-support-repository.adapter.ts");
    const repo = new PrismaAdminSupportRepository();
    order = { id: "o1", status: "DELIVERY_FAILED", courierId: "drv_1", recipientAddress: {} };
    written = [];
    await repo.resolveOrderIssue("o1", "note", true, "SAME");
    await repo.resolveOrderIssue("o1", "note", true, "RELEASE");
    assert.equal(written[0]?.status, "PARCEL_PICKED_UP");
    assert.equal("courierId" in (written[0] ?? {}), false);
    assert.equal(written[1]?.courierId, null);
    assert.equal(written[1]?.status, "AWAITING_COURIER_ASSIGNMENT");
  });

  it("ac_14_3: refunds the full fee before pickup and leaves it to finance after", async () => {
    assert.equal((await refundFor(cancelled(["CREATED"])))?.amount, 20);
    assert.equal((await refundFor(cancelled(["PARCEL_PICKED_UP"])))?.amount, null);
    assert.equal(await refundFor(cancelled(["CREATED"], "PENDING_REVIEW")), undefined);
  });

  it("ac_14_3: an approved refund cannot exceed what was paid", async () => {
    const { PrismaAdminSupportRepository } = await import("../../server/adapters/prisma/admin-support-repository.adapter.ts");
    const repo = new PrismaAdminSupportRepository();
    assert.equal(await repo.decideRefund("r1", "APPROVED", 25), false);
    assert.equal(await repo.decideRefund("r1", "APPROVED"), false);
    assert.equal(await repo.decideRefund("r1", "APPROVED", 10), true);
  });

  it("ac_14_6_and_7: blocks unready orders and unavailable couriers", () => {
    const courier = { isActive: true, isAvailable: true };
    assert.ok(dispatchBlocker({ readinessStatus: "NEEDS_PREPARATION" }, courier));
    assert.ok(dispatchBlocker({}, { ...courier, isAvailable: false }));
    assert.equal(dispatchBlocker({ readinessStatus: null }, courier), null);
  });

  it("ac_14_8: rejects scheduled orders", () => {
    assert.equal(b2cSchemas.quote.body.shape.scheduleType.safeParse("SCHEDULED").success, false);
  });
});

describe("Story 16: delivery time", () => {
  it("ac_16_1: Operations store the time with the moment it was set", async () => {
    const { PrismaAdminSupportRepository } = await import("../../server/adapters/prisma/admin-support-repository.adapter.ts");
    const repo = new PrismaAdminSupportRepository();
    order = { id: "o1", status: "AWAITING_COURIER_ASSIGNMENT", opsStatus: "PENDING" };
    written = [];
    await repo.setOpsDecision("o1", "APPROVED", undefined, 40);
    assert.equal(written[0]?.etaMinutes, 40);
    assert.ok(written[0]?.etaSetAt instanceof Date);
    written = [];
    await repo.setOpsDecision("o1", "APPROVED");
    assert.equal("etaMinutes" in (written[0] ?? {}), false);
  });
});
