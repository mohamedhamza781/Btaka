import { commissionRatio } from "../../modules/finance/commission.ts";
import type { Prisma } from "@prisma/client";
import type { Db, Tx } from "./client.ts";
import { round2 } from "../../modules/finance/ledger.ts";

export interface PickupLeg {
  orderId: string;
  courierId: string;
  amount: number;
}

/**
 * The pickup legs a hand-over is about to close: parcels a courier carries from a store to a sorting point.
 * Read before the courier is released from the order. The fee is what the courier was shown: the fee
 * Operations typed, otherwise the saved commission share.
 */
export async function pickupLegSnapshot(tx: Tx, orderIds: string[]): Promise<PickupLeg[]> {
  if (orderIds.length === 0) return [];
  const [rows, config] = await Promise.all([
    tx.order.findMany({
      where: {
        id: { in: orderIds },
        courierId: { not: null },
        // Only a parcel the courier took on counts as carried.
        courierAccept: "ACCEPTED",
        serviceType: "STANDARD",
        OR: [{ sortingStage: null }, { sortingStage: "PICKUP_FOR_SORTING" }],
      },
      select: { id: true, courierId: true, driverFee: true, feeAmount: true },
    }),
    tx.operationsConfig.findUnique({ where: { id: "singleton" } }),
  ]);
  const ratio = commissionRatio(config?.driverCommissionPct);
  return rows.flatMap((r) =>
    r.courierId ? [{ orderId: r.id, courierId: r.courierId, amount: round2(r.driverFee ?? r.feeAmount * ratio) }] : [],
  );
}

/** Saves the legs and clears the order fee, so the delivery leg starts from its own fee. */
export async function savePickupLegs(tx: Tx, legs: PickupLeg[]): Promise<void> {
  for (const leg of legs) {
    await tx.sortingLegFee.upsert({
      where: { orderId: leg.orderId },
      update: { courierId: leg.courierId, amount: leg.amount },
      create: leg,
    });
  }
  if (legs.length > 0) {
    await tx.order.updateMany({ where: { id: { in: legs.map((l) => l.orderId) } }, data: { driverFee: null } });
  }
}

/** What each courier earned on pickup legs, optionally only those recorded in a period. */
export async function legFeeTotals(
  db: Db | Tx,
  filter: { courierId?: string; range?: { gte: Date; lt: Date } } = {},
): Promise<Map<string, number>> {
  const where: Prisma.SortingLegFeeWhereInput = {
    ...(filter.courierId ? { courierId: filter.courierId } : {}),
    ...(filter.range ? { createdAt: filter.range } : {}),
  };
  const rows = await db.sortingLegFee.groupBy({ by: ["courierId"], where, _sum: { amount: true } });
  const totals = new Map(rows.map((r) => [r.courierId, round2(Number(r._sum.amount ?? 0))]));
  // A returned parcel pays its courier the fee Operations set for the return.
  const returns = await db.order.groupBy({
    by: ["courierId"],
    where: {
      courierId: filter.courierId ?? { not: null },
      courierReturnFee: { not: null },
      ...(filter.range ? { courierReturnAt: filter.range } : {}),
    },
    _sum: { courierReturnFee: true },
  });
  for (const r of returns) {
    if (!r.courierId) continue;
    totals.set(r.courierId, round2((totals.get(r.courierId) ?? 0) + Number(r._sum.courierReturnFee ?? 0)));
  }
  return totals;
}
