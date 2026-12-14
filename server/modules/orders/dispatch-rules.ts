/** Why an order cannot go to a courier (Story 14). Null means it can. */
export function dispatchBlocker(
  order: { readinessStatus?: string | null },
  courier: { isActive?: boolean; isAvailable?: boolean },
): string | null {
  if (order.readinessStatus === "NEEDS_PREPARATION") return "الطلب لسا قيد التجهيز عند المتجر";
  if (courier.isActive === false) return "حساب السائق غير مفعّل";
  if (courier.isAvailable === false) return "السائق غير متاح حالياً";
  return null;
}
