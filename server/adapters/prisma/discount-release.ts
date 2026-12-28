import type { Tx } from "./client.ts";

/**
 * Gives a discount code use back when its order is cancelled before the courier took the parcel.
 * Safe to call twice: an order without a redemption is left alone.
 */
export async function releaseDiscountUse(tx: Tx, orderId: string): Promise<void> {
  const row = await tx.discountRedemption.findUnique({ where: { orderId } });
  if (!row) return;
  await tx.discountRedemption.delete({ where: { orderId } });
  await tx.discountCode.updateMany({
    where: { id: row.codeId, usedCount: { gt: 0 } },
    data: { usedCount: { decrement: 1 } },
  });
}
