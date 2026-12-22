import type { Tx } from "./client.ts";

/**
 * Opens a refund request for a cancelled order whose transfer was confirmed
 * (AC 14.3). Call it inside the transaction that cancels or confirms.
 */
export async function openRefundIfDue(tx: Tx, orderId: string, deduction = 0): Promise<void> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { payment: true, refunds: true, timeline: true },
  });
  if (!order?.payment || order.status !== "CANCELLED" || order.payment.status !== "CONFIRMED") return;
  if (order.refunds.some((r) => r.status !== "REJECTED")) return;
  const pickedUp = order.timeline.some((t) => t.status === "PARCEL_PICKED_UP");
  // Staff may keep part of the delivery fee when the courier was already on the way.
  const paid = Number(order.payment.amount);
  const kept = Math.min(Math.max(0, deduction), paid);
  const refund = Math.round((paid - kept) * 100) / 100;
  await tx.refundRequest.create({
    data: {
      orderId,
      amount: pickedUp ? null : refund,
      method: "ORIGINAL_PAYMENT",
      adminNote: pickedUp
        ? "أُلغي بعد استلام الطرد: المالية تحدد المبلغ"
        : kept > 0
          ? `خُصم ${kept} ₪ من رسوم التوصيل، ويُرجع للزبون ${refund} ₪`
          : null,
    },
  });
}
