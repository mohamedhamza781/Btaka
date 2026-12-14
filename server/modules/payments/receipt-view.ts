/** Lists never carry receipt images (AC 15.4). */
export function withoutReceiptImage<T extends { receipt?: { receiptUrl?: string | null } | null }>(
  order: T,
): T {
  return order.receipt ? { ...order, receipt: { ...order.receipt, receiptUrl: null } } : order;
}
