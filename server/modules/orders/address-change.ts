/**
 * A customer may move the delivery address only while Operations has not
 * approved the order, and only when the new place costs the same (AC 21.7/21.8).
 */
export interface AddressChangeOrder {
  status: string;
  opsStatus: string;
  feeAmount: number;
  area: string;
}

export type AddressChangeCheck = { ok: true } | { ok: false; error: "TooLate" | "FeeWouldChange" };

export const ADDRESS_CHANGE_STATUSES = ["CREATED", "AWAITING_COURIER_ASSIGNMENT"] as const;

export function checkAddressChange(
  order: AddressChangeOrder,
  newArea: string,
  /** Fee for the new area; only asked for when the area differs. */
  newFee: number | null,
): AddressChangeCheck {
  const open = (ADDRESS_CHANGE_STATUSES as readonly string[]).includes(order.status);
  if (!open || order.opsStatus !== "PENDING") return { ok: false, error: "TooLate" };
  if (newArea !== order.area && (newFee === null || Math.abs(newFee - order.feeAmount) > 0.004)) {
    return { ok: false, error: "FeeWouldChange" };
  }
  return { ok: true };
}
