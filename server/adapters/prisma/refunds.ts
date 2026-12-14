import type { Prisma } from "@prisma/client";

/**
 * Opens a refund request for a cancelled order whose transfer was confirmed
 * (AC 14.3). Call it inside the transaction that cancels or confirms.
 */
export async function openRefundIfDue(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { payment: true, refunds: true, timeline: true },
  });
  if (!order?.payment || order.status !== "CANCELLED" || order.payment.status !== "CONFIRMED") return;
  if (order.refunds.some((r) => r.status !== "REJECTED")) return;
  const pickedUp = order.timeline.some((t) => t.status === "PARCEL_PICKED_UP");
  await tx.refundRequest.create({
    data: {
      orderId,
      amount: pickedUp ? null : order.payment.amount,
      method: "ORIGINAL_PAYMENT",
      adminNote: pickedUp ? "أُلغي بعد استلام الطرد: المالية تحدد المبلغ" : null,
    },
  });
}
